import { FRAME_DETACHED_SLOTS } from '../../machine/ts/machine/cpu/call_state';
import { publishedValue, compiledEntryAt } from '../helpers/cpu_execution';
import { ValueSlots } from '../../machine/ts/machine/cpu/value_slots';
import { ThreadField } from '../../machine/ts/machine/cpu/thread_record';
import { BUS_FAULT_UNMAPPED, IO_SYS_BUS_FAULT_CODE } from '../../machine/ts/spec/bmsx/io';
import { RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { MAPPED_BUS_INSTRUCTION_FETCH } from '../../machine/ts/machine/memory/bus_signals';
import { integerConstant } from '../../toolchain/ts/lua/number';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ValueTag, asClosure, isNil, valuesEqual, valueBool, valueFloat, valueInteger, valueNil, type Value } from '../../machine/ts/machine/cpu/value';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { SYSTEM_EXECUTION_DOMAIN_ID, SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ, writeASD } from '../helpers/blua32';
import { compileCoroutineTest } from '../helpers/coroutine';
import { runGuestToHalt } from '../helpers/cpu_test_harness';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
test('copies between distinct windows of the same RAM in physical overlap order', () => {
	const { cpu } = createTestSystemCpu(compileCoroutineTest('return true', 0));
	cpu.rootThread.reserveFrame(8);
	const source = cpu.rootThread.stackRegisters, target = new ValueSlots(0);
	target.rebind(source, 1, 7);
	const values = [valueInteger(9), valueBool(true), valueFloat(-1.5), valueNil(), valueInteger(-13), valueBool(false)];
	for (let i = 0; i < values.length; ++i) source.set(i, values[i]);
	source.copyRangeTo(target, 0, 0, values.length);
	for (let i = 0; i < values.length; ++i) assert.ok(valuesEqual(target.get(i), values[i]));
	assert.equal(target.getFloat(2), -1.5);
	assert.equal(source.getInteger(1), 9);
});

test('overlapping return values move before nil padding', () => {
	const { cpu } = createTestSystemCpu(compileCoroutineTest('return true', 0));
	cpu.rootThread.reserveFrame(6);
	const storage = cpu.rootThread.stackRegisters, window = new ValueSlots(0);
	for (let i = 0; i < 6; ++i) storage.setInteger(i, i + 1);
	window.rebind(storage, 1, 4);
	storage.copyRangeTo(window, 0, 0, 2, 2);
	assert.deepEqual([0, 1, 2, 5].map(i => storage.get(i)), [1, 1, 2, 6].map(valueInteger));
	assert.equal(storage.getTag(3), ValueTag.Nil);
	assert.equal(storage.getTag(4), ValueTag.Nil);
});

for (const backend of [CpuExecutionBackend.Interpreter]) {
	test(`fixed CALL reuses supplied slots and preserves only its lower caller prefix (${backend})`, () => {
		const text = new Uint8Array(7 * INSTRUCTION_BYTES);
		writeAD(text, 0, Bc.KSMI, 0, 1);
		writeAD(text, 1, Bc.CLOSURE, 4, 0);
		writeAD(text, 2, Bc.LOADK, 5, 0);
		writeABC(text, 3, Bc.CALL, 4, 2, 3);
		writeAD(text, 4, Bc.RET, 4, 3);
		writeAD(text, 5, Bc.MOV, 2, 0);
		writeAD(text, 6, Bc.RET, 0, 3);
		const image = linkRawTestSystemBlua32({ text, functions: [
			// With its control slots and frame slot the root window fills the allocation exactly.
			{ firstWord: 0, wordCount: 5, maxStack: 127 - FRAME_DETACHED_SLOTS },
			{ firstWord: 5, wordCount: 2, numParams: 2, maxStack: 8 },
		], constants: [integerConstant(37)], closureRelocations: [{ wordIndex: 1, functionIndex: 1 }] });
		const { cpu } = createTestSystemCpu(image, backend);
		const calleePc = image.image.functions[1].codeAddress;
		cpu.setExecutionHook((_domain, pc) => pc === calleePc, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		assert.equal(cpu.runUntilDepth(0, 100), RunResult.ExecutionStopped);
		const parent = cpu.rootThread.firstFrame!, child = cpu.rootThread.currentFrame!;
		assert.equal(child.stackBase, parent.stackBase + 5);
		assert.equal(cpu.rootThread.stackTop, child.stackBase + child.registers.capacity());
		assert.equal(cpu.rootThread.stackRegisters.capacity(), 128, 'callee shares the existing allocation, not an appended maxStack window');
		assert.equal(child.registers.get(0), valueInteger(37));
		assert.equal(child.registers.getTag(1), ValueTag.Nil, 'only the missing parameter is nil-filled');
		child.registers.setInteger(0, 41);
		assert.equal(parent.registers.get(5), valueInteger(41), 'the argument and parameter are the same physical slot');
		assert.equal(parent.registers.get(0), valueInteger(1));
		const snapshot = cpu.captureRuntimeState();
		assert.equal(cpu.memory.readRamRecordWord(cpu.rootThread.address + ThreadField.StackTop), child.stackBase + child.registers.capacity(), 'the thread header owns the shared stack extent');
		cpu.restoreRuntimeState(snapshot);
		assert.deepEqual(cpu.captureRuntimeState(), snapshot);
		cpu.setExecutionHook(null, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		cpu.runUntilDepth(0, 100);
		const result: Value[] = [];
		cpu.readCompletionValues(result);
		assert.equal(result.length, 2);
		assert.equal(result[0], valueInteger(41));
		assert.ok(isNil(result[1]));
	});
}

for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) for (const opt of [0, 3] as const) {
	test(`passing a captured local creates a distinct captured parameter (O${opt}, ${backend})`, () => {
		const image = compileCoroutineTest(`
local function run(x)
  local function outer() return x end
  local function make(y)
    local function inner() return y end
    y = 42
    return inner
  end
  local read = make(x)
  local before = outer()
  x = 51
  return before, outer(), read()
end
return run(37)`, opt);
		const { cpu } = createTestSystemCpu(image, backend);
		cpu.installBootPrimitives();
		runGuestToHalt(cpu, 100000);
		const values: Value[] = []; cpu.readCompletionValues(values);
		assert.deepEqual(values, [valueInteger(37), valueInteger(51), valueInteger(42)]);
	});
}

for (const backend of [CpuExecutionBackend.Interpreter]) for (const optLevel of [3] as const) {
	test(`shared stack closes live captures and preserves varargs through nested GC and replay (${backend}, O${optLevel})`, () => {
		const image = compileCoroutineTest(`
local function outer(first, ...)
 local saved = { first }
 local function read() return saved[1] end
 local function nested(value)
  local overwritten = { value }
  halt_until_irq
  return overwritten[1], read()
 end
 first = 99
 local a, b = nested(23)
 return read, a, b, ...
end
local read, a, b, c, d = outer(17, false, -0.0)
halt_until_irq
return read(), a, b, c, d
`, optLevel);
		const { cpu } = createTestSystemCpu(image, backend);
		cpu.installBootPrimitives();
		let result = RunResult.Yielded;
		for (let step = 0; step < 1000 && result === RunResult.Yielded; ++step) {
			result = cpu.runUntilDepth(0, 13);
			if (cpu.isHaltedUntilIrq()) {
				cpu.collectTrackedHeapBytes();
				cpu.clearHaltUntilIrq();
				result = RunResult.Yielded;
			}
			const state = cpu.captureRuntimeState();
			cpu.restoreRuntimeState(state);
			assert.deepEqual(cpu.captureRuntimeState(), state);
		}
		assert.equal(result, RunResult.Halted);
		const values: Value[] = [];
		cpu.readCompletionValues(values);
		assert.deepEqual(values.map(publishedValue), [valueInteger(17), valueInteger(23), valueInteger(17), valueBool(false), valueFloat(-0)]);
	});

	test(`zero results are not one nil (${backend}, O${optLevel})`, () => {
		const image = compileCoroutineTest(`
local count<const> = select
local function empty() return end
local function implicit() end
local function nilvalue() return nil end
return count('#', empty()), count('#', implicit()), count('#', nilvalue())
`, optLevel);
		const { cpu } = createTestSystemCpu(image, backend);
		cpu.installBootPrimitives();
		runGuestToHalt(cpu, 10000);
		const values: Value[] = [];
		cpu.readCompletionValues(values);
		assert.deepEqual(values, [valueInteger(0), valueInteger(0), valueInteger(1)]);
	});
}

for (const backend of [CpuExecutionBackend.Interpreter]) for (const top of [0, 31]) {
	test(`open captures remain roots when open VARARG sets top to ${top} (${backend})`, () => {
		const text = new Uint8Array(8 * INSTRUCTION_BYTES);
		writeABC(text, 0, Bc.NEWT, 2, 0, 0);
		writeAD(text, 1, Bc.CLOSURE, 0, 0);
		writeAD(text, 2, Bc.SETGL, 0, 0);
		writeAD(text, 3, Bc.VARARG, top, 0);
		writeAJ(text, 4, Bc.JMP, 3, 0); // close the captured R2
		writeAD(text, 5, Bc.RET, 0, 1);
		writeAD(text, 6, Bc.GETUP, 0, 0);
		writeAD(text, 7, Bc.RET, 0, 2);
		const image = linkRawTestSystemBlua32({ text, functions: [
			{ firstWord: 0, wordCount: 6, maxStack: Math.max(4, top + 1), isVararg: true },
			{ firstWord: 6, wordCount: 2, maxStack: 1, staticClosure: false, upvalueDescs: [{ inStack: true, index: 2, immutable: false }] },
		], globalNames: ['read'], closureRelocations: [{ wordIndex: 1, functionIndex: 1 }] });
		const { cpu } = createTestSystemCpu(image, backend);
		cpu.setExecutionHook((_domain, pc) => pc === image.image.functions[0].codeAddress + 4 * INSTRUCTION_BYTES, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		assert.equal(cpu.runUntilDepth(0, 100), RunResult.ExecutionStopped);
		assert.equal(cpu.rootThread.currentFrame!.top, top);
		cpu.collectTrackedHeapBytes(); cpu.restoreRuntimeState(cpu.captureRuntimeState());
		const table = cpu.rootThread.currentFrame!.registers.get(2);
		assert.equal(cpu.rootThread.currentFrame!.registers.getTag(2), ValueTag.Table, 'capture owns its cell independently of the open result range');
		cpu.setExecutionHook(null, SYSTEM_EXECUTION_DOMAIN_MASK, 0); cpu.runUntilDepth(0, 100);
		cpu.beginCompletionCall(asClosure(cpu.getGlobalByKey(cpu.stringPool.intern('read'))));
		cpu.runUntilDepth(0, 100);
		const values: Value[] = []; cpu.readCompletionValues(values);
		assert.deepEqual(values, [table]);
	});
}

for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript])
test(`an active stack stays private to the physical record port (${backend})`, () => {
	const text = new Uint8Array(3 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.MOV, 1, 0);
	writeASD(text, 1, Bc.KSMI, 2, 37);
	writeAJ(text, 2, Bc.JMP, 0, -3);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 8 }] });
	const { cpu, memory } = createTestSystemCpu(image, backend);
	const fn = image.image.functions[0], thread = cpu.rootThread, regs = thread.currentFrame!.registers;
	const cycles = BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.JMP];
	regs.setInteger(0, 41); cpu.runUntilDepth(0, 512 * cycles);
	if (backend === CpuExecutionBackend.JavaScript)
		assert.ok(compiledEntryAt(thread.currentFrame!, fn.codeAddress),
			'the private-stack regression exercises a warmed JavaScript entry');
	// Register 0 lies above the first frame's slot.
	const offset = thread.stackOffset() + thread.currentFrame!.stackBase * 8, slot = RAM_BASE + offset;
	assert.ok(slot >= memory.ramBusEnd());
	for (const address of [slot, thread.address, RAM_BASE + thread.currentFrame!.controlOffset]) {
		memory.clearBusFault();
		assert.equal(memory.readMappedBusU32LE(address, MAPPED_BUS_INSTRUCTION_FETCH), 0);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_CODE), BUS_FAULT_UNMAPPED,
			'the instruction bus cannot observe the active thread or its frame and Value storage');
	}
	memory.clearBusFault(); assert.equal(memory.readMappedU32LE(slot), 0);
	assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_CODE), BUS_FAULT_UNMAPPED);
	memory.clearBusFault(); memory.writeMappedU32LE(slot, 73);
	assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_CODE), BUS_FAULT_UNMAPPED);
	assert.equal(regs.getInteger(0), 41, 'ordinary bus stores cannot alter a private register');
	memory.writeRamRecordWord(slot, 73);
	assert.equal(regs.getInteger(0), 73, 'the already bound Value plane is physical RAM');
	cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, fn.address, fn.codeAddress);
	cpu.runUntilDepth(0, cycles);
	assert.equal(regs.getInteger(1), 73, 'warmed execution reads the private physical register');
	const checkpoint = cpu.captureRuntimeState(), ram = memory.captureSaveState();
	regs.setInteger(1, 7); memory.restoreSaveState(ram); cpu.restoreRuntimeState(checkpoint);
	assert.equal(cpu.readFrameRegister(0, 1), valueInteger(73), 'restore rebinds the active private Value plane');
});
