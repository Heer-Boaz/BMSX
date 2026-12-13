import type { CPU } from '../cpu';
import { ValueTag, valuePayload, valueTag, type Value } from '../../../spec/blua32/value';
import type { StringId } from '../values/string_pool';
import {
	LUA_FAULT_REASON_ASSIGN_NON_TABLE, LUA_FAULT_REASON_READ_ONLY_TABLE, LUA_FAULT_REASON_INDEX_NON_TABLE,
	LUA_FAULT_REASON_METATABLE_LOOP,
} from '../../../spec/blua32/cop0';
import { valueTable, valueString } from '../values/value';
import { LuaExecutionError } from '../errors';
import { TableLookupStatus, type TableLookupResult } from '../values/table';
import { SINGLE_CALL_RESULT, DISCARD_CALL_RESULT, type CallFrame } from '../frames/call_state';

// A store into a value that is no RAM table: a RomTable is read-only, anything else no table.
function nonTableStoreError(base: Value): LuaExecutionError {
	return new LuaExecutionError(valueTag(base) === ValueTag.RomTable ? LUA_FAULT_REASON_READ_ONLY_TABLE : LUA_FAULT_REASON_ASSIGN_NON_TABLE);
}

export function finishTableRead(cpu: CPU, frame: CallFrame, destination: number, key: Value, result: TableLookupResult): void {
	if (result.status === TableLookupStatus.NonTable) throw new LuaExecutionError(LUA_FAULT_REASON_INDEX_NON_TABLE);
	if (result.status === TableLookupStatus.ChainExhausted) throw new LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
	if (result.status === TableLookupStatus.Resolved) {
		frame.registers.set(destination, result.value);
		return;
	}
	if (cpu.invokeImplicit(frame, result.value, destination, SINGLE_CALL_RESULT, valueTable(result.receiver), key)) cpu.finishConcatReturns();
}

export function loadTableIndex(cpu: CPU, frame: CallFrame, targetIndex: number, base: Value, key: Value): void {
	const result = cpu.gc.tables.lookup;
	cpu.gc.tables.resolveIndex(base, key, result);
	finishTableRead(cpu, frame, targetIndex, key, result);
}

// Dispatch already tried the array store. Resolve the remaining assignment once.
export function storeTableIndex(cpu: CPU, frame: CallFrame, base: Value, key: Value, value: Value): void {
	if (valueTag(base) !== ValueTag.Table) throw nonTableStoreError(base);
	const tables = cpu.gc.tables;
	const assignment = tables.lookup;
	tables.resolveAssignment(base, key, assignment);
	if (finishTableAssignment(cpu, frame, key, value, assignment)) return;
	tables.set(assignment.receiver, key, value);
}

function finishTableAssignment(cpu: CPU, frame: CallFrame, key: Value, value: Value, assignment: TableLookupResult): boolean {
	if (assignment.status === TableLookupStatus.Store) return false;
	if (assignment.status === TableLookupStatus.ChainExhausted) throw new LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
	if (assignment.status === TableLookupStatus.NonTable) throw new LuaExecutionError(LUA_FAULT_REASON_ASSIGN_NON_TABLE);
	if (cpu.invokeImplicit(frame, assignment.value, 0, DISCARD_CALL_RESULT, valueTable(assignment.receiver), key, value)) cpu.finishConcatReturns();
	return true;
}

export function storeTableFieldIndex(cpu: CPU, frame: CallFrame, base: Value, key: StringId, value: Value, ownSlot: number): void {
	if (valueTag(base) !== ValueTag.Table) throw nonTableStoreError(base);
	const tables = cpu.gc.tables;
	const tag = valueTag(value), word = valuePayload(value);
	const assignment = tables.lookup, field = valueString(key);
	tables.resolveAssignment(base, field, assignment, true, ownSlot);
	if (finishTableAssignment(cpu, frame, field, value, assignment)) return;
	tables.storeStringKey(assignment.receiver, key, tag, word, assignment.slot);
}
