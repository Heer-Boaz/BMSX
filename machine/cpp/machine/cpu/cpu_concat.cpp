#include "machine/cpu/cpu.h"
#include "common/number_format.h"

namespace bmsx {

// [base,end) is the unread prefix to the left of the current pair.
bool CPU::concatOperands(CallFrame& frame, int dest, int base, int end, Value left, Value right) {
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
				const Value v = frame.registers.get(first - 1);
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
					const auto text = valueIsInteger(v) ? formatInteger(asInteger(v)) : formatFloat(asFloat(v));
					size += text.size();
					if (size >= MAIN_RAM_SIZE) throw LuaOutOfMemorySignal{};
					bytes.append(text);
				}
			};
			for (int i = first; i < end; ++i) append(frame.registers.get(i));
			append(left); append(right);
			if (first > base) frame.extendTop(first); // Protect unread operands across interning.
			right = valueString(m_stringPool.intern(bytes)); end = first;
		}
		if (end == base) {
			frame.registers.set(dest, right); frame.extendTop(dest + 1); return false;
		}
		left = frame.registers.get(--end); // The next operand was not a string or number.
	}

	Value method = valueIsTable(left) ? TableRecord(m_heap, valuePayload(left)).metatableField(m_heap.concatKey) : valueNil();
	if (isNil(method) && right != left && valueIsTable(right))
		method = TableRecord(m_heap, valuePayload(right)).metatableField(m_heap.concatKey);
	if (isNil(method)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const auto result = end == base ? CallResultPlacement::single(dest) : CallResultPlacement::concat(dest, base, end - base,
		frame.readControl(FrameField::Pc) - m_currentInstructionPc == 2 * INSTRUCTION_BYTES);
	if (end > base) frame.extendTop(end);
	const Value args[] = {left, right};
	invokeImplicit(frame, result, method, args); return true;
}

// The guest call (including a protected or coroutine transfer) is unwound
// before entering another method. Synchronous builtin returns iterate here.
void CPU::finishConcatReturns() {
	while (m_returnedConcat.base) {
		const auto result = m_returnedConcat; m_returnedConcat = {};
		auto& frame = *m_activeThread->currentFrame;
		m_currentInstructionPc = frame.readControl(FrameField::Pc) - result.instructionBytes();
		const int first = result.concatFirst(), right = first + result.concatUnread();
		concatOperands(frame, result.concatDestination(), first, right - 1, frame.registers.get(right - 1), frame.registers.get(right));
	}
}

bool CPU::executeConcat(CallFrame& frame, int dest, int b, int c) {
	if (!concatOperands(frame, dest, 0, 0, readRK(*frame.executionImage, frame.registers, b), readRK(*frame.executionImage, frame.registers, c))) return false;
	finishConcatReturns(); return true;
}

bool CPU::executeConcatRange(CallFrame& frame, int dest, int base, int count) {
	if (count < 2) {
		frame.registers.set(dest, count ? frame.registers.get(base) : valueString(m_stringPool.intern("")));
		frame.extendTop(dest + 1); return false;
	}
	const int end = base + count - 2;
	if (!concatOperands(frame, dest, base, end, frame.registers.get(end), frame.registers.get(end + 1))) return false;
	finishConcatReturns(); return true;
}
} // namespace bmsx
