#include "machine/cpu/interpreter/scalar_window.h"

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
	auto scratch = acquireBuiltinResultScratch();
	auto& args = scratch.get();
	args.reserve(depth + arguments.count);
	for (size_t i = depth; i; --i) args.push_back(m_localRoots[first + i - 1]);
	for (const Value value : arguments.values()) args.push_back(value);
	const CallValueSource source{nullptr, args.data(), 0, static_cast<int>(args.size())};
	if (continuation >= 0) invokeProtectedTarget(continuation, target, source);
	else if (!valueIsBuiltinFunction(target)) pushFrame(target, source.values(), result);
	else if (runBuiltinFunction(asBuiltinFunctionId(target), frame, result, source)) finishConcatReturns();
}

bool CPU::invokeImplicit(CallResultPlacement placement, Value method, std::span<const Value> args) {
#ifdef BMSX_ARM32_DISPATCH
	// Like lj_meta.c mmcall: a real method needs its caller's published
	// BASE and PC. A primitive result never reaches this point.
	if (m_armWindow) fixArmStack();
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
		return runBuiltinFunction(asBuiltinFunctionId(method), frame, placement,
			{nullptr, args.data(), 0, static_cast<int>(args.size())});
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
