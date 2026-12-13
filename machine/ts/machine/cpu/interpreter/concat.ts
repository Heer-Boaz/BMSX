import type { CPU } from '../cpu';
import { CONCAT_KEY, EMPTY_STRING } from '../../../spec/blua32/machine_strings';
import { ValueTag, valuePayload, valueTag, type Value } from '../../../spec/blua32/value';
import { MAIN_RAM_SIZE } from '../../../spec/bmsx/memory_map';
import { LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../../spec/blua32/cop0';
import { valueNil, isConcatOperand, valueIsNumber, valueString, isNil } from '../values/value';
import { LUA_OUT_OF_MEMORY_SIGNAL, LuaExecutionError } from '../errors';
import { concatResultBase, concatResultWord, SINGLE_CALL_RESULT, type CallFrame } from '../frames/call_state';

// [base,end) is the unread prefix to the left of the current pair.
export function concatOperands(cpu: CPU, frame: CallFrame, dest: number, base: number, end: number, left: Value, right: Value): boolean {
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
	if (end === base) cpu.invokeImplicit(frame, method, dest, SINGLE_CALL_RESULT, left, right);
	// The implicit callee is placed at the thread stack top with detached
	// arguments, and the GC scans this frame to its capacity, so the unread
	// operands [base, end) need no Top raise (C++ interpreter/concat.cpp).
	else cpu.invokeImplicit(frame, method, concatResultBase(dest, base), concatResultWord(end - base), left, right);
	return true;
}

export function executeConcat(cpu: CPU, frame: CallFrame, dest: number, b: number, c: number): boolean {
	if (!concatOperands(cpu, frame, dest, 0, 0, frame.registers.get(b), frame.registers.get(c))) return false;
	cpu.finishConcatReturns(); return true;
}

export function executeConcatRange(cpu: CPU, frame: CallFrame, dest: number, base: number, count: number): boolean {
	const slots = frame.registers;
	if (count < 2) {
		slots.set(dest, count ? slots.get(base) : valueString(EMPTY_STRING));
		return false;
	}
	const end = base + count - 2;
	if (!concatOperands(cpu, frame, dest, base, end, slots.get(end), slots.get(end + 1))) return false;
	cpu.finishConcatReturns(); return true;
}
