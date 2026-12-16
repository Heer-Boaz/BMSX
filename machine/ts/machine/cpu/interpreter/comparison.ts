import { LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../../spec/blua32/cop0';
import { MM_EQUAL } from '../values/table';
import { EQUAL_KEY, LESS_EQUAL_KEY, LESS_KEY, arithmeticEventKey } from '../../../spec/blua32/machine_strings';
import { Bc } from '../../../spec/blua32/bytecode';
import { OpCode } from '../../../spec/blua32/opcode';
import { ValueTag, valuePayload, valueTag, type Value } from '../../../spec/blua32/value';
import type { CPU } from '../cpu';
import { LuaExecutionError } from '../errors';
import { PREDICATE_RESULT_BASE, RESULT_FIELD_MASK, type CallFrame, SINGLE_CALL_RESULT } from '../frames/call_state';
import { valueNil, isNil, isTruthy, valueIsNumber } from '../values/value';
import { valueArithmetic } from '../values/value_arithmetic';
import { finishConcatReturns } from './concat';
import { skipNextInstruction } from './dispatch';
import { invokeImplicit } from './table_ops';

export function finishOperatorResult(cpu: CPU, frame: CallFrame, dest: number, word: number, first: Value): void {
	if (!(dest & PREDICATE_RESULT_BASE)) {
		const slot = (dest & RESULT_FIELD_MASK) + ((word >>> 16) & RESULT_FIELD_MASK);
		frame.registers.set(slot, first);
		cpu.returnedConcatBase = dest; cpu.returnedConcatWord = word;
		return;
	}
	// The comparison's JMP is the caller's next word: step over it when the method's answer
	// does not take it.
	if (isTruthy(first) !== ((dest & 1) !== 0)) skipNextInstruction(frame);
}

export const DEFERRED_COMPARISON = 2;

// lj_meta_comp / lj_meta_equal: 0 or 1 decides the branch here; a Lua call consumes the
// predicate at its continuation instead. `bc` is ISLT..ISNEN: the negated form of a comparison
// is its opcode + 1. Returns whether the following JMP is taken, or DEFERRED_COMPARISON.
export function executeDeferredComparison(cpu: CPU, frame: CallFrame, left: Value, right: Value, bc: number): number {
	const op = bc <= Bc.ISGE ? OpCode.LT : bc <= Bc.ISGT ? OpCode.LE : OpCode.EQ;
	const expected = (bc & 1) === 0;
	if (op !== OpCode.EQ && valueTag(left) === ValueTag.String && valueTag(right) === ValueTag.String) {
		const order = cpu.stringPool.compare(valuePayload(left), valuePayload(right));
		return +((op === OpCode.LT ? order < 0 : order <= 0) === expected);
	}
	const bit = op === OpCode.EQ ? MM_EQUAL : 0;
	const key = op === OpCode.EQ ? EQUAL_KEY : op === OpCode.LT ? LESS_KEY : LESS_EQUAL_KEY;
	let method = valueTag(left) === ValueTag.Table ? cpu.gc.tables.metafield(valuePayload(left), key, bit) : valueNil();
	if (isNil(method) && left !== right && valueTag(right) === ValueTag.Table)
		method = cpu.gc.tables.metafield(valuePayload(right), key, bit);
	if (!isNil(method)) {
		if (invokeImplicit(cpu, frame, method, PREDICATE_RESULT_BASE | +expected, SINGLE_CALL_RESULT, left, right)) finishConcatReturns(cpu);
		return DEFERRED_COMPARISON;
	}
	if (op !== OpCode.EQ) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	return +!expected;
}

// lvm.c luaT_trybinTM with lstrlib.c arith: a String that reads as a numeral
// is an arithmetic operand, never a bitwise one. Otherwise the first
// operand's event metamethod, then the second's (lj_meta_arith). A unary
// event passes its operand twice. True when control moved to a call.
export function executeArithmetic(cpu: CPU, frame: CallFrame, operation: OpCode, destination: number, left: Value, right: Value): boolean {
	if ((operation >= OpCode.ADD && operation <= OpCode.POW) || operation === OpCode.UNM) {
		const strings = cpu.stringPool;
		const l = valueTag(left) === ValueTag.String ? strings.number(valuePayload(left)) : left;
		const r = valueTag(right) === ValueTag.String ? strings.number(valuePayload(right)) : right;
		if (valueIsNumber(l) && valueIsNumber(r)) { frame.registers.set(destination, valueArithmetic(operation, l, r)); return false; }
	} else if (valueIsNumber(left) && valueIsNumber(right)) {
		frame.registers.set(destination, valueArithmetic(operation, left, right));
		return false;
	}
	const key = arithmeticEventKey(operation);
	let method = valueTag(left) === ValueTag.Table ? cpu.gc.tables.metafield(valuePayload(left), key) : valueNil();
	if (isNil(method) && valueTag(right) === ValueTag.Table) method = cpu.gc.tables.metafield(valuePayload(right), key);
	if (isNil(method)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	if (invokeImplicit(cpu, frame, method, destination, SINGLE_CALL_RESULT, left, right)) finishConcatReturns(cpu);
	return true;
}
