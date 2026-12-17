import {
	LUA_FAULT_REASON_CALL_NON_FUNCTION, LUA_FAULT_REASON_INVALID_ARGUMENT, LUA_FAULT_REASON_METATABLE_LOOP,
	LUA_FAULT_REASON_ASSIGN_NON_TABLE, LUA_FAULT_REASON_READ_ONLY_TABLE, LUA_FAULT_REASON_INDEX_NON_TABLE,
	LUA_FAULT_REASON_UNKNOWN,
} from '../../../spec/blua32/cop0';
import { CALL_KEY, LENGTH_KEY } from '../../../spec/blua32/machine_strings';
import { ValueTag, valuePayload, valueTag, valueTagIsFunction, type Value } from '../../../spec/blua32/value';
import type { CPU } from '../cpu';
import { LuaExecutionError } from '../errors';
import { FRAME_CONT_CAT, FRAME_CONT_NOP, FRAME_CONT_RA, FRAME_IMPLICIT_RESULT, type CallFrame } from '../frames/call_state';
import { MM_LENGTH, TableLookupStatus, type TableLookupResult } from '../values/table';
import { valueTable, valueInteger, isNil } from '../values/value';

export function callMetamethod(cpu: CPU, table: Value, depth: number): Value {
	if (depth === 15) throw new LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
	const method = cpu.gc.tables.metafield(valuePayload(table), CALL_KEY);
	const tag = valueTag(method);
	if (tag !== ValueTag.Table && !valueTagIsFunction(tag)) throw new LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
	return method;
}

// lj_meta_call / Lua 5.5 tryfuncTM. Each receiver is rooted in the
// argument window, including when a later link needs stack growth.
export function prepareTableCall(cpu: CPU, frame: CallFrame, a: number, b: number): number {
	if (frame.stackBase + a + b > frame.thread.stackRegisters.capacity()) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	let target = frame.registers.get(a), depth = 0;
	do {
		target = callMetamethod(cpu, target, depth++);
		const registers = cpu.ensureRegisterCapacity(frame, a + b, target);
		registers.copyRangeTo(registers, a + 1, a, b);
		registers.set(a, target);
		++b;
	} while (valueTag(target) === ValueTag.Table);
	return b;
}

/** lj_meta.c mmcall: the method's frame goes on top of the running frame, or on a CAT's operand
 * pair (`first`, `unread`: B and the length of the unread prefix). Its continuation delivers the
 * result (C++ CPU::invokeImplicit). */
export function invokeImplicit(cpu: CPU, continuation: number, method: Value, receiver: Value, operand?: Value, assignment?: Value,
	first = 0, unread = 0): void {
	const thread = cpu.activeThread, rootBase = cpu.localRoots.length;
	cpu.localRoots.push(method, receiver);
	if (operand !== undefined) cpu.localRoots.push(operand);
	if (assignment !== undefined) cpu.localRoots.push(assignment);
	try {
		const count = assignment !== undefined ? 3 : operand !== undefined ? 2 : 1;
		const top = continuation === FRAME_CONT_CAT ? thread.base + first + unread : thread.stackTop;
		const slot = cpu.linkDetached(method, count, continuation, FRAME_IMPLICIT_RESULT, valueInteger(thread.multres), top, thread.pc);
		const slots = thread.stackRegisters, args = cpu.detachedArguments;
		slots.set(args, receiver);
		if (operand !== undefined) slots.set(args + 1, operand);
		if (assignment !== undefined) slots.set(args + 2, assignment);
		cpu.enterFrame(slot, args - slot - 1 + count);
	} finally { cpu.localRoots.length = rootBase; }
}

// A store into a value that is no RAM table: a RomTable is read-only, anything else no table.
function nonTableStoreError(base: Value): LuaExecutionError {
	return new LuaExecutionError(valueTag(base) === ValueTag.RomTable ? LUA_FAULT_REASON_READ_ONLY_TABLE : LUA_FAULT_REASON_ASSIGN_NON_TABLE);
}

export function finishTableRead(cpu: CPU, key: Value, result: TableLookupResult): void {
	if (result.status === TableLookupStatus.NonTable) throw new LuaExecutionError(LUA_FAULT_REASON_INDEX_NON_TABLE);
	if (result.status === TableLookupStatus.ChainExhausted) throw new LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
	invokeImplicit(cpu, FRAME_CONT_RA, result.value, valueTable(result.receiver), key);
}

// True when control moved to a __newindex call.
export function storeTableIndex(cpu: CPU, base: Value, key: Value, value: Value, ownSlot: number): boolean {
	if (valueTag(base) !== ValueTag.Table) throw nonTableStoreError(base);
	const tables = cpu.gc.tables, assignment = tables.lookup;
	tables.resolveAssignment(base, key, assignment, ownSlot);
	if (assignment.status === TableLookupStatus.Store) {
		tables.set(assignment.receiver, key, value, assignment.slot); return false;
	}
	if (assignment.status === TableLookupStatus.ChainExhausted) throw new LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
	if (assignment.status === TableLookupStatus.NonTable) throw new LuaExecutionError(LUA_FAULT_REASON_ASSIGN_NON_TABLE);
	invokeImplicit(cpu, FRAME_CONT_NOP, assignment.value, valueTable(assignment.receiver), key, value);
	return true;
}

// BC_TSETM: the MULTRES values from `first` go into the table below them from array index
// `index`. An open consumer: it leaves MULTRES as it is.
export function executeSetMulti(cpu: CPU, frame: CallFrame, first: number, index: number): void {
	const registers = frame.registers, count = frame.multres;
	if (count > 0) cpu.gc.tables.writeArrayRange(registers.getPayload(first - 1), index - 1, registers, first, count);
}

export function executeLength(cpu: CPU, frame: CallFrame, destination: number, source: number): boolean {
	const registers = frame.registers;
	switch (registers.getTag(source)) {
		case ValueTag.Table: {
			const record = registers.getPayload(source);
			const method = cpu.gc.tables.metafield(record, LENGTH_KEY, MM_LENGTH);
			if (!isNil(method)) {
				const operand = valueTable(record);
				invokeImplicit(cpu, FRAME_CONT_RA, method, operand, operand);
				return true;
			}
			const boundary = cpu.gc.tables.length(record);
			registers.setInteger(destination, boundary);
			return false;
		}
		case ValueTag.RomTable:
			registers.setInteger(destination, cpu.gc.tables.rom.length(registers.getPayload(source)));
			return false;
		default: throw new LuaExecutionError(LUA_FAULT_REASON_UNKNOWN);
	}
}
