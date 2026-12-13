import {
	LUA_FAULT_REASON_CALL_NON_FUNCTION, LUA_FAULT_REASON_INVALID_ARGUMENT, LUA_FAULT_REASON_METATABLE_LOOP,
	LUA_FAULT_REASON_ASSIGN_NON_TABLE, LUA_FAULT_REASON_READ_ONLY_TABLE, LUA_FAULT_REASON_INDEX_NON_TABLE,
	LUA_FAULT_REASON_UNKNOWN,
} from '../../../spec/blua32/cop0';
import { CALL_KEY, LENGTH_KEY } from '../../../spec/blua32/machine_strings';
import { tableHashCapacity } from '../../../spec/blua32/table_format';
import { VALUE_BYTES, ValueTag, valuePayload, valueTag, valueTagIsFunction, type Value } from '../../../spec/blua32/value';
import type { BuiltinResults } from '../builtins/builtin_values';
import type { CPU } from '../cpu';
import { LuaExecutionError } from '../errors';
import { DISCARD_CALL_RESULT, type CallFrame, SINGLE_CALL_RESULT } from '../frames/call_state';
import type { StringId } from '../values/string_pool';
import { TableRecords, TableHeader, type TableTemplate, TableLookupStatus, type TableLookupResult } from '../values/table';
import { valueTable, valueNil, valueString, isNil } from '../values/value';
import type { ValueSlots } from '../values/value_slots';
import { finishConcatReturns } from './concat';

export function invokeCallableTable(cpu: CPU, frame: CallFrame, dest: number, result: number, target: Value, base: number, count: number,
	continuation: number, adjacent: boolean, detached?: ValueSlots): boolean {
	const first = cpu.localRoots.length;
	let scratch: BuiltinResults | undefined;
	try {
		do {
			if (cpu.localRoots.length - first === 15) throw new LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
			cpu.localRoots.push(target);
			target = cpu.gc.tables.metafield(valuePayload(target), CALL_KEY);
		} while (valueTag(target) === ValueTag.Table);
		const tag = valueTag(target);
		if (!valueTagIsFunction(tag)) throw new LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
		const depth = cpu.localRoots.length - first;
		cpu.localRoots.push(target);
		if (!detached && frame.stackBase + base + count > frame.thread.stackRegisters.capacity())
			throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		if (adjacent && depth === 1) {
			// f(...) already has f before its arguments. A builtin handler borrows
			// [f,args] as they lie. A Lua function handler needs its frame slot below
			// its first argument, which is f itself: the arguments move up by one
			// inside the caller's window (LuaJIT lj_meta_call).
			if (tag !== ValueTag.BuiltinFunction) {
				const registers = cpu.ensureRegisterCapacity(frame, base + count, target);
				registers.copyRangeTo(registers, base, base - 1, count + 1);
			} else --base;
			++count;
		} else {
			scratch = cpu.acquireBuiltinResults();
			const slots = scratch.slots;
			slots.reserveCapacity(depth + count);
			for (let i = 0; i < depth; ++i) slots.set(i, cpu.localRoots[first + depth - 1 - i]);
			(detached ?? frame.thread.stackRegisters).copyRangeTo(slots, depth, detached ? base : frame.stackBase + base, count);
			detached = slots; base = 0; count += depth;
		}
		if (continuation >= 0) { cpu.invokeProtectedTarget(continuation, target, base, count, detached); return false; }
		if (tag !== ValueTag.BuiltinFunction) {
			// A push on the caller's registers is the ordinary CALL path: its receiver
			// is the CALL word. An implicit invocation never borrows registers.
			cpu.pushFrame(tag, valuePayload(target), detached ?? frame, 0, base, count, dest, result);
			return true;
		}
		if (cpu.runBuiltinFunction(valuePayload(target), frame, dest, result, count, detached, base)) finishConcatReturns(cpu);
		return false;
	} finally {
		if (scratch) cpu.releaseBuiltinResults(scratch);
		cpu.localRoots.length = first;
	}
}

export function invokeImplicit(cpu: CPU, frame: CallFrame, method: Value, destination: number, result: number,
	receiver: Value, operand?: Value, assignment?: Value): boolean {
	const args = cpu.acquireRegisterBuiltinArgs();
	const rootBase = cpu.localRoots.length;
	cpu.localRoots.push(method, receiver);
	if (operand !== undefined) cpu.localRoots.push(operand);
	if (assignment !== undefined) cpu.localRoots.push(assignment);
	args.bindDetached(receiver, operand, assignment);
	try {
		switch (valueTag(method)) {
			case ValueTag.Closure: case ValueTag.RomFunction:
				cpu.pushFrame(valueTag(method), valuePayload(method), args.registers, 0, 0, args.length, destination, result);
				return false;
			case ValueTag.BuiltinFunction:
				return cpu.runBuiltinFunction(valuePayload(method), frame, destination, result, args.length, args.registers, 0);
			case ValueTag.Table:
				invokeCallableTable(cpu, frame, destination, result, method, 0, args.length, -1, false, args.registers);
				return false;
			default: throw new LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
		}
	} finally {
		cpu.localRoots.length = rootBase;
		cpu.releaseRegisterBuiltinArgs(args);
	}
}

// The record and both parts in one admission (lj_tab.c newtab).
function reserveTableRecord(cpu: CPU, arraySize: number, hashNodes: number): number {
	return cpu.luaHeap.allocateRecord(TableRecords.HEADER_BYTES, true, VALUE_BYTES * arraySize,
		TableHeader.ArrayStorage, valueNil(), valueNil(), valueNil(), TableRecords.HEADER_BYTES + TableRecords.storageBytes(arraySize, hashNodes), TableRecords.hashStorageBytes(hashNodes), TableHeader.HashStorage);
}

export function allocateTable(cpu: CPU, arraySize: number, hashSize: number): number {
	const hashCapacity = tableHashCapacity(hashSize);
	const address = reserveTableRecord(cpu, arraySize, hashCapacity);
	cpu.gc.tables.initialize(address, arraySize, hashCapacity);
	cpu.gc.publishObject(address);
	return address;
}

// lj_tab.c lj_tab_dup.
export function allocateTemplateTable(cpu: CPU, source: TableTemplate): number {
	const address = reserveTableRecord(cpu, source.arraySize, source.hashSize);
	cpu.gc.tables.initializeFromTemplate(address, source);
	cpu.gc.publishObject(address);
	if (cpu.localRootScopeDepth > 0) cpu.localRoots.push(valueTable(address));
	return address;
}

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
	if (invokeImplicit(cpu, frame, result.value, destination, SINGLE_CALL_RESULT, valueTable(result.receiver), key)) finishConcatReturns(cpu);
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
	if (invokeImplicit(cpu, frame, assignment.value, 0, DISCARD_CALL_RESULT, valueTable(assignment.receiver), key, value)) finishConcatReturns(cpu);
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

export function executeSetList(cpu: CPU, frame: CallFrame, a: number, offset: number): void {
	const registers = frame.registers;
	if (registers.getTag(a) !== ValueTag.Table) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	const count = frame.top - a - 1;
	// An open SETLIST consumes MULTRES; it does not produce one, so Top is
	// left as is (C++ CPU::executeSetList).
	if (count > 0) cpu.gc.tables.writeArrayRange(registers.getPayload(a), offset, registers, a + 1, count);
}

export function executeLength(cpu: CPU, frame: CallFrame, destination: number, source: number): boolean {
	const registers = frame.registers;
	switch (registers.getTag(source)) {
		case ValueTag.String:
			registers.setInteger(destination, cpu.stringPool.byteLength(registers.getStringId(source)));
			return false;
		case ValueTag.Table: {
			const record = registers.getPayload(source);
			const method = cpu.gc.tables.metafield(record, LENGTH_KEY);
			if (!isNil(method)) {
				const operand = valueTable(record);
				if (invokeImplicit(cpu, frame, method, destination, SINGLE_CALL_RESULT, operand, operand)) finishConcatReturns(cpu);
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
