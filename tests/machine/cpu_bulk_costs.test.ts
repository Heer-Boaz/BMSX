import { GC_LAST_EPOCH_WORK, GC_WORK_WORD_CYCLES, GcPhase } from '../../machine/ts/machine/cpu/gc_heap';
import { HEAP_GC_CONTROL_OFFSET } from '../../machine/ts/machine/cpu/heap_allocator';
import { HEAP_PAGE_SIZE } from '../../machine/ts/spec/bmsx/memory_map';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { DeviceScheduler } from '../../machine/ts/machine/scheduler/device';
import { CpuRunKind, RunResult } from '../../machine/ts/machine/cpu/cpu';

import { canonicalTableKey, isNil, valuesEqual, valueBool, valueInteger, valueFloat, valueNil, valueString, valueTable, type Value } from '../../machine/ts/machine/cpu/value';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { BuiltinFunctionId, LUA_BOOT_PRIMITIVES } from '../../machine/ts/spec/blua32/builtin';
import { INSTRUCTION_BYTES, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { LUA_FAULT_REASON_OUT_OF_MEMORY } from '../../machine/ts/spec/blua32/cop0';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { createTestSystemCpu, linkRawTestSystemBlua32 } from '../helpers/blua32';
import { compileTableIterationTest } from '../helpers/table_iteration';

for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
 test(`NEXT ignores physical scan slots and completes an exhausted primitive (${backend})`, () => {
  const text = new Uint8Array(3 * INSTRUCTION_BYTES);
  writeInstruction(text, 0, OpCode.CALL, 0, 3, 0);
  writeInstruction(text, 1, OpCode.K1, 7, 0, 0);
  writeInstruction(text, 2, OpCode.JMP, 0, 63, 61, 255);
  const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 8 }],
   systemGlobalNames: LUA_BOOT_PRIMITIVES.map(primitive => primitive.name) });
  const { cpu } = createTestSystemCpu(image, backend);
  cpu.installBootPrimitives();
  const next = cpu.getSystemGlobalByKey(cpu.stringPool.intern('__bmsx_next'));
  const frame = cpu.rootThread.currentFrame!;
  const entry = image.image.functions[0].codeAddress;
  const grant = BASE_CYCLES[OpCode.CALL] + 1;
  const runNext = (table: number, after: Value, count: number) => {
   cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
   frame.registers.set(0, next);
   frame.registers.setTable(1, table);
   frame.registers.set(2, after);
   frame.registers.setInteger(7, 91);
   assert.equal(cpu.runUntilDepth(0, grant), RunResult.Yielded);
   assert.equal(cpu.instructionBudgetRemaining, -count,
    'NEXT charges only the primitive and the receiving range');
   assert.equal(frame.top, count, 'success returns two values; exhaustion returns one nil');
   assert.equal(frame.pc, entry + INSTRUCTION_BYTES);
   assert.equal(frame.registers.getInteger(7), 91, 'the instruction following the admitted primitive does not execute');
   const key = frame.registers.get(0);
   if (count === 1) assert.ok(isNil(key));
   return canonicalTableKey(key);
  };
  const warm = cpu.createTable();
  for (let repeat = 0; repeat < 72; ++repeat) runNext(warm, valueNil(), 1);
  if (backend === CpuExecutionBackend.JavaScript) {
   assert.ok(frame.decodedPage!.compiledBlocks!.entries[(entry & (MAPPED_PAGE_BYTE_SIZE - 1)) / INSTRUCTION_BYTES], 'the measured NEXT calls use a warmed generated call entry');
  }

  for (const [array, hash] of [[5, 0], [0, 3], [5, 3]]) {
   const empty = cpu.createTable(array, hash);
   for (let repeat = 0; repeat < 3; ++repeat) runNext(empty, valueNil(), 1);
  }
  for (const [array, hash] of [[64, 0], [0, 64]]) {
   const table = cpu.createTable(array, hash);
   const entries = new Map<Value, Value>(array
    ? [[valueInteger(3), valueInteger(33)], [valueInteger(63), valueInteger(77)]]
    : [[valueString(cpu.stringPool.intern('sparse')), valueInteger(33)], [valueBool(false), valueBool(false)]]);
   for (const [key, val] of entries) cpu.gc.tables.set(table, key, val);
   let after = valueNil();
   while (entries.size) {
    after = runNext(table, after, 2);
    assert.ok(entries.has(after));
    assert.ok(valuesEqual(frame.registers.get(1), entries.get(after)!));
    entries.delete(after);
    cpu.gc.tables.set(table, after, valueNil());
   }
   runNext(table, after, 1);
  }
 });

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
  assert.equal(cpu.runUntilDepth(0, 100000), RunResult.Halted);
  const values: Value[] = [];
  cpu.readCompletionValues(values);
  assert.deepEqual(values, [valueBool(true)]);
 });

 for (const [array, hash] of [[0, 0], [63, 0], [0, 63], [9, 33]]) {
  test(`NEWT publishes a fresh empty table at the base charge (${backend}, ${array}, ${hash})`, () => {
   const text = new Uint8Array(2 * INSTRUCTION_BYTES);
   writeInstruction(text, 0, OpCode.NEWT, 0, array, hash);
   writeInstruction(text, 1, OpCode.JMP, 0, 63, 62, 255);
   const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 1 }] });
   const { cpu } = createTestSystemCpu(image, backend);
   cpu.runUntilDepth(0, 20000);
   const entry = image.image.functions[0].codeAddress;
   if (backend === CpuExecutionBackend.JavaScript) {
    const page = cpu.rootThread.currentFrame!.decodedPage!;
    assert.ok(page.compiledBlocks!.entries[(entry & (MAPPED_PAGE_BYTE_SIZE - 1)) / INSTRUCTION_BYTES], 'the NEWT entry is compiled before its cycle check');
   }
   cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
   const grant = BASE_CYCLES[OpCode.NEWT];
   assert.equal(cpu.runUntilDepth(0, grant), RunResult.Yielded);
   assert.equal(cpu.instructionBudgetRemaining, 0);
   assert.equal(cpu.rootThread.currentFrame!.pc, image.image.functions[0].codeAddress + INSTRUCTION_BYTES);
   const table = cpu.rootThread.currentFrame!.registers.getPayload(0);
   cpu.gc.tables.forEachStoredEntry(table, () => assert.fail('new table contains a mapping'));
  });
 }

 for (const prefix of [0, 256]) test(`sparse shrink preserves holes, false and a live reference (${backend}, prefix=${prefix})`, () => {
  const text = new Uint8Array(2 * INSTRUCTION_BYTES);
  writeInstruction(text, 0, OpCode.SETT, 0, 1, 2); writeInstruction(text, 1, OpCode.JMP, 0, 63, 63, 255);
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
   assert.equal(cpu.runUntilDepth(0, 1, cpu.rootThread.address, CpuRunKind.Scheduled), RunResult.Yielded);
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
  const text = new Uint8Array(2 * INSTRUCTION_BYTES);
  writeInstruction(text, 0, OpCode.CALL, 0, protect ? 5 : 4, 17);
  writeInstruction(text, 1, OpCode.HALT, 0, 0, 0);
  const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 5 }] });
  const { cpu } = createTestSystemCpu(image, backend), frame = cpu.rootThread.currentFrame!, r = frame.registers;
  const t = cpu.createTable(dense ? 2048 : 0, dense ? 0 : 256), tables = cpu.gc.tables;
  const key = dense ? valueInteger(2049) : valueString(cpu.stringPool.intern('new'));
  for (let i=1; i<=(dense ? 2048 : 256); ++i) tables.setInteger(t, dense ? i : -i, valueInteger(i));
  const a = protect ? 1 : 0;
  if (protect) r.setBuiltinFunction(0, BuiltinFunctionId.PCall);
  r.setBuiltinFunction(a, BuiltinFunctionId.RawSet);
  r.setTable(a+1, t); r.set(a+2, key); r.setInteger(a+3, 9);
  frame.top = a + 4;
  assert.equal(cpu.runUntilDepth(0, 1, cpu.rootThread.address, CpuRunKind.Scheduled), RunResult.Yielded);
  assert.equal(tables.get(t, key), valueInteger(9));
  assert.equal(frame.registers.get(a), valueTable(t));
  if (protect) assert.ok(valuesEqual(frame.registers.get(0), valueBool(true)));
  assert.ok(isNil(frame.registers.get(15)));
 });

 for (const op of [OpCode.SETT, OpCode.SETI, OpCode.SETFIELD, OpCode.CALL]) {
  test(`table writes publish at the opcode tariff even when the full hash grows (${backend}, ${op})`, () => {
   const text = new Uint8Array(2 * INSTRUCTION_BYTES);
   writeInstruction(text, 0, op, 0, op === OpCode.SETFIELD ? 0 : op === OpCode.CALL ? 4 : 1, op === OpCode.CALL ? 1 : 2);
   writeInstruction(text, 1, OpCode.JMP, 0, 63, 62, 255);
   const image = linkRawTestSystemBlua32({ text, constants: ['field'], functions: [{ firstWord: 0, wordCount: 2, maxStack: 5 }] });
   const { cpu } = createTestSystemCpu(image, backend);
   const frame = cpu.rootThread.currentFrame!, r = frame.registers;
   const entry = image.image.functions[0].codeAddress;
   const integer = op === OpCode.SETI;
   const key = integer ? valueInteger(1) : valueString(cpu.stringPool.intern('field'));
   const prepare = (array: number, hash: number) => {
    const table = cpu.createTable(array, hash);
    if (op === OpCode.CALL) {
     r.setBuiltinFunction(0, BuiltinFunctionId.RawSet); r.setTable(1, table);
     r.set(2, key); r.setInteger(3, 73);
    } else {
     r.setTable(0, table); r.set(1, key); r.setInteger(2, 73);
    }
    return table;
   };
   prepare(integer ? 1 : 0, integer ? 0 : 1); cpu.runUntilDepth(0, 10000);
   if (backend === CpuExecutionBackend.JavaScript) {
    assert.ok(frame.decodedPage!.compiledBlocks!.entries[(entry & (MAPPED_PAGE_BYTE_SIZE - 1)) / INSTRUCTION_BYTES],
     'the allocating miss is entered from an adopted generated region');
   }
   const table = prepare(0, 0);
   cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
   const base = BASE_CYCLES[op] + (op === OpCode.CALL ? 1 : 0);
   assert.equal(cpu.runUntilDepth(0, base), RunResult.Yielded);
   assert.equal(cpu.instructionBudgetRemaining, 0);
   assert.equal(frame.pc, entry + INSTRUCTION_BYTES);
   assert.equal(cpu.gc.tables.get(table, key), valueInteger(73));
   for (const hash of [8, 1024]) for (const kind of [CpuRunKind.Direct, CpuRunKind.Scheduled]) {
    const full = prepare(integer ? 0 : 512, hash);
    for (let i = 1; i <= hash; ++i) cpu.gc.tables.setInteger(full, -i, valueInteger(i));
    for (const payload of [73, 91]) {
     cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
     r.setInteger(op === OpCode.CALL ? 3 : 2, payload);
     const grant = 1;
     assert.equal(cpu.runUntilDepth(0, grant, cpu.rootThread.address, kind), RunResult.Yielded);
     const jumped = frame.pc === entry;
     assert.ok(frame.pc === entry + INSTRUCTION_BYTES || (jumped && backend === CpuExecutionBackend.JavaScript && op !== OpCode.CALL));
     assert.equal(cpu.instructionBudgetRemaining, grant - base - (jumped ? BASE_CYCLES[OpCode.JMP] : 0));
     assert.equal(cpu.gc.tables.get(full, key), valueInteger(payload));
     for (let i = 1; i <= hash; ++i) assert.equal(cpu.gc.tables.getInteger(full, -i), valueInteger(i));
    }
   }
  });
 }
}

for (const backend of [CpuExecutionBackend.Interpreter]) {
 for (const scenario of ['array-growth', 'hash-to-array', 'array-to-hash', 'mixed', 'same-capacity', 'weak-collection', 'failed-growth'] as const) {
  test(`table rebuild preserves its fixed semantic miss and recovery charges: ${scenario} (${backend})`, () => {
   const text = new Uint8Array(33 * INSTRUCTION_BYTES);
   writeInstruction(text, 0, OpCode.SETT, 0, 1, 2);
   writeInstruction(text, 1, OpCode.JMP, 0, 63, 62, 255);
   writeInstruction(text, 32, OpCode.HALT, 0, 0, 0);
   const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 5 },
    { firstWord: 32, wordCount: 1 }], exceptionFunctionIndex: 1 });
   const { cpu } = createTestSystemCpu(image, backend);
   const frame = cpu.rootThread.currentFrame!, r = frame.registers;
   const entry = image.image.functions[0].codeAddress;
   r.setTable(0, cpu.createTable(0, 1)); r.set(1, valueString(cpu.stringPool.intern('warm'))); r.setInteger(2, 73);
   cpu.runUntilDepth(0, 10000);
   if (backend === CpuExecutionBackend.JavaScript) {
    assert.ok(frame.decodedPage!.compiledBlocks!.entries[(entry & (MAPPED_PAGE_BYTE_SIZE - 1)) / INSTRUCTION_BYTES]);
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
    cpu.gc.tables.setStringKey(mode, cpu.stringPool.intern('__mode'), valueString(cpu.stringPool.intern('v'))); cpu.gc.tables.setMetatableAddress(table, mode);
    cpu.gc.tables.set(table, field, valueTable(cpu.createTable())); cpu.gc.tables.set(table, other, valueTable(cpu.createTable()));
    r.set(1, valueString(cpu.stringPool.intern('third')));
    while (cpu.gc.phase() !== GcPhase.Atomic) cpu.gc.step();
    const trackedBytes = cpu.luaHeap.usedBytes();
    cpu.luaHeap.setCollectionTarget(trackedBytes);
   } else {
    for (let i = 0; i < 1024; ++i) cpu.gc.tables.set(table, valueFloat(i + 0.5), valueInteger(i));
    r.setFloat(1, 1024.5);
    const retainedSlots = ((cpu.luaHeap.capacity() - cpu.luaHeap.usedBytes() - 20 * HEAP_PAGE_SIZE) / 5) | 0;
    r.setTable(4, cpu.createTable(retainedSlots));
    cpu.collectTrackedHeapBytes();
    cpu.luaHeap.setCollectionTarget(cpu.luaHeap.capacity());
    // Claim all remaining page runs so the live table has no contiguous
    // replacement backing even after the emergency collection.
    while (cpu.heapAllocator.allocate(HEAP_PAGE_SIZE, true) !== 0) { /* fixture-owned RAM */ }
   }
   const key = r.get(1);
   cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
   assert.equal(cpu.runUntilDepth(0, BASE_CYCLES[OpCode.SETT]), RunResult.Yielded);
   const recoveryCost = scenario === 'failed-growth' ? GC_WORK_WORD_CYCLES *
    cpu.memory.readRamRecordWord(cpu.heapAllocator.managementOffset() + HEAP_GC_CONTROL_OFFSET + GC_LAST_EPOCH_WORK) : 0;
   assert.equal(cpu.instructionBudgetRemaining + recoveryCost, 0, 'the semantic miss is charged once; only recovery work adds to it');
   assert.equal(frame.pc, scenario === 'failed-growth' ? entry : entry + INSTRUCTION_BYTES);
   if (scenario === 'failed-growth') {
    assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_OUT_OF_MEMORY);
    assert.ok(isNil(cpu.gc.tables.get(table, key)), 'failed admission performs no insertion');
    assert.equal(cpu.gc.tables.get(table, valueFloat(0.5)), valueInteger(0), 'existing mappings survive failed admission');
   } else {
    assert.equal(cpu.gc.tables.get(table, key), valueInteger(73));
    if (scenario === 'weak-collection') {
     assert.equal(cpu.gc.finalMarkPending(), true, 'the store does not enter the pending final collection');
     assert.notEqual(cpu.gc.tables.get(table, field), valueNil());
     assert.notEqual(cpu.gc.tables.get(table, other), valueNil());
     cpu.gc.finishFinalMark();
     assert.equal(cpu.instructionBudgetRemaining, 0, 'final work uses no guest grant');
     assert.ok(isNil(cpu.gc.tables.get(table, field)));
     assert.ok(isNil(cpu.gc.tables.get(table, other)));
     assert.equal(cpu.gc.tables.get(table, key), valueInteger(73));
    }
   }
  });
 }


 test(`host table rebuilds touch only transient CPU grant scratch, not scheduler or checkpoint time (${backend})`, () => {
  const text = new Uint8Array(INSTRUCTION_BYTES);
  writeInstruction(text, 0, OpCode.SETT, 0, 1, 2);
  const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 1, maxStack: 3 }] });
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
  assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
  assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.SETT], 'the next execution owns a fresh grant');
  assert.equal(cpu.gc.tables.get(cpu.rootThread.currentFrame!.registers.getPayload(0), key), valueInteger(91));
 });

}
