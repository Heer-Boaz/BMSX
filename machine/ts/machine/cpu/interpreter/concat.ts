import { LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../../spec/blua32/cop0';
import { CONCAT_KEY } from '../../../spec/blua32/machine_strings';
import { ValueTag, valuePayload, valueTag, type Value } from '../../../spec/blua32/value';
import { MAIN_RAM_SIZE } from '../../../spec/bmsx/memory_map';
import type { CPU } from '../cpu';
import { LUA_OUT_OF_MEMORY_SIGNAL, LuaExecutionError } from '../errors';
import { FRAME_CONT_CAT, type CallFrame } from '../frames/call_state';
import { valueNil, valueString, isNil, valueIsNumber, isConcatOperand } from '../values/value';
import { invokeImplicit } from './table_ops';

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
	invokeImplicit(cpu, FRAME_CONT_CAT, method, left, right, undefined, base, end - base);
	return true;
}

// lj_meta_cat: consume the primitive suffix on the live stack. Only a metamethod transfers
// control; its continuation owns the unread prefix. BC_CAT A,B,C: A = B .. ~ .. C, with B < C.
export function executeConcat(cpu: CPU, frame: CallFrame, dest: number, b: number, c: number): boolean {
	const slots = frame.registers;
	return concatOperands(cpu, frame, dest, b, c - 1, slots.get(c - 1), slots.get(c));
}
