#include "machine/cpu/cpu.h"
#include "common/number_format.h"
#include "spec/blua32/machine_strings.h"

namespace bmsx {

// [base,end) is the unread prefix to the left of the current pair.
bool CPU::concatOperands(ValueSpan& registers, int dest, int base, int end, Value left, Value right) {
	if (isConcatOperand(left) && isConcatOperand(right)) {
		const bool ls = valueIsString(left), rs = valueIsString(right);
		const u32 nl = ls ? m_stringPool.byteLength(asStringId(left)) : 0;
		const u32 nr = rs ? m_stringPool.byteLength(asStringId(right)) : 0;
		if (base == end && ls && rs && (!nl || !nr)) {
			right = nl ? left : right;
		} else {
			// lj_meta_cat measures the maximal primitive suffix while picking it.
			size_t size = nl + nr, numbers = !ls + !rs;
			int first = end;
			while (first > base && size < MAIN_RAM_SIZE) {
				const Value v = registers.get(first - 1);
				if (valueIsString(v)) size += m_stringPool.byteLength(asStringId(v));
				else if (valueIsNumber(v)) ++numbers;
				else break;
				--first;
			}
			if (size >= MAIN_RAM_SIZE) throw LuaOutOfMemorySignal{};
			auto& bytes = m_concatBuffer;
			bytes.clear(); bytes.reserve(std::min<size_t>(MAIN_RAM_SIZE, size + numbers * MAX_NUMBER_TEXT_BYTES));
			auto append = [&](Value v) {
				if (valueIsString(v)) m_stringPool.appendBytes(bytes, asStringId(v));
				else {
					char number[MAX_NUMBER_TEXT_BYTES];
					const auto text = writeNumberText(number, v);
					size += text.size();
					if (size >= MAIN_RAM_SIZE) throw LuaOutOfMemorySignal{};
					bytes.append(text);
				}
			};
			for (int i = first; i < end; ++i) append(registers.get(i));
			append(left); append(right);
			right = valueString(m_stringPool.intern(bytes)); end = first;
		}
		if (end == base) {
			registers.set(dest, right); return false;
		}
		left = registers.get(--end); // The next operand was not a string or number.
	}

	Value method = valueIsTable(left) ? TableRecord(m_heap, valuePayload(left)).metatableField(CONCAT_KEY) : valueNil();
	if (isNil(method) && right != left && valueIsTable(right))
		method = TableRecord(m_heap, valuePayload(right)).metatableField(CONCAT_KEY);
	if (isNil(method)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const auto result = end == base ? CallResultPlacement::single(dest) : CallResultPlacement::concat(dest, base, end - base);
	const Value args[] = {left, right};
#ifdef BMSX_ARM32_DISPATCH
	if (m_armWindow) fixArmStack();
#endif
	invokeImplicit(*m_activeThread->currentFrame, result, method, args);
	return true;
}

// The guest call (including a protected or coroutine transfer) is unwound
// before entering another method. Synchronous builtin returns iterate here.
void CPU::finishConcatReturns() {
	while (m_returnedConcat.base) {
		const auto result = m_returnedConcat; m_returnedConcat = {};
		auto& frame = *m_activeThread->currentFrame;
		m_currentInstructionPc = frame.pc() - INSTRUCTION_BYTES;
		const int first = result.concatFirst(), right = first + result.concatUnread();
		concatOperands(frame.registers, result.concatDestination(), first, right - 1, frame.registers.get(right - 1), frame.registers.get(right));
	}
}

// lj_meta_cat: consume the primitive suffix on the live stack. Only
// a metamethod transfers control; its continuation owns the unread prefix.
bool CPU::executeConcat(CPU& cpu, ValueSpan& registers, u32 word) {
	const int dest = instructionA(word), b = instructionB(word), c = instructionC(word);
	int base = 0, end = 0, left = b, right = c;
	if (instructionOp(word) == u8(Bc::CONCATN)) {
		if (c < 2) {
			registers.set(dest, c ? registers.get(b) : valueString(EMPTY_STRING));
			return false;
		}
		base = b;
		left = end = b + c - 2;
		right = end + 1;
	}
	if (!cpu.concatOperands(registers, dest, base, end, registers.get(left), registers.get(right))) return false;
	cpu.finishConcatReturns();
	return true;
}
} // namespace bmsx
