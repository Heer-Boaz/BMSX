#include "machine/cpu/cpu.h"

#include "machine/cpu/value_length.h"
#include "spec/blua32/machine_strings.h"

namespace bmsx {

// The common f(...) table call already has f immediately before its arguments.
// A builtin handler borrows [f,args] as they lie. A closure handler needs its
// frame slot below its first argument, which is f itself: the arguments move
// up by one and the handler takes the callee register (LuaJIT lj_meta_call).
// Detached calls and chained __call events prepend their receivers once, in
// reverse order (Lua 5.5 tryfuncTM).
bool CPU::invokeCallableTable(CallFrame& frame, CallResultPlacement result, Value target, const CallValueSource& arguments,
	int continuation, bool adjacent) {
	auto roots = acquireLocalRoots();
	const size_t first = m_localRoots.size();
	do {
		if (m_localRoots.size() - first == 15) throw LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
		trackLocalRoot(target);
		target = TableRecord(m_heap, valuePayload(target)).metatableField(CALL_KEY);
	} while (valueIsTable(target));
	if (!valueTagIsFunction(valueTag(target))) throw LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
	const size_t depth = m_localRoots.size() - first;
	trackLocalRoot(target);
	const auto invoke = [&](const CallValueSource& source) {
		if (continuation >= 0) { invokeProtectedTarget(continuation, target, source); return false; }
		if (!valueIsBuiltinFunction(target)) {
			if (source.frame) {
				// The caller-relative push is the ordinary CALL path: its receiver
				// is the CALL word. An implicit invocation never borrows registers.
				return pushFrame(*source.frame, target, source.base, source.count) != nullptr;
			}
			return pushFrame(target, source.values(), result) != nullptr;
		}
		if (runBuiltinFunction(asBuiltinFunctionId(target), frame, result, source)) finishConcatReturns();
		return false;
	};
	if (arguments.frame && !arguments.frame->thread->stack.containsRange(arguments.frame->stackBase() + arguments.base, arguments.count))
		throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	if (adjacent && depth == 1) {
		if (valueIsBuiltinFunction(target)) return invoke({&frame, nullptr, arguments.base - 1, arguments.count + 1});
		// The moved arguments stay inside the caller's window: the collector
		// scans the running frame to its capacity until the callee is entered.
		ValueSpan& registers = ensureRegisterCapacity(frame, arguments.base + arguments.count, target);
		registers.copyFrom(registers, arguments.base, arguments.base - 1, arguments.count + 1);
		return invoke({&frame, nullptr, arguments.base, arguments.count + 1});
	}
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
	if (valueTagIsLuaFunction(valueTag(method))) {
		pushFrame(method, BuiltinArgsView(args.data(), args.size()), placement);
		return false;
	} else if (valueIsBuiltinFunction(method)) {
		return runBuiltinFunction(asBuiltinFunctionId(method), frame, placement,
			{nullptr, args.data(), 0, static_cast<int>(args.size())});
	} else if (valueIsTable(method)) {
		invokeCallableTable(frame, placement, method, {nullptr, args.data(), 0, static_cast<int>(args.size())}, -1, false);
		return false;
	} else throw LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
}

bool CPU::finishTableRead(CallFrame& frame, int destination, Value key, const TableLookupResult& result) {
	if (result.status == TableLookupStatus::NonTable) throw LuaExecutionError(LUA_FAULT_REASON_INDEX_NON_TABLE);
	if (result.status == TableLookupStatus::ChainExhausted) throw LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
	if (result.status == TableLookupStatus::Invoke) {
		const std::array args{valueTable(result.receiver), key};
		if (invokeImplicit(frame, CallResultPlacement::single(destination), result.value, args)) finishConcatReturns();
		return true;
	}
	frame.registers.set(destination, result.value);
	return false;
}

bool CPU::loadTableIndex(CallFrame& frame, int destination, Value base, Value key) {
	TableLookupResult result;
	TableRecord::resolveIndex(m_heap, base, key, result);
	return finishTableRead(frame, destination, key, result);
}

bool CPU::finishTableAssignment(CallFrame& frame, Value key, Value value, const TableLookupResult& result) {
	switch (result.status) {
	case TableLookupStatus::Store: return false;
	case TableLookupStatus::ChainExhausted: throw LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
	case TableLookupStatus::NonTable: throw LuaExecutionError(LUA_FAULT_REASON_ASSIGN_NON_TABLE);
	case TableLookupStatus::Invoke: {
		const std::array args{valueTable(result.receiver), key, value};
		if (invokeImplicit(frame, CallResultPlacement::discard(), result.value, args)) finishConcatReturns();
		return true;
	}
	case TableLookupStatus::Resolved: BMSX_UNREACHABLE();
	}
	BMSX_UNREACHABLE();
}

// The record and both parts in one admission (lj_tab.c newtab).
u32 CPU::reserveTableRecord(u32 arraySize, u32 hashNodes, LuaAllocationMode mode) {
	return m_luaHeap.allocateRecord(TableRecord::HEADER_BYTES, true, sizeof(Value) * arraySize,
		static_cast<u32>(TableHeader::ArrayStorage), valueNil(), valueNil(), valueNil(),
		TableRecord::HEADER_BYTES + TableRecord::storageBytes(arraySize, hashNodes), mode,
		TableRecord::hashStorageBytes(hashNodes), static_cast<u32>(TableHeader::HashStorage));
}

u32 CPU::allocateTable(int arraySize, int hashSize, LuaAllocationMode mode) {
	const u32 hashCapacity = tableHashCapacity(static_cast<u32>(hashSize));
	const u32 address = reserveTableRecord(static_cast<u32>(arraySize), hashCapacity, mode);
	if (!address) return 0u;
	TableRecord(m_heap, address).initialize(arraySize, hashCapacity);
	m_heap.publishObject(address);
	trackLocalRoot(valueTable(address));
	return address;
}

// lj_tab.c lj_tab_dup.
u32 CPU::allocateTemplateTable(const TableTemplate& source, LuaAllocationMode mode) {
	const u32 address = reserveTableRecord(source.arraySize, source.hashSize, mode);
	if (!address) return 0u;
	TableRecord(m_heap, address).initializeFromTemplate(source);
	m_heap.publishObject(address);
	trackLocalRoot(valueTable(address));
	return address;
}

void CPU::executeSetList(CallFrame& frame, int a, u32 offset) {
	const Value table = frame.registers.get(a);
	if (!valueIsTable(table)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const int count = frame.top() - a - 1;
	if (count > 0) {
		const auto slots = TableRecord(m_heap, valuePayload(table)).writableArray(offset + count).subspan(offset, count);
		for (int i = 0; i < count; ++i) slots[i] = frame.registers.get(a + 1 + i);
		m_memory.invalidateRamWrite(reinterpret_cast<u8*>(slots.data()) - m_memory.ramData(), slots.size_bytes());
	}
}

namespace {
// A store into a value that is no RAM table: a RomTable is read-only, anything else no table.
[[noreturn]] void throwNonTableStore(Value base) {
	throw LuaExecutionError(valueTag(base) == ValueTag::RomTable ? LUA_FAULT_REASON_READ_ONLY_TABLE : LUA_FAULT_REASON_ASSIGN_NON_TABLE);
}
} // namespace

bool CPU::storeTableIndex(CallFrame& frame, Value base, Value key, Value value) {
	if (!valueIsTable(base)) throwNonTableStore(base);
	i32 integerKey;
	if (valueToInteger(key, integerKey)
		&& TableRecord(m_heap, valuePayload(base)).tryAssignIntegerArrayKey(integerKey, value)) return false;
	TableLookupResult result;
	TableRecord(m_heap, valuePayload(base)).resolveAssignment(key, result);
	if (finishTableAssignment(frame, key, value, result)) return true;
	TableRecord(m_heap, result.receiver).set(key, value);
	return false;
}

bool CPU::storeTableIntegerIndex(CallFrame& frame, Value base, int index, Value value) {
	if (!valueIsTable(base)) throwNonTableStore(base);
	TableLookupResult result;
	TableRecord(m_heap, valuePayload(base)).resolveAssignment(valueInteger(index), result);
	if (finishTableAssignment(frame, valueInteger(index), value, result)) return true;
	TableRecord(m_heap, result.receiver).set(valueInteger(index), value);
	return false;
}

bool CPU::storeTableFieldIndex(CallFrame& frame, Value base, StringId key, Value value, i32 ownSlot) {
	if (!valueIsTable(base)) throwNonTableStore(base);
	TableLookupResult result;
	TableRecord(m_heap, valuePayload(base)).resolveStringAssignment(key, result, ownSlot);
	if (finishTableAssignment(frame, valueString(key), value, result)) return true;
	TableRecord(m_heap, result.receiver).setStringKey(key, value, result.slot);
	return false;
}

bool CPU::executeLength(CallFrame& frame, int destination, Value operand) {
	if (valueIsTable(operand)) {
		const Value method = TableRecord(m_heap, valuePayload(operand)).metatableField(LENGTH_KEY);
		if (!isNil(method)) {
			const std::array args{operand, operand};
			if (invokeImplicit(frame, CallResultPlacement::single(destination), method, args)) finishConcatReturns();
			return true;
		}
	}
	const auto length = measureValueLength(operand, m_stringPool, &m_heap);
	if (!length) throw LuaExecutionError(LUA_FAULT_REASON_UNKNOWN);
	frame.registers.set(destination, valueInteger(*length));
	return false;
}

} // namespace bmsx
