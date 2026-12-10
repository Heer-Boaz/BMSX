import { MODE_KEY } from '../../machine/ts/spec/blua32/machine_strings';
import { VALUE_BYTES, valueTag, ValueTag, type Value } from '../../machine/ts/spec/blua32/value';
import { GcPhase } from '../../machine/ts/machine/cpu/gc_heap';
import { HEAP_PAGE_SIZE } from '../../machine/ts/spec/bmsx/memory_map';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { DeviceScheduler } from '../../machine/ts/machine/scheduler/device';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';

import {
	isNil, valuesEqual, valueBool, valueInteger, valueFloat, valueNil, valueString, valueTable,
} from '../../machine/ts/machine/cpu/value';
import { BuiltinFunctionId } from '../../machine/ts/spec/blua32/builtin';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { LUA_FAULT_REASON_OUT_OF_MEMORY } from '../../machine/ts/spec/blua32/cop0';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ } from '../helpers/blua32';
import { compileTableIterationTest } from '../helpers/table_iteration';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
import { compiledEntryAt } from '../helpers/cpu_execution';
for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {

 test(`NEXT source result counts remain one nil or a key/value pair (${backend})`, () => {
  const image = compileTableIterationTest(`
local function capture(...) return select('#', ...), ... end
local values<const> = { [false] = false }
local count, key, value = capture(next(values, nil))
assert(count == 2 and key == false and value == false)
count, key, value = capture(next(values, key))
assert(count == 1 and key == nil and value == nil)
count, key, value = capture(next({33}))
assert(count == 2 and key == 1 and value == 33)
count, key, value = capture(next({}))
assert(count == 1 and key == nil and value == nil)
return true`, 3);
  const { cpu } = createTestSystemCpu(image, backend);
  cpu.installBootPrimitives();
  assert.equal(cpu.run(100000), RunResult.Halted);
  const values: Value[] = [];
  cpu.readCompletionValues(values);
  assert.deepEqual(values.map(valueTag), [ValueTag.True]);
 });

 for (const [array, hash] of [[0, 0], [63, 0], [0, 63], [9, 33]]) {
  test(`NEWT publishes a fresh empty table at the base charge (${backend}, ${array}, ${hash})`, () => {
   const text = new Uint8Array(2 * INSTRUCTION_BYTES);
   writeABC(text, 0, Bc.NEWT, 0, array, hash);
   writeAJ(text, 1, Bc.JMP, 0, -2);
   const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 1 }] });
   const { cpu } = createTestSystemCpu(image, backend);
   const loopCharge = BASE_CYCLES[OpCode.NEWT] + BASE_CYCLES[OpCode.JMP];
   cpu.run(Math.ceil(20000 / loopCharge) * loopCharge);
   const entry = image.image.functions[0].codeAddress;
   if (backend === CpuExecutionBackend.JavaScript) {
    const page = cpu.rootThread.currentFrame!.code!;
    assert.ok(page.compiledBlocks!.entries[0], 'the NEWT entry is compiled before its cycle check');
   }
   assert.equal(cpu.readFramePc(0), entry, 'whole loop iterations end at the loop head');
   const grant = BASE_CYCLES[OpCode.NEWT];
   assert.equal(cpu.run(grant), RunResult.Yielded);
   assert.equal(cpu.instructionBudgetRemaining, 0);
   assert.equal(cpu.rootThread.currentFrame!.pc, image.image.functions[0].codeAddress + INSTRUCTION_BYTES);
   const table = cpu.rootThread.currentFrame!.registers.getPayload(0);
   cpu.gc.tables.forEachStoredEntry(table, () => assert.fail('new table contains a mapping'));
  });
 }

 for (const prefix of [0, 256]) test(`sparse shrink preserves holes, false and a live reference (${backend}, prefix=${prefix})`, () => {
  const text = new Uint8Array(2 * INSTRUCTION_BYTES);
  writeABC(text, 0, Bc.SETT, 0, 1, 2); writeAJ(text, 1, Bc.JMP, 0, -1);
  const image = linkRawTestSystemBlua32({ text, systemGlobalNames: ['shrinking'], functions: [{ firstWord: 0, wordCount: 2, maxStack: 3 }] });
  const { cpu } = createTestSystemCpu(image, backend), tables = cpu.gc.tables, old = 2047;
  const t = cpu.createTable(old, 128), child = cpu.createTable();
  cpu.setSystemGlobalByKey(cpu.stringPool.intern('shrinking'), valueTable(t));
  const value = (i: number) => i % 3 ? valueInteger(-i) : valueBool(false);
  for (let i = -128; i <= old; ++i) if (i && (i <= prefix || !(i % 16))) tables.setInteger(t, i, value(i));
  tables.setInteger(t, old - 15, valueTable(child));
  const frame = cpu.rootThread.currentFrame!;
  frame.registers.setTable(0, t); frame.registers.setInteger(1, old + 1); frame.registers.setInteger(2, 73); frame.top = 3;
  const before = cpu.captureRuntimeState(), ram = cpu.memory.captureSaveState();
  for (const replay of [false, true]) {
   if (replay) { cpu.memory.restoreSaveState(ram); cpu.restoreRuntimeState(before); }
   assert.ok(isNil(tables.getInteger(t, old + 1)));
   assert.equal(cpu.run(1), RunResult.Yielded);
   assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.SETT]);
   cpu.collectTrackedHeapBytes();
   assert.equal(cpu.gc.tableRecordAddress(child), child);
   for (let i = -128; i <= old; ++i) {
    const expected = i === old - 15 ? valueTable(child) : i && (i <= prefix || !(i % 16)) ? value(i) : valueNil();
    assert.ok(valuesEqual(tables.getInteger(t, i), expected), `lost sparse key ${i}`);
   }
   assert.equal(tables.getInteger(t, old + 1), valueInteger(73));
  }
 });

 for (const protect of [false, true]) for (const dense of [false, true]) test(`rawset publishes before growing its result window (${backend}, protected=${protect}, dense=${dense})`, () => {
  const text = new Uint8Array(3 * INSTRUCTION_BYTES);
  writeABC(text, 0, Bc.CALL, 0, protect ? 5 : 4, 17);
  writeAD(text, 1, Bc.HALT, 0, 0);
  writeAJ(text, 2, Bc.JMP, 0, -2);
  const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 16 }] });
  const { cpu } = createTestSystemCpu(image, backend), frame = cpu.rootThread.currentFrame!, r = frame.registers;
  const t = cpu.createTable(dense ? 2048 : 0, dense ? 0 : 256), tables = cpu.gc.tables;
  const key = dense ? valueInteger(2049) : valueString(cpu.stringPool.intern('new'));
  for (let i=1; i<=(dense ? 2048 : 256); ++i) tables.setInteger(t, dense ? i : -i, valueInteger(i));
  const a = protect ? 1 : 0;
  if (protect) r.setBuiltinFunction(0, BuiltinFunctionId.PCall);
  r.setBuiltinFunction(a, BuiltinFunctionId.RawSet);
  r.setTable(a+1, t); r.set(a+2, key); r.setInteger(a+3, 9);
  frame.top = a + 4;
  assert.equal(cpu.run(1), RunResult.Yielded);
  assert.equal(tables.get(t, key), valueInteger(9));
  assert.equal(frame.registers.get(a), valueTable(t));
  if (protect) assert.ok(valuesEqual(frame.registers.get(0), valueBool(true)));
  assert.ok(isNil(frame.registers.get(15)));
 });

}

for (const backend of [CpuExecutionBackend.Interpreter]) {
 for (const scenario of ['array-growth', 'hash-to-array', 'array-to-hash', 'mixed', 'same-capacity', 'weak-collection', 'failed-growth'] as const) {
  test(`table rebuild preserves its fixed semantic miss and recovery charges: ${scenario} (${backend})`, () => {
   const text = new Uint8Array(34 * INSTRUCTION_BYTES);
   writeABC(text, 0, Bc.SETT, 0, 1, 2);
   writeAJ(text, 1, Bc.JMP, 0, -2);
   writeAD(text, 32, Bc.HALT, 0, 0);
   writeAJ(text, 33, Bc.JMP, 0, -2);
   const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 5 },
    { firstWord: 32, wordCount: 2 }], exceptionFunctionIndex: 1 });
   const { cpu } = createTestSystemCpu(image, backend);
   const frame = cpu.rootThread.currentFrame!, r = frame.registers;
   const entry = image.image.functions[0].codeAddress;
   r.setTable(0, cpu.createTable(0, 1)); r.set(1, valueString(cpu.stringPool.intern('warm'))); r.setInteger(2, 73);
   const loopCharge = BASE_CYCLES[OpCode.SETT] + BASE_CYCLES[OpCode.JMP];
   cpu.run(Math.ceil(10000 / loopCharge) * loopCharge);
   assert.equal(cpu.readFramePc(0), entry, 'whole loop iterations end at the loop head');
   if (backend === CpuExecutionBackend.JavaScript) {
    assert.ok(compiledEntryAt(frame, entry));
   }
   const field = valueString(cpu.stringPool.intern('field'));
   const other = valueString(cpu.stringPool.intern('other'));
   const array = scenario === 'array-growth' ? 2 : scenario === 'array-to-hash' ? 8 : scenario === 'mixed' ? 4 : 0;
   const hash = scenario === 'hash-to-array' || scenario === 'mixed' || scenario === 'same-capacity' || scenario === 'weak-collection' ? 2 : scenario === 'failed-growth' ? 1024 : 0;
   const table = cpu.createTable(array, hash);
   r.setTable(0, table); r.setInteger(2, 73); frame.top = 5;
   if (scenario === 'array-growth') {
    cpu.gc.tables.setInteger(table, 1, valueInteger(11)); cpu.gc.tables.setInteger(table, 2, valueInteger(22)); r.setInteger(1, 3);
   } else if (scenario === 'hash-to-array') {
    cpu.gc.tables.setInteger(table, 1, valueInteger(11)); cpu.gc.tables.setInteger(table, 3, valueInteger(33)); r.setInteger(1, 2);
   } else if (scenario === 'array-to-hash') {
    cpu.gc.tables.setInteger(table, 8, valueInteger(88)); r.setInteger(1, 9);
   } else if (scenario === 'mixed') {
    cpu.gc.tables.setInteger(table, 1, valueInteger(11)); cpu.gc.tables.setInteger(table, 4, valueInteger(44)); cpu.gc.tables.set(table, field, valueInteger(55)); cpu.gc.tables.set(table, other, valueInteger(66));
    r.setInteger(1, 9);
   } else if (scenario === 'same-capacity') {
    cpu.gc.tables.set(table, field, valueInteger(55)); cpu.gc.tables.set(table, other, valueInteger(66)); cpu.gc.tables.set(table, other, valueNil());
    r.set(1, valueString(cpu.stringPool.intern('third')));
   } else if (scenario === 'weak-collection') {
    const mode = cpu.createTable(0, 1);
    cpu.gc.tables.setStringKey(mode, MODE_KEY, valueString(cpu.stringPool.intern('v'))); cpu.gc.tables.setMetatableAddress(table, mode);
    cpu.gc.tables.set(table, field, valueTable(cpu.createTable())); cpu.gc.tables.set(table, other, valueTable(cpu.createTable()));
    r.set(1, valueString(cpu.stringPool.intern('third')));
    while (cpu.gc.phase() !== GcPhase.Atomic) cpu.gc.step();
    const trackedBytes = cpu.luaHeap.usedBytes();
    cpu.luaHeap.setCollectionTarget(trackedBytes);
   } else {
    for (let i = 0; i < 1024; ++i) cpu.gc.tables.set(table, valueFloat(i + 0.5), valueInteger(i));
    r.setFloat(1, 1024.5);
    const retainedSlots = ((cpu.luaHeap.capacity() - cpu.luaHeap.usedBytes() - 20 * HEAP_PAGE_SIZE) / VALUE_BYTES) | 0;
    r.setTable(4, cpu.createTable(retainedSlots));
    cpu.collectTrackedHeapBytes();
    cpu.luaHeap.setCollectionTarget(cpu.luaHeap.capacity());
    // Claim all remaining page runs so the live table has no contiguous
    // replacement backing even after the emergency collection.
    while (cpu.heapAllocator.allocate(HEAP_PAGE_SIZE, true) !== 0) { /* fixture-owned RAM */ }
   }
   const key = r.get(1);
   assert.equal(cpu.run(BASE_CYCLES[OpCode.SETT]), RunResult.Yielded);
   assert.equal(cpu.instructionBudgetRemaining, 0, 'SETT pays only its opcode tariff, including on OOM');
   assert.equal(cpu.readFramePc(0), scenario === 'failed-growth' ? entry : entry + INSTRUCTION_BYTES);
   if (scenario === 'failed-growth') {
    assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_OUT_OF_MEMORY);
    assert.ok(isNil(cpu.gc.tables.get(table, key)), 'failed admission performs no insertion');
    assert.equal(cpu.gc.tables.get(table, valueFloat(0.5)), valueInteger(0), 'existing mappings survive failed admission');
   } else {
    assert.equal(cpu.gc.tables.get(table, key), valueInteger(73));
    if (scenario === 'weak-collection') {
     // Direct grant admission finishes the pre-existing atomic pass before SETT.
     assert.equal(cpu.instructionBudgetRemaining, 0, 'final work uses no guest grant');
     assert.ok(isNil(cpu.gc.tables.get(table, field)));
     assert.ok(isNil(cpu.gc.tables.get(table, other)));
     assert.equal(cpu.gc.tables.get(table, key), valueInteger(73));
    }
   }
  });
 }

 test(`host table rebuilds touch only transient CPU grant scratch, not scheduler or checkpoint time (${backend})`, () => {
  const text = new Uint8Array(2 * INSTRUCTION_BYTES);
  writeABC(text, 0, Bc.SETT, 0, 1, 2);
  writeAJ(text, 1, Bc.JMP, 0, -1);
  const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 3 }] });
  const { cpu } = createTestSystemCpu(image, backend), scheduler = new DeviceScheduler(cpu);
  scheduler.setNowCycles(73);
  const r = cpu.rootThread.currentFrame!.registers, table = cpu.createTable();
  const key = valueString(cpu.stringPool.intern('field'));
  r.setTable(0, table); r.set(1, key); r.setInteger(2, 91); cpu.rootThread.currentFrame!.top = 3;
  cpu.instructionBudgetRemaining = 29;
  cpu.gc.tables.set(table, key, valueInteger(37));
  assert.equal(cpu.instructionBudgetRemaining, 29);
  assert.equal(scheduler.currentNowCycles(), 73, 'host storage work does not advance machine time');
  const saved = cpu.captureRuntimeState();
  cpu.instructionBudgetRemaining = -99;
  assert.deepEqual(cpu.captureRuntimeState(), saved, 'grant scratch is not checkpoint state');
  cpu.restoreRuntimeState(saved);
  assert.equal(cpu.instructionBudgetRemaining, -99, 'restore does not price reconstructed storage');
  assert.equal(scheduler.currentNowCycles(), 73);
  assert.equal(cpu.run(1), RunResult.Yielded);
  assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.SETT], 'the next execution owns a fresh grant');
  assert.equal(cpu.gc.tables.get(cpu.rootThread.currentFrame!.registers.getPayload(0), key), valueInteger(91));
 });

}
