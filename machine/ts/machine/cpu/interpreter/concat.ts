import { LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../../spec/blua32/cop0';
import { INSTRUCTION_BYTES } from '../../../spec/blua32/instruction_format';
import { CONCAT_KEY, EMPTY_STRING } from '../../../spec/blua32/machine_strings';
import { ValueTag, valuePayload, valueTag, type Value } from '../../../spec/blua32/value';
import { MAIN_RAM_SIZE } from '../../../spec/bmsx/memory_map';
import type { CPU } from '../cpu';
import { LUA_OUT_OF_MEMORY_SIGNAL, LuaExecutionError } from '../errors';
import { RESULT_FIELD_MASK, type CallFrame, SINGLE_CALL_RESULT, concatResultBase, concatResultWord } from '../frames/call_state';
import { valueNil, valueString, isNil, valueIsNumber, isConcatOperand } from '../values/value';
import { invokeImplicit } from './table_ops';

// Destination register of an unread concat prefix in a placement base word.
const CONCAT_DEST_MASK = 0x3fff;

// [base,end) is the unread prefix to the left of the current pair.
function concatOperands(cpu: CPU, frame: CallFrame, dest: number, base: number, end: number, left: Value, right: Value): boolean {
	const slots = frame.registers;
	if (isConcatOperand(left) && isConcatOperand(right)) {
		const ls = valueTag(left) === ValueTag.String, rs = valueTag(right) === ValueTag.String;
		const nl = ls ? cpu.stringPool.byteLength(valuePayload(left)) : 0;
		const nr = rs ? cpu.stringPool.byteLength(valuePayload(right)) : 0;
		if (base === end && ls && rs && (!nl || !nr)) {
			right = nl ? left : right;
		} else {
			let first = end, size = nl + nr, numbers = (ls ? 0 : 1) + (rs ? 0 : 1);
			while (first > base && size < MAIN_RAM_SIZE) {
				const v = slots.get(first - 1);
				if (valueTag(v) === ValueTag.String) size += cpu.stringPool.byteLength(valuePayload(v));
				else if (valueIsNumber(v)) ++numbers;
				else break;
				--first;
			}
			if (size >= MAIN_RAM_SIZE) throw LUA_OUT_OF_MEMORY_SIGNAL;
			cpu.concatBuffer.fill(cpu.stringPool, slots, first, end, left, right, size, numbers);
			right = valueString(cpu.stringPool.internBytes(cpu.concatBuffer)); end = first;
		}
		if (end === base) {
			slots.set(dest, right);
			return false;
		}
		left = slots.get(--end);
	}
	let method = valueTag(left) === ValueTag.Table ? cpu.gc.tables.metafield(valuePayload(left), CONCAT_KEY) : valueNil();
	if (isNil(method) && right !== left && valueTag(right) === ValueTag.Table)
		method = cpu.gc.tables.metafield(valuePayload(right), CONCAT_KEY);
	if (isNil(method)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	if (end === base) invokeImplicit(cpu, frame, method, dest, SINGLE_CALL_RESULT, left, right);
	// The implicit callee is placed at the thread stack top with detached
	// arguments, and the GC scans this frame to its capacity, so the unread
	// operands [base, end) need no Top raise (C++ interpreter/concat.cpp).
	else invokeImplicit(cpu, frame, method, concatResultBase(dest, base), concatResultWord(end - base), left, right);
	return true;
}

// Only the actual call/return owner enters this trampoline. Its result has
// already been placed and the callee removed before we invoke another method.
export function finishConcatReturns(cpu: CPU): void {
	while (cpu.returnedConcatBase) {
		const dest = cpu.returnedConcatBase, word = cpu.returnedConcatWord;
		cpu.returnedConcatBase = 0;
		const frame = cpu.activeThread.currentFrame!;
		cpu.currentInstructionPc = frame.pc - INSTRUCTION_BYTES;
		const first = dest & RESULT_FIELD_MASK, right = first + ((word >>> 16) & RESULT_FIELD_MASK);
		concatOperands(cpu, frame, (dest >>> 15) & CONCAT_DEST_MASK, first, right - 1, frame.registers.get(right - 1), frame.registers.get(right));
	}
}

export function executeConcat(cpu: CPU, frame: CallFrame, dest: number, b: number, c: number): boolean {
	if (!concatOperands(cpu, frame, dest, 0, 0, frame.registers.get(b), frame.registers.get(c))) return false;
	finishConcatReturns(cpu); return true;
}

export function executeConcatRange(cpu: CPU, frame: CallFrame, dest: number, base: number, count: number): boolean {
	const slots = frame.registers;
	if (count < 2) {
		slots.set(dest, count ? slots.get(base) : valueString(EMPTY_STRING));
		return false;
	}
	const end = base + count - 2;
	if (!concatOperands(cpu, frame, dest, base, end, slots.get(end), slots.get(end + 1))) return false;
	finishConcatReturns(cpu); return true;
}
