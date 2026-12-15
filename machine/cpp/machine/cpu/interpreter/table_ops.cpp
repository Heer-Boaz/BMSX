#include "machine/cpu/cpu.h"

#include "machine/cpu/values/value_length.h"
#include "spec/blua32/machine_strings.h"

namespace bmsx {

Value CPU::callMetamethod(Value table, unsigned depth) {
	if (depth == 15) throw LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
	const Value method = TableRecord(m_heap, valuePayload(table)).metatableField(CALL_KEY);
	if (!valueIsTable(method) && !valueTagIsFunction(valueTag(method))) throw LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
	return method;
}

// lj_meta_call / Lua 5.5 tryfuncTM. B includes the callable. Move the
// receiver with its arguments, then retry CALL on the same register.
// The stack itself roots each receiver, including across stack growth.
int CPU::prepareTableCall(CallFrame& frame, int a, int b) {
	if (!b) b = std::max(frame.top() - a, 1);
	if (!frame.thread->stack.containsRange(frame.stackBase() + a, b)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	Value target = frame.registers.get(a);
	unsigned depth = 0;
	do {
		target = callMetamethod(target, depth++);
		auto& registers = ensureRegisterCapacity(frame, a + b, target);
		registers.copyFrom(registers, a + 1, a, b);
		registers.set(a, target);
		++b;
	} while (valueIsTable(target));
	return b;
}

// Protected and implicit invocations have no callee register to replace.
void CPU::invokeCallableTable(CallFrame& frame, CallResultPlacement result, Value target, const CallValueSource& arguments,
	int continuation) {
	auto roots = acquireLocalRoots();
	const size_t first = m_localRoots.size();
	unsigned depth = 0;
	do {
		trackLocalRoot(target);
		target = callMetamethod(target, depth++);
	} while (valueIsTable(target));
	trackLocalRoot(target);
	DetachedValues detached(*this);
	auto& args = detached.slots;
	args.reserve(depth + arguments.count);
	for (size_t i = depth; i; --i) args.push_back(m_localRoots[first + i - 1]);
	for (const Value value : arguments.values()) args.push_back(value);
	const CallValueSource source{nullptr, args.data(), 0, static_cast<int>(args.size())};
	if (continuation >= 0) invokeProtectedTarget(continuation, target, source);
	else if (!valueIsBuiltinFunction(target)) pushFrame(target, source.values(), result);
	else {
		runBuiltinFunction(asBuiltinFunctionId(target), frame, result, source);
		if (m_returnedConcat.base) finishConcatReturns();
	}
}

#ifdef BMSX_ARM32_DISPATCH
// lj_meta_tget returns a value address, or null for a call. Unlike
// LuaJIT, a BMSX value can come from ROM and the initial table was
// already probed. Keep the resolved value in the VM lookup slot.
const Value* ScalarWindow::metaGet(ScalarWindow& window, const Value& table, const Value& key, int destination) {
	TableRecord::finishIndex(*window.heap, table, key, window.lookup);
	if (window.lookup.status == TableLookupStatus::Resolved) return &window.lookup.value;
	CPU::finishTableRead(*window.cpu, destination, key, window.lookup);
	return nullptr;
}

// lj_meta.c mmcall. Prepare [cont][func][a][b] (and [v] for __newindex)
// above the caller. No allocation between here and vmeta_binop linking
// the frame. A published caller already belongs to the runtime.
bool ScalarWindow::mmcall(CallResultPlacement result, Value method, std::span<const Value> args) {
	if (!next || !valueTagIsLuaFunction(valueTag(method))) return false;
	const u32 record = functionPrototype(cpu->m_memory, valueTag(method), valuePayload(method));
	methodCode = cpu->executionImageForDomain(romFunctionDomain(record))->romFunctions.preparedFor(record);
	if (!methodCode) return false;

	Value* top = regs.slots() + regs.size();
	const bool vararg = methodCode->entry.flags & BLUA32_FUNCTION_VARARG;
	const size_t needed = FRAME_DETACHED_SLOTS + 1 + methodCode->capacity + (vararg ? args.size() + 1 : 0);
	if (needed > static_cast<size_t>(stackEnd - top)) return false;

	// cont_cat can call another method without issuing CAT again.
	// Keep RET as the predecessor if the callee cannot start yet;
	// otherwise its first word takes over from RET.
	if (runStart) {
		if (remaining <= 0 || instructionOp(methodCode->words[0]) == dispatchByte(DispatchOp::Refresh)) return false;
		runStart = nullptr;
	}

	// The entire stack is admitted for this rewind epoch. A fixed callee
	// need not have space for arguments it does not receive.
	ValueSpan frame(top, needed);
	writeFrameControl(frame, FRAME_DETACHED_SLOTS, regs.slots() - thread->stack.slots(), result, thread->multres());
	top[FRAME_DETACHED_SLOTS] = method;
	const size_t count = vararg ? args.size() : std::min<size_t>(methodCode->entry.numParams, args.size());
	for (size_t i = 0; i < count; ++i) top[FRAME_DETACHED_SLOTS + 1 + i] = args[i];
	return true;
}
#endif

bool CPU::invokeImplicit(CallResultPlacement placement, Value method, std::span<const Value> args) {
#ifdef BMSX_ARM32_DISPATCH
	if (m_armWindow) {
		if (m_armWindow->mmcall(placement, method, args)) return false;
		fixArmStack();
	}
#endif
	auto& frame = *m_activeThread->currentFrame;
	auto roots = acquireLocalRoots();
	trackLocalRoot(method);
	for (const Value arg : args) trackLocalRoot(arg);
	if (valueTagIsLuaFunction(valueTag(method))) {
		pushFrame(method, BuiltinArgsView(args.data(), args.size()), placement);
#ifdef BMSX_ARM32_DISPATCH
		if (m_armWindow) m_armWindow->resumeFrame(*m_activeThread);
#endif
		return false;
	} else if (valueIsBuiltinFunction(method)) {
		runBuiltinFunction(asBuiltinFunctionId(method), frame, placement,
			{nullptr, args.data(), 0, static_cast<int>(args.size())});
		return m_returnedConcat.base != 0;
	} else if (valueIsTable(method)) {
		invokeCallableTable(frame, placement, method, {nullptr, args.data(), 0, static_cast<int>(args.size())}, -1);
		return false;
	} else throw LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
}

void CPU::finishTableRead(CPU& cpu, int destination, const Value& key, const TableLookupResult& result) {
	if (result.status == TableLookupStatus::NonTable) throw LuaExecutionError(LUA_FAULT_REASON_INDEX_NON_TABLE);
	if (result.status == TableLookupStatus::ChainExhausted) throw LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
	const std::array args{valueTable(result.receiver), key};
	if (cpu.invokeImplicit(CallResultPlacement::single(destination), result.value, args))
		cpu.finishConcatReturns();
}

void CPU::executeSetList(CallFrame& frame, int a, u32 offset) {
	const Value table = frame.registers.get(a);
	if (!valueIsTable(table)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const int count = frame.top() - a - 1;
	if (count > 0) {
		Value* slots = TableRecord::writableArray(m_heap, valuePayload(table), offset, count);
		for (int i = 0; i < count; ++i) slots[i] = frame.registers.get(a + 1 + i);
	}
}

namespace {
// A store into a value that is no RAM table: a RomTable is read-only, anything else no table.
[[noreturn]] void throwNonTableStore(Value base) {
	throw LuaExecutionError(valueTag(base) == ValueTag::RomTable ? LUA_FAULT_REASON_READ_ONLY_TABLE : LUA_FAULT_REASON_ASSIGN_NON_TABLE);
}
} // namespace

bool CPU::storeTableIndex(CPU& cpu, const Value& base, const Value& key, const Value& value, i32 ownSlot) {
	if (!valueIsTable(base)) throwNonTableStore(base);
	TableLookupResult result;
	TableRecord(cpu.m_heap, valuePayload(base)).resolveAssignment(key, result, ownSlot);
	switch (result.status) {
	case TableLookupStatus::Store:
		TableRecord(cpu.m_heap, result.receiver).set(key, value, result.slot);
		return false;
	case TableLookupStatus::ChainExhausted: throw LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
	case TableLookupStatus::NonTable: throw LuaExecutionError(LUA_FAULT_REASON_ASSIGN_NON_TABLE);
	case TableLookupStatus::Invoke: {
		const std::array args{valueTable(result.receiver), key, value};
		if (cpu.invokeImplicit(CallResultPlacement::discard(), result.value, args))
			cpu.finishConcatReturns();
		return true;
	}
	case TableLookupStatus::Resolved: BMSX_UNREACHABLE();
	}
	BMSX_UNREACHABLE();
}

bool CPU::executeLength(CPU& cpu, ValueSpan& registers, int destination, const Value& operand) {
	if (valueIsTable(operand)) {
		const Value method = TableRecord(cpu.m_heap, valuePayload(operand)).metatableField(LENGTH_KEY, MM_LENGTH);
		if (!isNil(method)) {
			const std::array args{operand, operand};
			if (cpu.invokeImplicit(CallResultPlacement::single(destination), method, args)) cpu.finishConcatReturns();
			return true;
		}
	}
	const auto length = measureValueLength(operand, cpu.m_stringPool, &cpu.m_heap);
	if (!length) throw LuaExecutionError(LUA_FAULT_REASON_UNKNOWN);
	registers.set(destination, valueInteger(*length));
	return false;
}

} // namespace bmsx
