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

// BC_TDUP: the kgc entry names a static table record.
u32 ScalarWindow::duplicateTable(GcHeap& heap, u32 record) {
	return TableRecord::duplicate(heap, heap.romTables.tableTemplate(record));
}

// lj_meta.c mmcall. Prepare [cont][func][a][b] (and [v] for __newindex)
// above the caller, or on a CAT's operand pair (lj_meta_cat). No allocation between here and vmeta_binop linking
// the frame; the method's bc[0] admits its own frame. A published caller
// already belongs to the runtime.
bool ScalarWindow::mmcall(CallResultPlacement result, Value method, std::span<const Value> args) {
	if (!next || !valueTagIsLuaFunction(valueTag(method))) return false;
	Value* top = regs.slots() + (result.isConcat() ? result.concatFirst() + result.concatUnread() : regs.size());
	ValueSpan frame(top, stackEnd - top);
	if (!frame.containsRange(FRAME_DETACHED_SLOTS + 1, args.size())) return false;
	// The entire stack is admitted for this rewind epoch.
	// vmeta_binop stores the PC and the link.
	top[0] = valueInteger(thread->multres());
	top[1] = result.continuation();
	top[FRAME_DETACHED_SLOTS] = method;
	for (size_t i = 0; i < args.size(); ++i) top[FRAME_DETACHED_SLOTS + 1 + i] = args[i];
	metaFrame = top + FRAME_DETACHED_SLOTS;
	targetPc = functionPc(cpu->m_memory, method);
	return true;
}
#endif

// lj_meta.c mmcall: the method's frame goes on top of the running frame, or
// on a CAT's operand pair. Its continuation delivers the result.
void CPU::invokeImplicit(ImplicitCall call, Value method, std::span<const Value> args) {
	Thread& thread = *m_activeThread;
	auto roots = acquireLocalRoots();
	trackLocalRoot(method);
	for (const Value arg : args) trackLocalRoot(arg);
	const i32 top = call.continuation == FrameCont::Cat ? static_cast<i32>(thread.base()) + call.first + call.unread : thread.stackTop();
	const int count = static_cast<int>(args.size());
	const auto placed = linkDetached(method, count, call.continuation, FRAME_IMPLICIT_RESULT, valueInteger(thread.multres()), top, thread.pc());
	for (int index = 0; index < count; ++index) thread.stack.set(placed.arguments + index, args[index]);
	enterFrame(placed.slot, placed.arguments - placed.slot - 1 + count);
}

void CPU::finishTableRead(CPU& cpu, int destination, const Value& key, const TableLookupResult& result) {
	if (result.status == TableLookupStatus::NonTable) throw LuaExecutionError(LUA_FAULT_REASON_INDEX_NON_TABLE);
	if (result.status == TableLookupStatus::ChainExhausted) throw LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
	const std::array args{valueTable(result.receiver), key};
	cpu.invokeImplicit(ImplicitCall::single(), result.value, args);
}

// BC_TSETM: the MULTRES open values from `first` go into the table below
// them, from array index `index` (1-based) on.
void CPU::executeSetMulti(CallFrame& frame, int first, u32 index) {
	const Value table = frame.registers.get(first - 1);
	const int count = frame.multres();
	if (count > 0) {
		Value* slots = TableRecord::writableArray(m_heap, valuePayload(table), index - 1u, count);
		for (int i = 0; i < count; ++i) slots[i] = frame.registers.get(first + i);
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
		cpu.invokeImplicit(ImplicitCall::discard(), result.value, args);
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
			cpu.invokeImplicit(ImplicitCall::single(), method, args);
			return true;
		}
	}
	const auto length = measureValueLength(operand, cpu.m_stringPool, &cpu.m_heap);
	if (!length) throw LuaExecutionError(LUA_FAULT_REASON_UNKNOWN);
	registers.set(destination, valueInteger(*length));
	return false;
}

} // namespace bmsx
