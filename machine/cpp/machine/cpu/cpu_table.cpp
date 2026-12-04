#include "machine/cpu/cpu.h"

#include "machine/cpu/value_length.h"

namespace bmsx {

u32 CPU::tableIndexAddress(Value base) const {
	if (valueIsTable(base)) return valuePayload(base);
	if (valueIsString(base) && !isNil(m_stringIndexTable)) return valuePayload(m_stringIndexTable);
	throw LuaExecutionError(LUA_FAULT_REASON_INDEX_NON_TABLE);
}

// The common f(...) table call already has f immediately before its arguments.
// Since frame placement takes the closure separately, it can borrow [f,args]
// without shifting a single value. Detached calls and chained __call events
// prepend their receivers once, in reverse order (Lua 5.5 tryfuncTM).
bool CPU::invokeCallableTable(CallFrame& frame, CallResultPlacement result, Value target, const CallValueSource& arguments,
	int continuation, bool adjacent) {
	auto roots = acquireLocalRoots();
	const size_t first = m_localRoots.size();
	do {
		if (m_localRoots.size() - first == 15) throw LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
		trackLocalRoot(target);
		target = TableRecord(m_heap, valuePayload(target)).metatableField(m_heap.callKey);
	} while (valueIsTable(target));
	if (!valueIsClosure(target) && !valueIsBuiltinFunction(target)) throw LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
	const size_t depth = m_localRoots.size() - first;
	trackLocalRoot(target);
	const auto invoke = [&](const CallValueSource& source) {
		if (continuation >= 0) { invokeProtectedTarget(continuation, target, source); return false; }
		if (valueIsClosure(target)) {
			const auto closure = asClosure(target, m_heap);
			if (source.frame) return pushFrame(*source.frame, closure, source.base, source.count, result, m_currentInstructionPc) != nullptr;
			return pushFrame(closure, source.values(), result, 0u, m_currentInstructionPc) != nullptr;
		}
		if (runBuiltinFunction(asBuiltinFunctionId(target), frame, result, source)) finishConcatReturns();
		return false;
	};
	if (arguments.frame && !arguments.frame->thread->stack.containsRange(arguments.frame->stackBase() + arguments.base, arguments.count))
		throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	if (adjacent && depth == 1) return invoke({&frame, nullptr, arguments.base - 1, arguments.count + 1});
	auto scratch = acquireBuiltinResultScratch();
	auto& args = scratch.get();
	args.ensureCapacity(depth + arguments.count);
	for (size_t i = depth; i; --i) args.push_back(m_localRoots[first + i - 1]);
	const auto values = arguments.values();
	for (const Value value : values) args.push_back(value);
	return invoke({nullptr, args.data(), 0, static_cast<int>(args.size())});
}

bool CPU::invokeImplicit(CallFrame& frame, CallResultPlacement placement, Value method, std::span<const Value> args) {
	auto roots = acquireLocalRoots();
	trackLocalRoot(method);
	for (const Value arg : args) trackLocalRoot(arg);
	if (valueIsClosure(method)) {
		const u32 closure = asClosure(method, m_heap);
		if (!closure) throw LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
		pushFrame(closure, BuiltinArgsView(args.data(), args.size()), placement, 0u, m_currentInstructionPc);
		return false;
	} else if (valueIsBuiltinFunction(method)) {
		return runBuiltinFunction(asBuiltinFunctionId(method), frame, placement,
			{nullptr, args.data(), 0, static_cast<int>(args.size())});
	} else if (valueIsTable(method)) {
		invokeCallableTable(frame, placement, method, {nullptr, args.data(), 0, static_cast<int>(args.size())}, -1, false);
		return false;
	} else throw LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
}

bool CPU::finishTableRead(CallFrame& frame, int destination, Value base, Value key, TableLookupResult& result) {
	u32 carried = 0;
	while (result.status == TableLookupStatus::Forward) {
		carried += result.extraVisits;
		base = result.value;
		const u32 receiver = tableIndexAddress(base);
		if (++carried == TABLE_INDEX_CHAIN_LIMIT) throw LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
		TableRecord(m_heap, receiver).resolveIndex(key, result, TABLE_INDEX_CHAIN_LIMIT - carried);
	}
	if (result.status == TableLookupStatus::ChainExhausted) throw LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
	if (result.status == TableLookupStatus::Invoke) {
		const std::array args{result.extraVisits == 0u ? base : valueTable(result.receiver), key};
		if (invokeImplicit(frame, CallResultPlacement::single(destination), result.value, args)) finishConcatReturns();
		return true;
	}
	frame.registers.set(destination, result.value);
	frame.extendTop(destination + 1);
	return false;
}

bool CPU::loadTableIndex(CallFrame& frame, int destination, Value base, Value key) {
	TableLookupResult result;
	TableRecord(m_heap, tableIndexAddress(base)).resolveIndex(key, result);
	return finishTableRead(frame, destination, base, key, result);
}

bool CPU::finishTableAssignment(CallFrame& frame, Value key, Value value, const TableLookupResult& result) {
	switch (result.status) {
	case TableLookupStatus::Store: return false;
	case TableLookupStatus::ChainExhausted: throw LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
	case TableLookupStatus::Forward: throw LuaExecutionError(LUA_FAULT_REASON_ASSIGN_NON_TABLE);
	case TableLookupStatus::Invoke: {
		const std::array args{valueTable(result.receiver), key, value};
		if (invokeImplicit(frame, CallResultPlacement::discard(), result.value, args)) finishConcatReturns();
		return true;
	}
	case TableLookupStatus::Resolved: BMSX_UNREACHABLE();
	}
	BMSX_UNREACHABLE();
}

u32 CPU::allocateTable(int arraySize, int hashSize, LuaAllocationMode mode) {
	const size_t hashCapacity = TableRecord::hashCapacity(hashSize);
	const u32 address = m_luaHeap.allocateRecord(TableRecord::HEADER_BYTES, true, 5u * arraySize,
		static_cast<u32>(TableHeader::ArrayStorage), valueNil(), valueNil(), valueNil(), TableRecord::HEADER_CHARGE + TableRecord::allocationCharge(arraySize, hashCapacity), mode,
		TableRecord::hashStorageBytes(hashCapacity), static_cast<u32>(TableHeader::HashStorage));
	if (!address) return 0u;
	TableRecord(m_heap, address).initialize(arraySize, hashCapacity);
	m_heap.publishObject(address);
	trackLocalRoot(valueTable(address));
	return address;
}

void CPU::retireNewTable(CallFrame& frame, int destination, u32 address) {
	frame.registers.set(destination, valueTable(address));
	frame.extendTop(destination + 1);
}

void CPU::executeSetList(CallFrame& frame, int a, u32 offset) {
	const Value table = frame.registers.get(a);
	if (!valueIsTable(table)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const int count = frame.readWindow(FrameField::Top) - a - 1;
	if (count > 0) TableRecord(m_heap, valuePayload(table)).writableArray(offset + count).copyFrom(frame.registers, offset, a + 1, count);
	frame.setTop(a + 1);
}

u32 CPU::reserveNewTable(CallFrame& frame, int destination, int arraySize, int hashSize) {
	const auto mode = m_runKind == CpuRunKind::Scheduled ? LuaAllocationMode::Scheduled : LuaAllocationMode::Direct;
	const u32 address = allocateTable(arraySize, hashSize, mode);
	if (!address) parkAllocation(frame, PendingTableCreation{destination, arraySize, hashSize});
	return address;
}

void CPU::markPendingAllocationRoots(GcHeap& heap) {
	const auto* assignment = std::get_if<PendingTableAssignment>(&m_pendingAllocation.operands);
	if (!assignment) return;
	heap.markValue(valueTable(assignment->receiver));
	heap.markValue(assignment->key);
	heap.markValue(assignment->value);
}

bool CPU::parkTableWrite(CallFrame& frame, u32 receiver, Value key, Value value, u8 extraHashSlots) {
	parkAllocation(frame, PendingTableAssignment{receiver, extraHashSlots, canonicalTableKey(key), value});
	return true;
}

void CPU::parkAllocation(CallFrame& frame, PendingAllocation::Operands operands) {
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES) || defined(BMSX_NATIVE_GATE_PROFILE) || defined(BMSX_DIAGNOSTIC_CPU_TIMING)
	++m_diagnosticGcProfile.fullCollections;
#endif
	m_pendingAllocation = {
		m_heap.active() ? AllocationRecovery::Current : AllocationRecovery::Fresh,
		m_currentInstructionPc, lastPc, frame.readControl(FrameField::Pc), operands
	};
	frame.writeControl(FrameField::Pc, m_pendingAllocation.instructionPc);
	// The final root head visits parked operands after detaching the
	// changed queue and before clearing weak references.
}

bool CPU::advanceAllocationRecovery() {
	auto& write = m_pendingAllocation;
	switch (write.recovery) {
		case AllocationRecovery::RetryCurrent:
		case AllocationRecovery::RetryFresh: return false;
		case AllocationRecovery::Current:
		case AllocationRecovery::Fresh:
			if (m_heap.finalMarkPending()) m_heap.stepFinalMark();
			else m_heap.step(valueNil(), valueNil(), valueNil());
			if (!m_heap.active()) write.recovery = write.recovery == AllocationRecovery::Current
				? AllocationRecovery::RetryCurrent : AllocationRecovery::RetryFresh;
			return true;
		case AllocationRecovery::None: BMSX_UNREACHABLE();
	}
	BMSX_UNREACHABLE();
}

void CPU::resumeAllocation() {
	const auto& pending = m_pendingAllocation;
	auto& frame = *m_activeThread->currentFrame;
	m_currentInstructionPc = pending.instructionPc;
	lastPc = pending.lastPc;
	bool retired;
	if (const auto* assignment = std::get_if<PendingTableAssignment>(&pending.operands)) {
		retired = TableRecord(m_heap, assignment->receiver).resumeAssignment(
			assignment->key, assignment->value, assignment->extraHashSlots);
	} else {
		const auto& create = std::get<PendingTableCreation>(pending.operands);
		const u32 address = allocateTable(create.arraySize, create.hashSize, LuaAllocationMode::Retry);
		retired = address != 0u;
		if (retired) retireNewTable(frame, create.destination, address);
	}
	if (retired) {
		frame.writeControl(FrameField::Pc, pending.nextPc);
		m_pendingAllocation = {};
		return;
	}
	if (pending.recovery == AllocationRecovery::RetryCurrent) {
		m_pendingAllocation.recovery = AllocationRecovery::Fresh;
		return;
	}

	m_pendingAllocation = {};
	const Value error = m_luaFaultErrorValues[LUA_FAULT_REASON_OUT_OF_MEMORY];
	deliverLuaFault(LUA_FAULT_REASON_OUT_OF_MEMORY, error);
}

bool CPU::storeTableIndex(CallFrame& frame, Value base, Value key, Value value) {
	if (!valueIsTable(base)) throw LuaExecutionError(LUA_FAULT_REASON_ASSIGN_NON_TABLE);
	i32 integerKey;
	if (valueToInteger(key, integerKey)
		&& TableRecord(m_heap, valuePayload(base)).tryAssignIntegerArrayKey(integerKey, value)) return false;
	TableLookupResult result;
	TableRecord(m_heap, valuePayload(base)).resolveAssignment(key, result);
	if (finishTableAssignment(frame, key, value, result)) return true;
	TableRecord table(m_heap, result.receiver);
	if (m_runKind != CpuRunKind::Scheduled) table.set(key, value);
	else if (table.assignScheduled(key, value) == TableRecord::HASH_STORE_DECLINED)
		return parkTableWrite(frame, result.receiver, key, value);
	return false;
}

bool CPU::storeTableIntegerIndex(CallFrame& frame, Value base, int index, Value value) {
	if (!valueIsTable(base)) throw LuaExecutionError(LUA_FAULT_REASON_ASSIGN_NON_TABLE);
	TableLookupResult result;
	TableRecord(m_heap, valuePayload(base)).resolveIntegerAssignment(index, result);
	if (finishTableAssignment(frame, valueInteger(index), value, result)) return true;
	TableRecord table(m_heap, result.receiver);
	if (m_runKind != CpuRunKind::Scheduled) table.set(valueInteger(index), value);
	else if (table.assignScheduled(valueInteger(index), value) == TableRecord::HASH_STORE_DECLINED)
		return parkTableWrite(frame, result.receiver, valueInteger(index), value);
	return false;
}

bool CPU::storeTableFieldIndexCached(CallFrame& frame, int& predictedSlot, Value base, StringId key, Value value, u8 extraHashSlots) {
	if (!valueIsTable(base)) throw LuaExecutionError(LUA_FAULT_REASON_ASSIGN_NON_TABLE);
	TableLookupResult result;
	TableRecord(m_heap, valuePayload(base)).resolveStringAssignment(key, result);
	if (finishTableAssignment(frame, valueString(key), value, result)) return true;
	if (result.extraVisits != 0u) extraHashSlots = 0;
	TableRecord table(m_heap, result.receiver);
	const int slot = m_runKind == CpuRunKind::Scheduled
		? table.assignScheduled(valueString(key), value, result.slot, extraHashSlots)
		: table.setStringKey(key, value, result.slot, extraHashSlots);
	if (slot == TableRecord::HASH_STORE_DECLINED)
		return parkTableWrite(frame, result.receiver, valueString(key), value, extraHashSlots);
	if (result.extraVisits == 0) predictedSlot = slot;
	return false;
}

bool CPU::executeLength(CallFrame& frame, int destination, Value operand) {
	if (valueIsTable(operand)) {
		const Value method = TableRecord(m_heap, valuePayload(operand)).metatableField(m_heap.lengthKey);
		if (!isNil(method)) {
			const std::array args{operand, operand};
			if (invokeImplicit(frame, CallResultPlacement::single(destination), method, args)) finishConcatReturns();
			return true;
		}
	}
	const auto length = measureValueLength(operand, m_stringPool, &m_heap);
	if (!length) throw LuaExecutionError(LUA_FAULT_REASON_UNKNOWN);
	frame.registers.set(destination, valueInteger(*length));
	frame.extendTop(destination + 1);
	return false;
}

} // namespace bmsx
