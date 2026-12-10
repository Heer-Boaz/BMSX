import { valuePayload, ValueTag } from '../../machine/ts/spec/blua32/value';
import * as ClosureRecord from '../../machine/ts/machine/cpu/closure';
import assert from 'node:assert/strict';
import { UPVALUE_RECORD_KIND, store } from '../../machine/ts/machine/cpu/upvalue';
import { asClosure, valueFloatBits, valueInteger, valueNil } from '../../machine/ts/machine/cpu/value';
import { allocatedObjectRecords, captureCpuCheckpoint, restoreCpuCheckpoint } from '../helpers/cpu_execution';
import { test } from 'node:test';
import { THREAD_RECORD_KIND } from '../../machine/ts/machine/cpu/thread';
import { GcPhase } from '../../machine/ts/machine/cpu/gc_heap';
import { LUA_BOOT_PRIMITIVES } from '../../machine/ts/spec/blua32/builtin';
import { valueTable, valueBuiltinFunction } from '../../machine/ts/machine/cpu/value';
import { ValueStorage } from '../../machine/ts/machine/cpu/value_storage';
import { type CPU, RunResult } from '../../machine/ts/machine/cpu/cpu';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeAD, writeAJ } from '../helpers/blua32';
import { runGuestToHalt } from '../helpers/cpu_test_harness';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
function machine(): CPU {
	const text = new Uint8Array(5 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.CLOSURE, 1, 0);
	writeAD(text, 1, Bc.HALT, 0, 0);
	// Resumed, the function leaves the scope of r0 (closing its capture, LuaJIT UCLO) and returns.
	writeAJ(text, 2, Bc.JMP, 1, 0);
	writeAD(text, 3, Bc.RET, 0, 1);
	writeAD(text, 4, Bc.RET, 0, 1);
	const { cpu } = createTestSystemCpu(linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 4, maxStack: 8 },
		{ firstWord: 4, wordCount: 1, maxStack: 1, staticClosure: false, upvalueDescs: [{ inStack: true, index: 0, immutable: false }] },
	], closureRelocations: [{ wordIndex: 0, functionIndex: 1 }] }));
	runGuestToHalt(cpu, 1000);
	return cpu;
}
function checkReferences(cpu: CPU): void {
	const { gc } = cpu;
	const records = allocatedObjectRecords(cpu);
	for (const address of records) {
		switch (cpu.memory.readRamRecordByte(address)) {
			case ValueTag.Table: assert.equal(gc.tableRecordAddress(address), address); break;
			case ValueTag.Closure: assert.equal(gc.closureRecordAddress(address), address); break;
			case UPVALUE_RECORD_KIND: assert.equal(gc.cellRecordAddress(address), address); break;
			case THREAD_RECORD_KIND: assert.equal(gc.threadRecordAddress(address), address); break;
		}
	}
	assert.equal(new Set(records).size, records.length);
}

test('32-bit object payloads survive heap growth and collection', () => {
	const cpu = machine(), frame = cpu.rootThread.currentFrame!;
	const captured = frame.registers.getClosure(1);
	const cell = ClosureRecord.captureAddress(cpu.memory, captured, 0);
	assert.equal(frame.registers.getPayload(1), captured);
	assert.equal(cpu.gc.closureRecordAddress(cell), 0);
	checkReferences(cpu);
	const roots = cpu.createTable(512), slots = new ValueStorage(400);
	frame.registers.setTable(0, roots); frame.top = 2;
	for (let i = 0; i < slots.capacity; ++i) {
		const object = cpu.createTable(); cpu.gc.tables.setInteger(roots, i + 1, valueTable(object));
		slots.words[2 * i] = object; slots.words[2 * i + 1] = ValueTag.Table;
	}
	cpu.collectTrackedHeapBytes();
	for (let i = 0; i < slots.capacity; ++i) assert.equal(cpu.gc.tableRecordAddress(slots.words[2 * i]), valuePayload(cpu.gc.tables.getInteger(roots, i + 1)));
	checkReferences(cpu);
});

test('collection releases the storage of an unrooted table', () => {
	const cpu = machine(); cpu.collectTrackedHeapBytes();
	const dead = cpu.createTable(), used = cpu.heapAllocator.occupiedBytes();
	cpu.collectTrackedHeapBytes();
	assert.equal(cpu.gc.tableRecordAddress(dead), 0);
	assert.ok(cpu.heapAllocator.occupiedBytes() < used);
});

test('equally initialized CPUs have independent address spaces', () => {
	const first = machine(), second = machine(), a = first.createTable(), b = second.createTable();
	first.gc.tables.setInteger(a, 1, valueInteger(73));
	second.gc.tables.setInteger(b, 1, valueInteger(85));
	assert.equal(first.gc.tables.getInteger(a, 1), valueInteger(73));
	assert.equal(second.gc.tables.getInteger(b, 1), valueInteger(85));
});

test('restore publishes physical roots and drops discarded future records', () => {
	const cpu = machine(), frame = cpu.rootThread.currentFrame!, roots = cpu.createTable(4);
	frame.registers.setTable(0, roots); frame.top = 2;
	for (let i = 1; i <= 4; ++i) cpu.gc.tables.setInteger(roots, i, valueTable(cpu.createTable()));
	cpu.createTable();
	cpu.createTable();
	cpu.collectTrackedHeapBytes();
	const saved = cpu.captureRuntimeState(), thread = cpu.rootThread.address, canonical = frame.closure;
	const root = frame.registers.get(0), fourth = cpu.gc.tables.getInteger(roots, 4);
	const ram = cpu.memory.captureSaveState();
	for (let iteration = 0; iteration < 64; ++iteration) {
		const future = Array.from({ length: 12 }, () => cpu.createTable());
		cpu.memory.restoreSaveState(ram);
		cpu.restoreRuntimeState(saved);
		assert.equal(cpu.rootThread.address, thread);
		assert.equal(cpu.rootThread.currentFrame!.closure, canonical);
		assert.equal(cpu.rootThread.currentFrame!.registers.get(0), root);
		assert.equal(cpu.gc.tables.getInteger(valuePayload(root), 4), fourth);
		for (const object of future) assert.equal(cpu.gc.tableRecordAddress(object), 0);
		checkReferences(cpu);
		assert.deepEqual(cpu.captureRuntimeState(), saved);
		assert.deepEqual([cpu.createTable(), cpu.createTable()], future.slice(0, 2).map(table => table));
		cpu.memory.restoreSaveState(ram);
		cpu.restoreRuntimeState(saved);
	}
});

test('incremental GC and phase-preserving restore keep physical attachments synchronized', () => {
	const cpu = machine(), roots = cpu.createTable(1024), frame = cpu.rootThread.currentFrame!;
	frame.registers.setTable(0, roots); frame.top = 2;
	for (let i = 1; i <= 1000; ++i) {
		cpu.gc.tables.setInteger(roots, i, valueTable(cpu.createTable(1, 1)));
		const dead = cpu.createTable(1); cpu.gc.tables.setInteger(dead, 1, valueTable(cpu.createTable()));
	}
	const phases = new Set<GcPhase>();
	for (let step = 0; step < 1000; ++step) {
		cpu.gc.step(); checkReferences(cpu);
		const saved = cpu.captureRuntimeState(); phases.add(cpu.gc.phase());
		cpu.restoreRuntimeState(saved); checkReferences(cpu);
		assert.deepEqual(cpu.captureRuntimeState(), saved);
		if (!cpu.gc.active()) break;
	}
	for (const phase of [GcPhase.Mark, GcPhase.Atomic, GcPhase.Sweep, GcPhase.Pause]) assert.ok(phases.has(phase));
});


test('builtin function identities survive collection and own rewind', () => {
	const cpu = machine(), frame = cpu.rootThread.currentFrame!, functions = cpu.createTable(LUA_BOOT_PRIMITIVES.length);
	frame.registers.setTable(0, functions); frame.top = 2;
	for (const builtin of LUA_BOOT_PRIMITIVES) cpu.gc.tables.setInteger(functions, builtin.id + 1, valueBuiltinFunction(builtin.id));
	cpu.gc.collect();
	const checkpoint = captureCpuCheckpoint(cpu);
	frame.registers.set(0, valueNil()); cpu.gc.collect();
	restoreCpuCheckpoint(cpu, checkpoint);
	const restored = cpu.rootThread.currentFrame!.registers.getPayload(0);
	for (const builtin of LUA_BOOT_PRIMITIVES) assert.equal(cpu.gc.tables.getInteger(restored, builtin.id + 1), valueBuiltinFunction(builtin.id));
});


test('a closed capture is read from RAM, rewound with RAM and released by collection', () => {
	const cpu = machine(), frame = cpu.rootThread.currentFrame!;
	const key = cpu.stringPool.intern('saved_capture');
	cpu.setGlobalByKey(key, frame.registers.get(1));
	const closure = frame.registers.getClosure(1);
	const address = ClosureRecord.captureAddress(cpu.memory, closure, 0);
	const open = captureCpuCheckpoint(cpu);
	const oldCapacity = frame.thread.stackRegisters.capacity();
	frame.thread.resizeStack(80);
	frame.registers.setFloatBits(0, 0xffa12345);
	assert.equal(cpu.readClosureUpvalue(closure, 0), valueFloatBits(0xffa12345));
	frame.thread.resizeStack(oldCapacity);
	store(cpu.gc, address, ValueTag.Float, 0x80000000);
	assert.equal(frame.registers.get(0), valueFloatBits(0x80000000));
	frame.registers.setFloatBits(0, 0xffa12345);
	cpu.clearHaltUntilIrq();
	assert.equal(cpu.run(100), RunResult.Halted);
	assert.equal(cpu.getFrameDepth(), 0);
	assert.equal(cpu.readClosureUpvalue(closure, 0), valueFloatBits(0xffa12345));
	const checkpoint = captureCpuCheckpoint(cpu);
	store(cpu.gc, address, ValueTag.Float, 0x80000000);
	assert.equal(cpu.readClosureUpvalue(closure, 0), valueFloatBits(0x80000000));
	restoreCpuCheckpoint(cpu, open);
	cpu.rootThread.currentFrame!.registers.setInteger(0, 44);
	assert.equal(cpu.readClosureUpvalue(closure, 0), valueInteger(44));
	restoreCpuCheckpoint(cpu, checkpoint);
	const restored = asClosure(cpu.getGlobalByKey(key));
	assert.equal(cpu.readClosureUpvalue(restored, 0), valueFloatBits(0xffa12345));
	cpu.collectTrackedHeapBytes();
	const arena = cpu.heapAllocator, occupied = arena.occupiedBytes();
	cpu.setGlobalByKey(key, valueNil());
	cpu.collectTrackedHeapBytes();
	assert.ok(arena.occupiedBytes() < occupied);
});

test('discarding the last closure does not lose a still-live local', () => {
	const cpu = machine(), frame = cpu.rootThread.currentFrame!, gc = cpu.gc;
	const local = cpu.createTable(); gc.tables.setInteger(local, 1, valueInteger(73));
	frame.registers.setTable(0, local); frame.registers.setNil(1);
	gc.collect();
	assert.equal(gc.tables.getInteger(frame.registers.getPayload(0), 1), valueInteger(73));
	frame.registers.setNil(0); gc.collect();
	assert.equal(gc.tableRecordAddress(local), 0);
});

test('restoring a suspended sweep keeps its cursor when a new object is added', () => {
	const cpu = machine(), { gc } = cpu;
	// Older garbage keeps the sweep in progress past one allocation's assist.
	for (let i = 0; i < 64; ++i) cpu.createTable();
	const dead = cpu.createTable();
	const keep = cpu.createTable();
	cpu.rootThread.currentFrame!.registers.set(0, valueTable(keep));
	while (gc.phase() !== GcPhase.Sweep) gc.step();
	assert.equal(gc.step(valueNil(), valueNil(), valueNil(), 0, false, 1), 1);
	assert.equal(gc.tableRecordAddress(dead), dead);
	const suspended = captureCpuCheckpoint(cpu);
	const finish = () => {
		const fresh = cpu.createTable();
		assert.equal(gc.step(valueNil(), valueNil(), valueNil(), 0, false, 1), 1);
		assert.equal(gc.tableRecordAddress(dead), 0, 'a new head does not disturb the suspended cursor');
		while (gc.active()) gc.step();
		assert.equal(gc.tableRecordAddress(fresh), fresh);
		assert.equal(gc.tableRecordAddress(keep), keep);
		return fresh;
	};
	const fresh = finish();
	const finished = cpu.memory.captureSaveState();
	restoreCpuCheckpoint(cpu, suspended);
	assert.equal(finish(), fresh);
	assert.deepEqual(cpu.memory.ramData(), finished.ram);
});
