import {
	LUA_FAULT_REASON_CALL_NON_FUNCTION, LUA_FAULT_REASON_INVALID_ARGUMENT, LUA_FAULT_REASON_METATABLE_LOOP,
	LUA_FAULT_REASON_ASSIGN_NON_TABLE, LUA_FAULT_REASON_READ_ONLY_TABLE, LUA_FAULT_REASON_INDEX_NON_TABLE,
	LUA_FAULT_REASON_UNKNOWN,
} from '../../../spec/blua32/cop0';
import { CALL_KEY, LENGTH_KEY } from '../../../spec/blua32/machine_strings';
import { tableHashCapacity } from '../../../spec/blua32/table_format';
import { VALUE_BYTES, ValueTag, valuePayload, valueTag, valueTagIsFunction, type Value } from '../../../spec/blua32/value';
import type { CPU } from '../cpu';
import { LuaExecutionError } from '../errors';
import { DISCARD_CALL_RESULT, type CallFrame, SINGLE_CALL_RESULT } from '../frames/call_state';
import { MM_LENGTH, TableRecords, TableHeader, type TableTemplate, TableLookupStatus, type TableLookupResult } from '../values/table';
import { valueTable, valueNil, isNil } from '../values/value';
import type { ValueSlots } from '../values/value_slots';
import { finishConcatReturns } from './concat';

function callMetamethod(cpu: CPU, table: Value, depth: number): Value {
	if (depth === 15) throw new LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
	const method = cpu.gc.tables.metafield(valuePayload(table), CALL_KEY);
	const tag = valueTag(method);
	if (tag !== ValueTag.Table && !valueTagIsFunction(tag)) throw new LuaExecutionError(LUA_FAULT_REASON_CALL_NON_FUNCTION);
	return method;
}

// lj_meta_call / Lua 5.5 tryfuncTM. Each receiver is rooted in the
// argument window, including when a later link needs stack growth.
export function prepareTableCall(cpu: CPU, frame: CallFrame, a: number, b: number): number {
	if (!b) b = Math.max(frame.top - a, 1);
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

// Protected and implicit invocations have no callee register to replace.
export function invokeCallableTable(cpu: CPU, frame: CallFrame, dest: number, result: number, target: Value, base: number, count: number,
	continuation: number, detached?: ValueSlots): void {
	const first = cpu.localRoots.length;
	const scratch = cpu.acquireBuiltinResults();
	try {
		let depth = 0;
		do {
			cpu.localRoots.push(target);
			target = callMetamethod(cpu, target, depth++);
		} while (valueTag(target) === ValueTag.Table);
		cpu.localRoots.push(target);
		const slots = scratch.slots;
		slots.reserveCapacity(depth + count);
		for (let i = 0; i < depth; ++i) slots.set(i, cpu.localRoots[first + depth - 1 - i]);
		(detached ?? frame.thread.stackRegisters).copyRangeTo(slots, depth, detached ? base : frame.stackBase + base, count);
		count += depth;
		const tag = valueTag(target);
		if (continuation >= 0) cpu.invokeProtectedTarget(continuation, target, 0, count, slots);
		else if (tag !== ValueTag.BuiltinFunction) cpu.pushFrame(tag, valuePayload(target), slots, 0, 0, count, dest, result);
		else if (cpu.runBuiltinFunction(valuePayload(target), frame, dest, result, count, slots, 0)) finishConcatReturns(cpu);
	} finally {
		cpu.releaseBuiltinResults(scratch);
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
				invokeCallableTable(cpu, frame, destination, result, method, 0, args.length, -1, args.registers);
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
	if (invokeImplicit(cpu, frame, result.value, destination, SINGLE_CALL_RESULT, valueTable(result.receiver), key)) finishConcatReturns(cpu);
}

export function storeTableIndex(cpu: CPU, frame: CallFrame, base: Value, key: Value, value: Value, ownSlot: number): void {
	if (valueTag(base) !== ValueTag.Table) throw nonTableStoreError(base);
	const tables = cpu.gc.tables, assignment = tables.lookup;
	tables.resolveAssignment(base, key, assignment, ownSlot);
	if (assignment.status === TableLookupStatus.Store) {
		tables.set(assignment.receiver, key, value, assignment.slot); return;
	}
	if (assignment.status === TableLookupStatus.ChainExhausted) throw new LuaExecutionError(LUA_FAULT_REASON_METATABLE_LOOP);
	if (assignment.status === TableLookupStatus.NonTable) throw new LuaExecutionError(LUA_FAULT_REASON_ASSIGN_NON_TABLE);
	if (invokeImplicit(cpu, frame, assignment.value, 0, DISCARD_CALL_RESULT, valueTable(assignment.receiver), key, value)) finishConcatReturns(cpu);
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
		case ValueTag.Table: {
			const record = registers.getPayload(source);
			const method = cpu.gc.tables.metafield(record, LENGTH_KEY, MM_LENGTH);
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
