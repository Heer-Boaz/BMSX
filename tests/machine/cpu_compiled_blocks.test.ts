import { assertPublishedCpuState, allocatedObjectRecords } from '../helpers/cpu_execution';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { observeRegisterPayloadReads, observeRegisterStores, runFixedOffer, runFixtureSchedule } from '../helpers/cpu_execution';
import { FrameField } from '../../machine/ts/machine/cpu/call_state';
import { RunResult, type CPU } from '../../machine/ts/machine/cpu/cpu';
import { COMPILED_BLOCK_MAX_INSTRUCTIONS, COMPILED_BLOCK_THRESHOLD, CpuExecutionBackend, CompiledBlockExit } from '../../machine/ts/machine/cpu/compiled_block';
import { integerConstant, numberConstantFromHost } from '../../toolchain/ts/lua/number';
import { COP0_EPC, LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../machine/ts/spec/blua32/cop0';
import { ValueTag, valueBool, valueFloat, valueFloatBits, valueNil, valueInteger } from '../../machine/ts/machine/cpu/value';
import { SYSTEM_EXECUTION_DOMAIN_ID, SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { MemoryAccessKind } from '../../machine/ts/spec/blua32/memory_access_kind';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { DYNAMIC_RAM_BASE, SYSTEM_ROM_BASE, RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { RAM_CODE_FIXTURE_BYTES, createTestSystemCpu, linkRawTestSystemBlua32, linkTestSystemBlua32 } from '../helpers/blua32';
import { compileLuaSource } from '../helpers/cpu_test_harness';
import { compileCoroutineTest } from '../helpers/coroutine';
import { luaFloorDivide, luaModulo } from '../../machine/ts/spec/blua32/numeric';
import { luaPow } from '../../machine/ts/spec/blua32/pow';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { captureRuntimeCheckpointState } from '../../machine/ts/machine/runtime/save_state';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import type { Blua32ExecutionImage } from '../../machine/ts/machine/cpu/execution_image';

function compiledEntries(cpu: CPU): number {
	let count = 0;
	for (let frame = cpu.rootThread.currentFrame; frame !== null; frame = frame.previous) {
		for (const page of frame.executionImage.decodedPages.values()) {
			if (page.compiledBlocks === null) continue;
			for (const block of page.compiledBlocks.entries) if (block !== null) ++count;
		}
	}
	return count;
}

function loopImage() {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.K1, 0, 0, 0);
	writeInstruction(text, 1, OpCode.ADD, 1, 1, 0);
	writeInstruction(text, 2, OpCode.SHL, 2, 1, 0);
	writeInstruction(text, 3, OpCode.BXOR, 3, 2, 0);
	writeInstruction(text, 4, OpCode.WIDE, 1, 0, 0);
	writeInstruction(text, 5, OpCode.MOV, 0, 3, 0);
	writeInstruction(text, 6, OpCode.JMP, 0, 63, 57, 255); // -7 words
	return linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 7, maxStack: 257 }] }, RAM_CODE_FIXTURE_BYTES);
}

test('an unconfigured Runtime interprets while the selected JavaScript backend generates code at the same guest cost', () => {
	const image = linkTestSystemBlua32(compileLuaSource(`
bss observed: word
local n = 0
for i = 1, 256 do n = n + i; *observed = n end
return n`, 'cpu-default.lua'));
	const address = image.image.header.bssAddress;
	const rom = new Uint8Array((image.romBytes.length + MAPPED_PAGE_BYTE_SIZE - 1) & -MAPPED_PAGE_BYTE_SIZE);
	rom.set(image.romBytes);
	const options = { systemRomBytes: rom, cartridgeSlots: [null, null] as [null, null], machineModel: PSX_MACHINE_SPEC };
	const input = { sampleInputControllerSnapshot: () => {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect: () => {} };
	const fast = new Runtime({ ...options, cpuExecutionBackend: CpuExecutionBackend.JavaScript }, input), scalar = new Runtime(options, input);
	const images: Blua32ExecutionImage[] = [], charges: number[] = [];
	for (const runtime of [fast, scalar]) {
		runtime.boot(); const cpu = runtime.machine.cpu;
		images.push(cpu.rootThread.frameAtDepth(0).executionImage);
		let result = RunResult.Yielded, cycles = 0;
		while (result === RunResult.Yielded) { result = cpu.runUntilDepth(0, 31); cycles += 31 - cpu.instructionBudgetRemaining; }
		charges.push(cycles);
		assert.equal(result, RunResult.Halted); assert.deepEqual(runtime.readCompletionValues(), [valueInteger(32896)]);
		assert.equal(runtime.machine.memory.readMappedWord(address), 32896);
	}
	const { cpuState: fastCpu, ...fastMachine } = captureRuntimeCheckpointState(fast);
	const { cpuState: scalarCpu, ...scalarMachine } = captureRuntimeCheckpointState(scalar);
	assertPublishedCpuState(fastCpu, scalarCpu, 'published CPU controls');
	assert.deepEqual(fastMachine, scalarMachine, 'device, scheduler and pending runtime-call state');
	const publicEnd = fast.machine.memory.ramBusEnd();
	assert.equal(publicEnd, scalar.machine.memory.ramBusEnd());
	assert.deepEqual(fast.machine.memory.ramData().subarray(0, publicEnd - RAM_BASE), scalar.machine.memory.ramData().subarray(0, publicEnd - RAM_BASE));
	assert.equal(charges[0], charges[1], 'the complete program retains its guest-cycle cost');
	let generated = 0;
	for (const page of images[0].decodedPages.values()) if (page.compiledBlocks !== null) {
		for (const block of page.compiledBlocks.entries) if (block !== null) ++generated;
	}
	assert.ok(generated > 0, 'the JavaScript Runtime must actually execute the codegen route');
	for (const page of images[1].decodedPages.values()) assert.equal(page.compiledBlocks, null, 'the default Runtime interprets');
});

test('generated JavaScript preserves complete WIDE-loop work across independent funding schedules', () => {
	const image = loopImage(), entry = image.image.functions[0].codeAddress;
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu,
		createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu];
	const loopCharge = [OpCode.K1, OpCode.ADD, OpCode.SHL, OpCode.BXOR, OpCode.MOV, OpCode.JMP]
		.reduce((sum, op) => sum + BASE_CYCLES[op], 0);
	const iterations = 64, total = iterations * loopCharge;
	for (const cpu of machines) {
		cpu.rootThread.frameAtDepth(0).registers.setInteger(1, 0);
		cpu.runUntilDepth(0, (COMPILED_BLOCK_THRESHOLD + 1) * loopCharge);
	}
	assert.ok(compiledEntries(machines[0]) > 0);
	for (const first of [0, 1, 2, 3, 5, 6, 7, 63, 257]) for (const cpu of machines) {
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
		cpu.rootThread.frameAtDepth(0).registers.setInteger(1, 0);
		assert.deepEqual(runFixtureSchedule(cpu, [first, total - first]), { result: RunResult.Yielded, consumed: total });
		assert.equal(cpu.instructionBudgetRemaining, 0);
		assert.equal(cpu.readFramePc(0), entry);
		assert.equal(cpu.readFrameRegister(0, 1), valueInteger(iterations));
		assert.equal(cpu.readFrameRegister(0, 256), valueInteger((iterations << 1) ^ 1));
	}
});

test('long generated runs yield at bounded groups, resume edited Values and keep warm registers resident', () => {
	const group = COMPILED_BLOCK_MAX_INSTRUCTIONS, additions = 2 * group + 2;
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	for (let word = 0; word < additions; ++word) writeInstruction(text, word, OpCode.ADD, 0, 0, 1);
	const offset = -additions - 1;
	writeInstruction(text, additions, OpCode.JMP, 0, (offset >>> 6) & 63, offset & 63, (offset >>> 12) & 255);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: additions + 1, maxStack: 3 }] }, RAM_CODE_FIXTURE_BYTES);
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript)];
	const js = machines[0].cpu, pc = DYNAMIC_RAM_BASE;
	for (const { cpu, memory } of machines) {
		memory.writeBytes(pc, text);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
		cpu.rootThread.frameAtDepth(0).registers.setInteger(0, 0);
		cpu.rootThread.frameAtDepth(0).registers.setInteger(1, 1);
	}
	js.runUntilDepth(0, 10000);
	const frame = js.rootThread.frameAtDepth(0), page = frame.decodedPage!;
	const first = (pc & (MAPPED_PAGE_BYTE_SIZE - 1)) / INSTRUCTION_BYTES;
	const block = page.compiledBlocks!.entries[first]!;
	assert.ok(block);
	for (const word of [group, 2 * group]) assert.equal(page.compiledBlocks!.entries[first + word]!.region, block.region);
	for (const cpu of [js]) {
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
		cpu.rootThread.frameAtDepth(0).registers.setInteger(0, 0);
	}
	js.runUntilDepth(0, 1);
	assert.equal(frame.registers.getInteger(0), group);
	assert.equal(frame.pc, pc + group * INSTRUCTION_BYTES);
	assert.equal(js.lastPc, frame.pc - INSTRUCTION_BYTES);
	assert.equal(js.instructionBudgetRemaining, 1 - group * BASE_CYCLES[OpCode.ADD]);
	js.runUntilDepth(0, 0);
	assert.equal(frame.registers.getInteger(0), group, 'zero credit executes no next group');
	assert.equal(frame.pc, pc + group * INSTRUCTION_BYTES);
	for (const cpu of [js]) {
		const current = cpu.rootThread.frameAtDepth(0);
		current.registers.setFloat(0, 0.25); current.registers.setInteger(1, 2); current.top = 1;
	}
	js.runUntilDepth(0, 1);
	assert.equal(frame.registers.get(0), valueFloat(0.25 + 2 * group), 'a cold resume reads the edited tag and payload');
	assert.equal(frame.pc, pc + 2 * group * INSTRUCTION_BYTES);
	assert.equal(frame.top, 1, 'reading a backed source above top does not activate that slot');
	js.runUntilDepth(0, 1);
	assert.equal(frame.pc, pc);
	assert.equal(frame.registers.get(0), valueFloat(0.25 + 2 * group + 4));
	assert.equal(js.instructionBudgetRemaining, 1 - 2 * BASE_CYCLES[OpCode.ADD] - BASE_CYCLES[OpCode.JMP]);
	frame.registers.setInteger(0, 0); frame.registers.setInteger(1, 1);
	let stores = 0;
	observeRegisterStores(frame.registers, register => { if (register === 0) ++stores; });
	const run = { remainingCycles: 2 * group * BASE_CYCLES[OpCode.ADD], registerTop: 2, memoryAddress: 0 };
	const exit = block.region.exits[block.region.execute(frame.registers, frame.executionImage.constWords, page, frame, block.entry, run)];
	assert.equal(exit.nextPc, pc + 2 * group * INSTRUCTION_BYTES);
	assert.equal(frame.registers.getInteger(0), 2 * group);
	assert.equal(stores, 1, 'positive credit carries the accumulator across the first group without publishing it');
	assert.equal(run.remainingCycles, 0);
	const replacement = new Uint8Array(INSTRUCTION_BYTES);
	writeInstruction(replacement, 0, OpCode.K1, 0, 0, 0);
	machines[0].memory.writeBytes(pc + group * INSTRUCTION_BYTES, replacement);
	assert.equal(page.compiledBlocks!.entries[first], null, 'a resumed-source edit retires the owner as well as its continuation');
});

test('fragmented funding pays for one complete allocation iteration', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.K1, 0, 0, 0);
	writeInstruction(text, 1, OpCode.MOV, 1, 0, 0);
	writeInstruction(text, 2, OpCode.MOV, 2, 0, 0);
	writeInstruction(text, 3, OpCode.NEWT, 3, 0, 0);
	writeInstruction(text, 4, OpCode.JMP, 0, 63, 59, 255);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 5, maxStack: 5 }] }, RAM_CODE_FIXTURE_BYTES);
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	const total = [OpCode.K1, OpCode.MOV, OpCode.MOV, OpCode.NEWT, OpCode.JMP].reduce((sum, op) => sum + BASE_CYCLES[op], 0);
	for (const { cpu, memory } of machines) {
		memory.writeBytes(DYNAMIC_RAM_BASE, text);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], DYNAMIC_RAM_BASE);
	}
	runFixedOffer(machines[0].cpu, machines[1].cpu, (COMPILED_BLOCK_THRESHOLD + 1) * total);
	assert.ok(compiledEntries(machines[0].cpu) > 0);
	for (const grant of [0, 1, total - 1, total]) for (const { cpu } of machines) {
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], DYNAMIC_RAM_BASE);
		cpu.rootThread.frameAtDepth(0).registers.clear(4, 0);
		const before = allocatedObjectRecords(cpu).length;
		assert.deepEqual(runFixtureSchedule(cpu, [grant, total - grant]), { result: RunResult.Yielded, consumed: total }, `offer=${grant}, backend=${cpu === machines[0].cpu ? 'JS' : 'scalar'}, pc=${cpu.readFramePc(0)}, last=${cpu.lastPc}, remaining=${cpu.instructionBudgetRemaining}`);
		assert.equal(cpu.readFramePc(0), DYNAMIC_RAM_BASE);
		assert.equal(allocatedObjectRecords(cpu).length, before + 1, 'one complete iteration allocates exactly once');
		for (const slot of [0, 1, 2]) assert.equal(cpu.readFrameRegister(0, slot), valueInteger(1));
		assert.equal(cpu.rootThread.frameAtDepth(0).registers.getTag(3), ValueTag.Table);
	}
});

test('fragmented funding preserves one complete public RAM store iteration', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE), target = DYNAMIC_RAM_BASE + 0x1000;
	writeInstruction(text, 0, OpCode.K1, 0, 0, 0);
	writeInstruction(text, 1, OpCode.MOV, 1, 0, 0);
	writeInstruction(text, 2, OpCode.MOV, 2, 0, 0);
	writeInstruction(text, 3, OpCode.STORE_MEM, 5, 4, MemoryAccessKind.U32LE);
	writeInstruction(text, 4, OpCode.JMP, 0, 63, 59, 255);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 5, maxStack: 6 }] }, RAM_CODE_FIXTURE_BYTES);
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	const total = [OpCode.K1, OpCode.MOV, OpCode.MOV, OpCode.STORE_MEM, OpCode.JMP].reduce((sum, op) => sum + BASE_CYCLES[op], 0);
	for (const { cpu, memory } of machines) {
		memory.writeBytes(DYNAMIC_RAM_BASE, text);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], DYNAMIC_RAM_BASE);
		const registers = cpu.rootThread.frameAtDepth(0).registers;
		registers.setInteger(4, target); registers.setInteger(5, 0x12345678);
	}
	runFixedOffer(machines[0].cpu, machines[1].cpu, (COMPILED_BLOCK_THRESHOLD + 1) * total);
	assert.ok(compiledEntries(machines[0].cpu) > 0);
	for (const grant of [0, 1, total - 1, total]) for (const { cpu, memory } of machines) {
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], DYNAMIC_RAM_BASE);
		memory.writeU32(target, 0);
		assert.deepEqual(runFixtureSchedule(cpu, [grant, total - grant]), { result: RunResult.Yielded, consumed: total }, `offer=${grant}, backend=${cpu === machines[0].cpu ? 'JS' : 'scalar'}, pc=${cpu.readFramePc(0)}, last=${cpu.lastPc}, remaining=${cpu.instructionBudgetRemaining}`);
		assert.equal(cpu.readFramePc(0), DYNAMIC_RAM_BASE);
		assert.equal(memory.readU32(target), 0x12345678);
	}
});

test('one admitted compiled NEWT completes even when it exhausts its grant', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.NEWT, 0, 0, 0);
	writeInstruction(text, 1, OpCode.MOV, 1, 0, 0);
	writeInstruction(text, 2, OpCode.JMP, 0, 63, 61, 255);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 3 }] }, RAM_CODE_FIXTURE_BYTES);
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	for (const { cpu, memory } of machines) {
		memory.writeBytes(DYNAMIC_RAM_BASE, text);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], DYNAMIC_RAM_BASE);
		cpu.runUntilDepth(0, 1000);
	}
	assert.ok(compiledEntries(machines[0].cpu) > 0);
	for (const { cpu } of machines) {
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], DYNAMIC_RAM_BASE);
		const before = allocatedObjectRecords(cpu).length;
		assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
		assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.NEWT]);
		assert.equal(allocatedObjectRecords(cpu).length, before + 1);
		assert.equal(cpu.readFramePc(0), DYNAMIC_RAM_BASE + INSTRUCTION_BYTES);
	}
	assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
});

test('open VARARG work is charged before admitting a later compiled allocation', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.K1, 3, 0, 0);
	writeInstruction(text, 1, OpCode.VARARG, 4, 0, 0);
	writeInstruction(text, 2, OpCode.NEWT, 7, 0, 0);
	writeInstruction(text, 3, OpCode.JMP, 0, 63, 60, 255);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 4, maxStack: 8, isVararg: true }] }, RAM_CODE_FIXTURE_BYTES);
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	const total = [OpCode.K1, OpCode.VARARG, OpCode.NEWT, OpCode.JMP].reduce((sum, op) => sum + BASE_CYCLES[op], 3);
	for (const { cpu, memory } of machines) {
		memory.writeBytes(DYNAMIC_RAM_BASE, text);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], DYNAMIC_RAM_BASE);
		const frame = cpu.rootThread.frameAtDepth(0);
		memory.writeRamRecordWord(frame.controlOffset + FrameField.VarargBase, 0);
		memory.writeRamRecordWord(frame.controlOffset + FrameField.VarargCount, 3);
		frame.registers.setInteger(0, 11); frame.registers.setInteger(1, 22); frame.registers.setInteger(2, 33);
		cpu.runUntilDepth(0, (COMPILED_BLOCK_THRESHOLD + 1) * total);
	}
	assert.ok(compiledEntries(machines[0].cpu) > 0);
	const entry = machines[0].cpu.rootThread.frameAtDepth(0).decodedPage!.compiledBlocks!.entries[0]!;
	assert.ok(entry, 'the vararg group has generated code');
	for (const grant of [0, 1, total - 1, total]) for (const { cpu } of machines) {
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], DYNAMIC_RAM_BASE);
		const before = allocatedObjectRecords(cpu).length;
		assert.deepEqual(runFixtureSchedule(cpu, [grant, total - grant]), { result: RunResult.Yielded, consumed: total }, `offer=${grant}, backend=${cpu === machines[0].cpu ? 'JS' : 'scalar'}, pc=${cpu.readFramePc(0)}, last=${cpu.lastPc}, remaining=${cpu.instructionBudgetRemaining}`);
		assert.equal(cpu.readFramePc(0), DYNAMIC_RAM_BASE);
		assert.deepEqual([4, 5, 6].map(slot => cpu.readFrameRegister(0, slot)), [11, 22, 33].map(valueInteger));
		assert.equal(allocatedObjectRecords(cpu).length, before + 1);
		assert.equal(cpu.rootThread.frameAtDepth(0).top, 8);
	}
});

for (const op of [OpCode.SHR, OpCode.MOD, OpCode.FLOORDIV, OpCode.POW]) test(`multiple numeric definitions stay local across opcode ${op} and copies until the actual exit`, () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.K1, 0, 0, 0);
	writeInstruction(text, 1, OpCode.KSMI, 1, 0, 5);
	writeInstruction(text, 2, OpCode.ADD, 2, 0, 1);
	writeInstruction(text, 3, OpCode.ADD, 0, 0, 1);
	writeInstruction(text, 4, OpCode.ADD, 1, 2, 1);
	writeInstruction(text, 5, OpCode.MUL, 2, 0, 1);
	writeInstruction(text, 6, OpCode.ADD, 0, 0, 2);
	writeInstruction(text, 7, OpCode.MOV, 3, 2, 0);
	writeInstruction(text, 8, op, 2, 2, 0);
	writeInstruction(text, 9, OpCode.MOV, 4, 0, 0);
	writeInstruction(text, 10, OpCode.ADD, 0, 0, 1);
	writeInstruction(text, 11, OpCode.JMP, 0, 63, 52, 255);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 12, maxStack: 5 }] }, RAM_CODE_FIXTURE_BYTES);
	const { cpu } = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
	cpu.runUntilDepth(0, 1200);
	const frame = cpu.rootThread.frameAtDepth(0), page = frame.decodedPage!;
	const block = page.compiledBlocks!.entries[(image.image.functions[0].codeAddress & (MAPPED_PAGE_BYTE_SIZE - 1)) >>> 2]!;
	assert.equal(block.sourceWords, 12);
	const r = frame.registers;
	let reads = 0, writes = 0;
	observeRegisterPayloadReads(r, () => { ++reads; });
	observeRegisterStores(r, () => { ++writes; });
	assert.equal(block.region.exits[block.region.execute(r, frame.executionImage.constWords, page, frame, block.entry, { remainingCycles: 1, registerTop: frame.top, memoryAddress: 0 })].nextPc, image.image.functions[0].codeAddress);
	assert.equal(reads, 0, 'the generated block consumes local numeric definitions, not their stale slot values');
	assert.equal(writes, 5, 'each final numeric slot is published once instead of after every instruction');
	const result = op === OpCode.SHR ? 0 : op === OpCode.MOD ? luaModulo(66, 72)
		: op === OpCode.FLOORDIV ? luaFloorDivide(66, 72) : luaPow(66, 72);
	assert.deepEqual(Array.from({ length: 5 }, (_, index) => r.get(index)), [valueInteger(83), valueInteger(11),
		op === OpCode.POW ? valueFloat(result) : valueInteger(result), valueInteger(66), valueInteger(72)],
		'a copied value retains its definition after its source register is reassigned');
});

test('generated moves retain reference values, string ids, boolean kinds and constant payloads', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.MOV, 4, 0, 0);
	writeInstruction(text, 1, OpCode.LOADK, 5, 0, 0);
	writeInstruction(text, 2, OpCode.KNIL, 6, 0, 0);
	writeInstruction(text, 3, OpCode.KFALSE, 7, 0, 0);
	writeInstruction(text, 4, OpCode.KTRUE, 8, 0, 0);
	writeInstruction(text, 5, OpCode.K0, 9, 0, 0);
	writeInstruction(text, 6, OpCode.KSMI, 10, 63, 63, 255);
	writeInstruction(text, 7, OpCode.KSMI, 11, 63, 62, 255);
	writeInstruction(text, 8, OpCode.JMP, 0, 63, 55, 255);
	for (const constant of [null, false, true, 'literal', integerConstant(0), ...[-0, NaN, Infinity].map(numberConstantFromHost)]) {
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 9, maxStack: 12 }], constants: [constant] }, RAM_CODE_FIXTURE_BYTES);
		const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu;
		const ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
		for (const cpu of [js, ref]) cpu.rootThread.frameAtDepth(0).registers.setTable(0, cpu.createTable(0, 0));
		runFixedOffer(js, ref, 900);
		assert.ok(compiledEntries(js) > 0);
		assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
		const registers = js.rootThread.frameAtDepth(0).registers;
		assert.equal(registers.getPayload(4), registers.getPayload(0));
		assert.equal(registers.getTag(7), ValueTag.False);
		assert.equal(registers.getTag(8), ValueTag.True);
		assert.equal(registers.getInteger(11), -2);
	}
});

for (const op of [OpCode.ADD, OpCode.SUB, OpCode.MUL, OpCode.DIV, OpCode.MOD, OpCode.FLOORDIV, OpCode.POW,
	OpCode.BAND, OpCode.BOR, OpCode.BXOR, OpCode.SHL, OpCode.SHR, OpCode.UNM, OpCode.BNOT]) {
	test(`generated opcode ${op} agrees with scalar dispatch for numeric edges, non-Numbers and destination aliases`, () => {
		const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
		const values = [...[0, 1, -1, 31, 32, 16777217, 2147483647, -2147483648].map(valueInteger),
			...[-0, 0, 0.25, -0.75, 0.05, 1 / 12, 2147483648, 4294967296, -4294967296, Infinity, -Infinity].map(valueFloat),
			valueFloatBits(1), valueFloatBits(0x7f7fffff), valueFloatBits(0xffa12345), valueNil(), valueBool(false), valueBool(true)];
		for (const destination of [0, 1, 2]) {
			writeInstruction(text, 0, op, destination, 0, 1);
			writeInstruction(text, 1, OpCode.MOV, 3, destination, 0);
			writeInstruction(text, 2, OpCode.JMP, 0, 63, 61, 255);
			const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 4 },
				writeSkipFaultInstructionHandler(text, 3)], exceptionFunctionIndex: 1 }, RAM_CODE_FIXTURE_BYTES);
			const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu;
			const ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
			const pc = image.image.functions[0].codeAddress;
			const faultObservations = [0, 0];
			let expectedFaultDestination = valueNil();
			const assertFaultPrefix = (cpu: CPU) => {
				assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
				assert.equal(cpu.readEpcWord(), pc);
				assert.equal(cpu.readFrameRegister(0, destination), expectedFaultDestination);
				assert.equal(cpu.readFrameRegister(0, 3), valueInteger(97), 'neither the failed write nor its following MOV commits');
			};
			// A bounded exception-handler group can already return within this
			// offer. Observe the actual fault boundary instead of inferring it
			// from the frame depth at the end of an arbitrary short grant.
			for (const [index, cpu] of [js, ref].entries()) cpu.setInstructionObserver({
				points: [new Set([image.image.functions[1].codeAddress]), new Set(), new Set()],
				observe() { assertFaultPrefix(cpu); ++faultObservations[index]; },
			});
			// Warm the actual arithmetic entry with valid inputs even for in-place MOD/DIV.
			for (let pass = 0; pass <= COMPILED_BLOCK_THRESHOLD; ++pass) {
				for (const cpu of [js, ref]) {
					const r = cpu.rootThread.frameAtDepth(0).registers;
					r.setInteger(0, 3); r.setInteger(1, 2);
					cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
				}
				runFixedOffer(js, ref, BASE_CYCLES[op] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP]);
			}
			assert.ok(compiledEntries(js) > 0);
			const frame = js.rootThread.frameAtDepth(0);
			const entry = (image.image.functions[0].codeAddress & (MAPPED_PAGE_BYTE_SIZE - 1)) >>> 2;
			assert.equal(frame.decodedPage!.compiledBlocks!.entries[entry]!.sourceWords, 3,
				'the numeric opcode itself executes inside the generated body');
			for (const left of values) for (const right of values) {
				faultObservations.fill(0);
				expectedFaultDestination = destination === 0 ? left : destination === 1 ? right : valueInteger(91);
				for (const cpu of [js, ref]) {
					cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
					const r = cpu.rootThread.frameAtDepth(0).registers;
					r.set(0, left); r.set(1, right); r.setInteger(2, 91); r.setInteger(3, 97);
				}
				runFixedOffer(js, ref, BASE_CYCLES[op] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP]);
				assert.equal(js.getFrameDepth(), ref.getFrameDepth());
				if (js.getFrameDepth() === 2) {
					assertFaultPrefix(js);
					assertFaultPrefix(ref);
					runFixedOffer(js, ref, 32, 1);
				} else if (faultObservations[0] === 0) {
					assert.equal(js.readFrameRegister(0, destination), js.readFrameRegister(0, 3),
						`completed numeric suffix op=${op}, dst=${destination}, left=${left}, right=${right}, pc=${js.readFramePc(0)}, budget=${js.instructionBudgetRemaining}`);
					assert.equal(js.readFramePc(0), pc);
				}
				assert.equal(faultObservations[0], faultObservations[1], 'both routes publish the same actual faults');
				for (let register = 0; register < 4; ++register) {
					assert.equal(js.readFrameRegister(0, register), ref.readFrameRegister(0, register));
				}
			}
		}
	});
}

test('writes to cached RAM source retire generated functions before the next execution', () => {
	const image = loopImage();
	const { cpu, memory } = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
	const code = image.romBytes.subarray(image.image.functions[0].codeAddress - SYSTEM_ROM_BASE);
	// Relative JMP targets are decoded at the RAM address, not the ROM address.
	memory.writeBytes(DYNAMIC_RAM_BASE, code.subarray(0, MAPPED_PAGE_BYTE_SIZE));
	cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], DYNAMIC_RAM_BASE);
	cpu.rootThread.frameAtDepth(0).registers.setInteger(1, 0);
	cpu.runUntilDepth(0, 600);
	assert.ok(compiledEntries(cpu) > 0);
	const replacement = new Uint8Array(INSTRUCTION_BYTES);
	writeInstruction(replacement, 0, OpCode.KSMI, 0, 63, 63, 255);
	memory.writeBytes(DYNAMIC_RAM_BASE, replacement);
	assert.equal(compiledEntries(cpu), 0);
	cpu.runUntilDepth(0, 6);
	assert.equal(cpu.readFrameRegister(0, 0), valueInteger(-1));
});

// Each instruction in these two generated programs is one word. An invalid
// arithmetic operand raises a real guest trap; advance EPC so the *next*
// dependency and its cycle boundary are exercised too.
function writeSkipFaultInstructionHandler(text: Uint8Array, firstWord: number) {
	writeInstruction(text, firstWord, OpCode.MFC0, 0, COP0_EPC, 0);
	writeInstruction(text, firstWord + 1, OpCode.KSMI, 1, 0, INSTRUCTION_BYTES);
	writeInstruction(text, firstWord + 2, OpCode.ADD, 0, 0, 1);
	writeInstruction(text, firstWord + 3, OpCode.MTC0, 0, COP0_EPC, 0);
	writeInstruction(text, firstWord + 4, OpCode.RFE, 0, 0, 0);
	return { firstWord, wordCount: 5, maxStack: 2 };
}

test('generated RK constants preserve numeric kind checks and signed selectors', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.ADD, 0, 63, 62, 63); // K[0] + K[1]
	writeInstruction(text, 1, OpCode.SHL, 1, 63, 62, 63);
	writeInstruction(text, 2, OpCode.DIV, 2, 63, 62, 63);
	writeInstruction(text, 3, OpCode.MOD, 3, 63, 62, 63);
	writeInstruction(text, 4, OpCode.FLOORDIV, 4, 63, 62, 63);
	writeInstruction(text, 5, OpCode.POW, 5, 63, 62, 63);
	writeInstruction(text, 6, OpCode.RET, 0, 7, 0);
	const handler = writeSkipFaultInstructionHandler(text, 7);
	for (const left of [integerConstant(-7), null, false, true, '7', ...[-0, NaN, Infinity, -4294967296].map(numberConstantFromHost)]) {
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 7, maxStack: 6 }, handler], exceptionFunctionIndex: 1, constants: [left, integerConstant(-1)] }, RAM_CODE_FIXTURE_BYTES);
		const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu;
		const ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
		const owner = js.rootThread.frameAtDepth(0).executionImage;
		for (let visit = 0; visit < COMPILED_BLOCK_THRESHOLD + 8; ++visit) {
			const outputs = [js, ref].map(cpu => {
				if (visit !== 0) cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0]);
				for (let slot = 0; slot < 6; ++slot) cpu.rootThread.frameAtDepth(0).registers.setInteger(slot, 900 + slot);
				const run = runFixtureSchedule(cpu, [[1, 2, 7, 63][visit % 4], 4096]);
				assert.equal(run.result, RunResult.Halted);
				assert.equal(cpu.getFrameDepth(), 0);
				const values: ReturnType<typeof valueInteger>[] = []; cpu.readCompletionValues(values);
				assert.equal(values.length, 6);
				return { values, consumed: run.consumed, cause: cpu.readCauseWord(), epc: cpu.readEpcWord(), fault: cpu.readLuaFaultReasonWord() };
			});
			assert.deepEqual(outputs[0], outputs[1], `RK completion ${visit}`);
		}
		const entry = (image.image.functions[0].codeAddress & (MAPPED_PAGE_BYTE_SIZE - 1)) >>> 2;
		const entries = owner.compiledCodeLookup!.find(image.image.functions[0].codeAddress, 0)!.compiledBlocks!.entries;
		for (let word = 0; word < 7; ++word) {
			assert.ok(entries.slice(entry, entry + word + 1).some((block, start) => block && start + block.sourceWords > word),
				`RK instruction at offset ${word} is present in generated code`);
		}
	}
});

test('dependent generated instructions preserve return values, faults and total charges across funding schedules', () => {
	const operations = [OpCode.ADD, OpCode.SUB, OpCode.MUL, OpCode.DIV, OpCode.MOD, OpCode.FLOORDIV, OpCode.POW,
		OpCode.BAND, OpCode.BOR, OpCode.BXOR, OpCode.SHL, OpCode.SHR, OpCode.UNM, OpCode.BNOT,
		OpCode.MOV, OpCode.LOADK, OpCode.KNIL, OpCode.KFALSE, OpCode.KTRUE,
		OpCode.K0, OpCode.K1, OpCode.KSMI, OpCode.NOT];
	const floats = [-0, 0.25, -4294967296, Infinity, NaN];
	const initialValues = [...floats.map(valueFloat), valueNil(), valueBool(false), valueBool(true)];
	const constants = [...floats.map(numberConstantFromHost), null, false, true, 'literal'];
	let random = 0x915acd38;
	const next = () => {
		random ^= random << 13; random ^= random >>> 17; random ^= random << 5;
		return random >>> 0;
	};
	for (let program = 0; program < 32; ++program) {
		const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
		let previous = 0, loopCycles = BASE_CYCLES[OpCode.JMP];
		for (let word = 0; word < 32; ++word) {
			const op = operations[next() % operations.length];
			loopCycles += BASE_CYCLES[op];
			const a = word % 3 === 0 ? previous : next() & 7;
			let b = word % 3 === 0 ? previous : next() & 7;
			let c = word % 3 === 1 ? previous : next() & 7;
			let ext = 0;
			if (op >= OpCode.ADD && op <= OpCode.SHR) {
				if ((next() & 3) === 0) b = -1 - next() % constants.length;
				if ((next() & 3) === 0) c = -1 - next() % constants.length;
				ext = ((b >>> 6) & 7) << 3 | ((c >>> 6) & 7);
			} else if (op === OpCode.LOADK || op === OpCode.KSMI) {
				const bx = op === OpCode.LOADK ? next() % constants.length : (next() & 127) - 64;
				b = bx >>> 6; c = bx & 63; ext = bx >>> 12;
			}
			writeInstruction(text, word, op, a, b, c, ext);
			previous = a;
		}
		writeInstruction(text, 32, OpCode.RET, 0, 9, 0);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 33, maxStack: 8 }, writeSkipFaultInstructionHandler(text, 33)], exceptionFunctionIndex: 1, constants }, RAM_CODE_FIXTURE_BYTES);
		const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu;
		const ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
		const owner = js.rootThread.frameAtDepth(0).executionImage;
		for (let visit = 0; visit < COMPILED_BLOCK_THRESHOLD + 8; ++visit) {
			const outputs = [js, ref].map(cpu => {
				if (visit !== 0) cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0]);
				const registers = cpu.rootThread.frameAtDepth(0).registers;
				for (let reg = 0; reg < initialValues.length; ++reg) registers.set(reg, initialValues[reg]);
				registers.setTable(0, cpu.createTable());
				const inputTable = registers.get(0);
				registers.setFloat(7, -0);
				const run = runFixtureSchedule(cpu, [[1, 3, 7, 31][visit % 4], 16384]);
				assert.equal(run.result, RunResult.Halted);
				assert.equal(cpu.getFrameDepth(), 0);
				const values: ReturnType<typeof valueInteger>[] = []; cpu.readCompletionValues(values);
				assert.equal(values.length, 8);
				return { values: values.map(value => value === inputTable ? 'input-table' : value), consumed: run.consumed, cause: cpu.readCauseWord(), epc: cpu.readEpcWord(), fault: cpu.readLuaFaultReasonWord() };
			});
			assert.deepEqual(outputs[0], outputs[1], `program ${program}, completion ${visit}`);
		}
		assert.ok([...owner.decodedPages.values()].some(page => page.compiledBlocks?.entries.some(block => block !== null)),
			`dependent program ${program} used generated code`);
	}
});

test('generated field access retains metatables, deletion, rehash, reference values and GC roots', () => {
	const image = compileCoroutineTest(`
local parent = { value = 2 }
local keys = { "a", "b", "c", "d", "e", "f", "g" }
local t = setmetatable({}, { __index = parent })
local other = { value = false }
local n = 0
for i = 1, 120 do
 if i % 11 == 0 then t.value = nil end
 t.value = t.value + 1
 t[keys[i % 7 + 1]] = other
 t[i + 10000] = other
 other.value = t.value
 n = n + other.value
 if i % 23 == 0 then halt_until_irq end
end
return n, t.value, other.value
`, 0);
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu;
	const ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	for (const cpu of [js, ref]) cpu.installBootPrimitives();
	const executionImage = js.rootThread.frameAtDepth(0).executionImage;
	let expected = 0, field = 2;
	for (let i = 1; i <= 120; ++i) { if (i % 11 === 0) field = 2; ++field; expected += field; }
	for (const cpu of [js, ref]) {
		const offers = Array.from({ length: 10000 }, (_, i) => [1, 2, 3, 9, 33, 256][i % 6]);
		for (let stop = 0; stop <= 5; ++stop) {
			assert.equal(runFixtureSchedule(cpu, offers).result, RunResult.Halted);
			assert.equal(cpu.isHaltedUntilIrq(), stop < 5);
			if (stop < 5) { cpu.collectTrackedHeapBytes(); cpu.clearHaltUntilIrq(); }
		}
		assert.equal(cpu.readLuaFaultReasonWord(), 0);
		assert.equal(cpu.getFrameDepth(), 0);
		const values: ReturnType<typeof valueInteger>[] = []; cpu.readCompletionValues(values);
		assert.deepEqual(values, [expected, field, field].map(valueInteger));
	}
	const exits = new Set([...executionImage.decodedPages.values()].flatMap(page =>
		page.compiledBlocks?.entries.filter(block => block !== null).flatMap(block => block!.exits.map(exit => exit.exit)) ?? []));
	assert.ok(exits.has(CompiledBlockExit.ReadField) && exits.has(CompiledBlockExit.WriteField), 'field reads and writes used generated execution');
});

test('field cache hits stay in one generated block and misses publish only the executed prefix', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.K1, 3, 0, 0);
	writeInstruction(text, 1, OpCode.WIDE, 0, 0, 0);
	writeInstruction(text, 2, OpCode.GETFIELD, 4, 0, 0);
	writeInstruction(text, 3, OpCode.ADD, 4, 4, 1);
	writeInstruction(text, 4, OpCode.SETFIELD, 0, 0, 4);
	writeInstruction(text, 5, OpCode.JMP, 0, 63, 58, 255);
	writeInstruction(text, 6, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 6, maxStack: 8 }, { firstWord: 6, wordCount: 1 },
	], constants: ['field'], exceptionFunctionIndex: 1 }, RAM_CODE_FIXTURE_BYTES);
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu;
	const ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	const entry = image.image.functions[0].codeAddress;
	for (const cpu of [js, ref]) {
		const table = cpu.createTable(0, 1);
		cpu.gc.tables.storeStringKey(table, cpu.stringPool.intern('field'), ValueTag.Integer, 0);
		cpu.rootThread.frameAtDepth(0).registers.setTable(0, table);
		cpu.rootThread.frameAtDepth(0).registers.setInteger(1, 1);
		cpu.runUntilDepth(0, 1200);
	}
	const frame = js.rootThread.frameAtDepth(0);
	const page = frame.decodedPage!;
	const block = page.compiledBlocks!.entries[(entry & (MAPPED_PAGE_BYTE_SIZE - 1)) >>> 2]!;
	assert.equal(block.sourceWords, 6);
	assert.equal(block.region.exits.filter(exit => exit.exit === CompiledBlockExit.ReadField || exit.exit === CompiledBlockExit.WriteField).length, 2);
	for (const cpu of [js, ref]) {
		const f = cpu.rootThread.frameAtDepth(0);
		cpu.gc.tables.storeStringKey(f.registers.getPayload(0), cpu.stringPool.intern('field'), ValueTag.Integer, 0);
		f.registers.setInteger(4, 0);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
	}
	const directExit = block.region.exits[block.region.execute(frame.registers, frame.executionImage.constWords, page, frame, block.entry, { remainingCycles: 10, registerTop: frame.top, memoryAddress: 0 })];
	assert.equal(directExit.nextPc, image.image.functions[0].codeAddress,
		'both field hits and arithmetic reach the final branch without a host side exit');
	assert.equal(frame.registers.get(4), valueInteger(1));
	assert.equal(js.gc.tables.getStringKey(frame.registers.getPayload(0), js.stringPool.intern('field')), valueInteger(1));
	const loopCharge = BASE_CYCLES[OpCode.K1] + BASE_CYCLES[OpCode.GETFIELD]
		+ BASE_CYCLES[OpCode.ADD] + BASE_CYCLES[OpCode.SETFIELD] + BASE_CYCLES[OpCode.JMP];
	for (let grant = 1; grant <= 40; ++grant) for (const cpu of [js, ref]) {
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
		const current = cpu.rootThread.frameAtDepth(0), table = current.registers.getPayload(0), field = cpu.stringPool.intern('field');
		cpu.gc.tables.setStringKey(table, field, valueInteger(0));
		const total = 4 * loopCharge;
		assert.deepEqual(runFixtureSchedule(cpu, [grant, total - grant]), { result: RunResult.Yielded, consumed: total });
		assert.equal(cpu.instructionBudgetRemaining, 0);
		assert.equal(cpu.readFramePc(0), entry);
		assert.equal(cpu.gc.tables.getStringKey(table, field), valueInteger(4));
		assert.equal(cpu.readFrameRegister(0, 4), valueInteger(4));
	}
	for (const cpu of [js, ref]) {
		const frame = cpu.rootThread.frameAtDepth(0);
		frame.registers.setBoolean(0, false); frame.top = 0;
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], entry);
		assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
		assert.equal(frame.top, 4, 'the failed field load did not write its destination');
		assert.equal(cpu.readEpcWord(), entry + INSTRUCTION_BYTES);
	}
	assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
});

test('sparse observation and instrumented stops retire or bypass compiled blocks without lost instruction boundaries', () => {
	const image = loopImage();
	const cpu = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu;
	cpu.rootThread.frameAtDepth(0).registers.setInteger(1, 0);
	cpu.runUntilDepth(0, 600);
	assert.ok(compiledEntries(cpu) > 0);
	const observedPc = image.image.functions[0].codeAddress + 3 * INSTRUCTION_BYTES;
	const observed: number[] = [];
	cpu.setInstructionObserver({ points: [new Set([observedPc]), new Set(), new Set()], observe(_domain, pc) { observed.push(pc); } });
	assert.equal(compiledEntries(cpu), 0);
	for (let i = 0; i < 20; ++i) cpu.runUntilDepth(0, 6 * BASE_CYCLES[OpCode.K1]);
	assert.equal(observed.length, 20);
	cpu.setInstructionObserver(null);
	cpu.runUntilDepth(0, 600);
	assert.ok(compiledEntries(cpu) > 0);
	cpu.setExecutionHook((_domain, pc) => pc === observedPc, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	assert.equal(cpu.runUntilDepth(0, 100), RunResult.ExecutionStopped);
	assert.equal(cpu.readFramePc(0), observedPc);
	assert.equal(observed.length, 20);
});

test('restore retires warmed cross-page regions and their links before regenerating execution', () => {
	const text = new Uint8Array(INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 1, maxStack: 3 }] }, RAM_CODE_FIXTURE_BYTES);
	const generated = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
	const scalar = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
	const js = generated.cpu, ref = scalar.cpu;
	const pageWords = MAPPED_PAGE_BYTE_SIZE / INSTRUCTION_BYTES;
	const code = new Uint8Array(2 * MAPPED_PAGE_BYTE_SIZE);
	const outward = pageWords - 2, backward = -pageWords - 2;
	writeInstruction(code, 0, OpCode.ADD, 0, 0, 1);
	writeInstruction(code, 1, OpCode.JMP, 0, (outward >>> 6) & 63, outward & 63, (outward >>> 12) & 255);
	writeInstruction(code, pageWords, OpCode.ADD, 0, 0, 2);
	writeInstruction(code, pageWords + 1, OpCode.JMP, 0, (backward >>> 6) & 63, backward & 63, (backward >>> 12) & 255);
	for (const { cpu, memory } of [generated, scalar]) {
		memory.writeBytes(DYNAMIC_RAM_BASE, code);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], DYNAMIC_RAM_BASE);
		const registers = cpu.rootThread.frameAtDepth(0).registers;
		registers.setInteger(0, 0); registers.setInteger(1, 1); registers.setInteger(2, 2);
	}
	for (let revision = 0; revision < 3; ++revision) {
		runFixedOffer(js, ref, 1024);
		assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
		const owner = js.rootThread.frameAtDepth(0).executionImage;
		const pages = [DYNAMIC_RAM_BASE, DYNAMIC_RAM_BASE + MAPPED_PAGE_BYTE_SIZE]
			.map(pc => owner.compiledCodeLookup!.find(pc, 0)!);
		const blocks = pages.map(page => page.compiledBlocks!.entries[0]!);
		assert.ok(blocks.every(block => block !== null), 'both restored pages really warm into generated code');
		assert.equal(blocks[0].terminal.linkedBlock, blocks[1]);
		assert.equal(blocks[1].terminal.linkedBlock, blocks[0]);
		assert.ok(pages.every(page => page.compiledBlocks!.sourceUnits > 0));
		const saved = js.captureRuntimeState();
		js.restoreRuntimeState(saved);
		ref.restoreRuntimeState(ref.captureRuntimeState());
		assert.deepEqual(js.captureRuntimeState(), saved);
		assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
		assert.notEqual(js.rootThread.frameAtDepth(0).executionImage, owner);
		assert.equal(compiledEntries(js), 0, 'restored execution starts with fresh decoded owners');
		for (const page of pages) {
			assert.ok(page.compiledBlocks!.entries.every(block => block === null), 'restore withdraws the discarded generated entries');
			assert.equal(page.compiledBlocks!.sourceUnits, 0, 'retired regions release their generated-source charge');
		}
		for (const block of blocks) {
			assert.equal(block.incoming, null);
			for (const exit of block.exits) {
				assert.equal(exit.linkedBlock, null);
				assert.equal(exit.previousIncoming, null);
				assert.equal(exit.nextIncoming, null);
			}
		}
		for (const grant of [1, 2, 7, 19]) {
			runFixedOffer(js, ref, grant);
			assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
		}
	}
});

test('compiled loops and repeated calls retain completion through independent grants and own restore', () => {
	const image = linkTestSystemBlua32(compileLuaSource(`
local function step(x) return ((x << 1) ~ 3) + 1 end
local n = 1
for i = 1, 200 do n = step(n) end
return n
`, 'generated-calls.lua'));
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu;
	const ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	let expected = 1;
	for (let i = 0; i < 200; ++i) expected = (((expected << 1) ^ 3) + 1) | 0;
	let installed = 0;
	for (const cpu of [js, ref]) {
		let result = RunResult.Yielded, credit = 0;
		for (let slice = 0; slice < 1000 && result === RunResult.Yielded; ++slice) {
			credit += slice % 3 === 0 ? 200 : 7;
			if (credit <= 0) continue;
			result = cpu.runUntilDepth(0, credit);
			credit = cpu.instructionBudgetRemaining;
			installed = Math.max(installed, compiledEntries(cpu));
			if (slice === 8) {
				const saved = cpu.captureRuntimeState();
				cpu.restoreRuntimeState(saved);
				assert.deepEqual(cpu.captureRuntimeState(), saved);
			}
		}
		assert.equal(result, RunResult.Halted);
		const values: ReturnType<typeof valueInteger>[] = []; cpu.readCompletionValues(values);
		assert.deepEqual(values, [valueInteger(expected)]);
	}
	assert.ok(installed > 0, 'hot callee code and loop bodies actually use generated execution');
});

for (const op of [OpCode.JMPIF, OpCode.JMPIFNOT]) test(`generated conditional ${op} retains truthiness and exact taken/fallthrough state`, () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.NOT, 2, 0, 0);
	writeInstruction(text, 1, op, 63, 0, 2);
	writeInstruction(text, 2, OpCode.K1, 3, 0, 0);
	writeInstruction(text, 3, OpCode.JMP, 0, 0, 1);
	writeInstruction(text, 4, OpCode.KSMI, 3, 63, 63, 255);
	writeInstruction(text, 5, OpCode.JMP, 0, 63, 58, 255);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 6, maxStack: 64 }] }, RAM_CODE_FIXTURE_BYTES);
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu;
	const ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	runFixedOffer(js, ref, 600);
	assert.ok(compiledEntries(js) > 0);
	for (const value of [valueNil(), valueBool(false), valueBool(true), valueInteger(0), valueFloat(-0), valueFloatBits(0xffa12345), valueFloat(Infinity), valueInteger(-1)]) {
		for (let grant = 1; grant <= 30; ++grant) {
			for (const cpu of [js, ref]) {
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], image.image.functions[0].codeAddress);
				const registers = cpu.rootThread.frameAtDepth(0).registers;
				registers.set(0, value);
				registers.set(63, value);
			}
			const truthy = value !== valueNil() && value !== valueBool(false);
			const taken = op === OpCode.JMPIF ? truthy : !truthy;
			const loopCharge = BASE_CYCLES[OpCode.NOT] + BASE_CYCLES[op] + BASE_CYCLES[OpCode.KSMI]
				+ BASE_CYCLES[OpCode.JMP] * (taken ? 1 : 2);
			const total = 4 * loopCharge;
			for (const cpu of [js, ref]) {
				assert.deepEqual(runFixtureSchedule(cpu, [grant, total - grant]), { result: RunResult.Yielded, consumed: total });
				assert.equal(cpu.readFramePc(0), image.image.functions[0].codeAddress);
				assert.equal(cpu.instructionBudgetRemaining, 0);
				assert.equal(cpu.readFrameRegister(0, 2), valueBool(!truthy));
				assert.equal(cpu.readFrameRegister(0, 3), valueInteger(taken ? -1 : 1));
			}
		}
	}
});

for (const standalone of [false, true]) test(`generated HALT commits its thread/depth latch and resumes after NMI (standalone: ${standalone})`, () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(text, 0, OpCode.K1, 0, 0, 0);
	writeInstruction(text, 1, OpCode.NOT, 1, 0, 0);
	writeInstruction(text, 2, OpCode.WIDE, 0, 0, 0);
	writeInstruction(text, 3, OpCode.HALT, 63, 63, 63, 255);
	writeInstruction(text, 4, OpCode.KSMI, 2, 0, 7);
	writeInstruction(text, 5, OpCode.RET, 2, 2, 0);
	writeInstruction(text, 6, OpCode.RFE, 0, 0, 0);
	writeInstruction(text, 7, OpCode.KSMI, 0, 0, 9);
	writeInstruction(text, 8, OpCode.RET, 0, 2, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 6, maxStack: 3 }, { firstWord: 6, wordCount: 1 }, { firstWord: 7, wordCount: 2 },
	], exceptionFunctionIndex: 1, irqFunctionIndex: 1 }, RAM_CODE_FIXTURE_BYTES);
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu;
	const ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	const entry = image.image.functions[0].codeAddress;
	const startPc = entry + (standalone ? 2 : 0) * INSTRUCTION_BYTES;
	const grant = BASE_CYCLES[OpCode.HALT] + (standalone ? 0 : BASE_CYCLES[OpCode.K1] + BASE_CYCLES[OpCode.NOT]);
	for (let warmup = 0; warmup < 20; ++warmup) {
		for (const cpu of [js, ref]) {
			cpu.clearHaltUntilIrq();
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], startPc);
			assert.equal(cpu.runUntilDepth(0, grant), RunResult.Halted);
			assert.equal(cpu.instructionBudgetRemaining, 0);
			assert.equal(cpu.readFramePc(0), entry + 4 * INSTRUCTION_BYTES);
			assert.equal(cpu.isHaltedUntilIrq(), true);
		}
		assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
	}
	const page = js.rootThread.frameAtDepth(0).decodedPage!;
	const block = page.compiledBlocks!.entries[(startPc & (MAPPED_PAGE_BYTE_SIZE - 1)) >>> 2]!;
	assert.equal(block.terminal.exit, CompiledBlockExit.Halt, 'the executed HALT is a generated exit, not interpreter dispatch');
	for (const cpu of [js, ref]) {
		const saved = cpu.captureRuntimeState();
		cpu.restoreRuntimeState(saved);
		assert.equal(cpu.isHaltedUntilIrq(), true);
		const depth = cpu.getFrameDepth();
		cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[2]);
		assert.equal(cpu.runUntilDepth(depth, 100), RunResult.Halted);
		assert.equal(cpu.getFrameDepth(), depth);
		assert.equal(cpu.isHaltedUntilIrq(), true, 'returning from a deeper tooling call restores the root HALT condition');
		cpu.requestNonMaskableInterrupt();
		assert.equal(cpu.enterPendingInterrupt(), true);
		assert.equal(cpu.isHaltedUntilIrq(), false);
		assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
		assert.equal(cpu.getFrameDepth(), 0);
	}
	assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
});

test('a generated terminal WIDE instruction can straddle pages and retires when its body changes', () => {
	const text = new Uint8Array(INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 1 }] }, RAM_CODE_FIXTURE_BYTES);
	const { cpu, memory } = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
	const pc = DYNAMIC_RAM_BASE + MAPPED_PAGE_BYTE_SIZE - INSTRUCTION_BYTES;
	const code = new Uint8Array(2 * INSTRUCTION_BYTES);
	writeInstruction(code, 0, OpCode.WIDE, 0, 0, 0);
	writeInstruction(code, 1, OpCode.HALT, 0, 0, 0);
	memory.writeBytes(pc, code);
	for (let warmup = 0; warmup < 20; ++warmup) {
		cpu.clearHaltUntilIrq();
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
		assert.equal(cpu.runUntilDepth(0, 1), RunResult.Halted);
		assert.equal(cpu.readFramePc(0), pc + 2 * INSTRUCTION_BYTES);
	}
	const head = cpu.rootThread.frameAtDepth(0).executionImage.decodedPages;
	assert.ok([...head.values()].some(page => page.compiledBlocks?.entries[255]?.terminal.exit === CompiledBlockExit.Halt));
	writeInstruction(code, 1, OpCode.KFALSE, 0, 0, 0);
	memory.writeBytes(pc + INSTRUCTION_BYTES, code.subarray(INSTRUCTION_BYTES));
	assert.equal(compiledEntries(cpu), 0);
	cpu.clearHaltUntilIrq();
	cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
	assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
	assert.equal(cpu.readFrameRegister(0, 0), valueBool(false));
});

test('source writes retire overlapping blocks without discarding independent code on the same page', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	for (const start of [0, 8]) {
		writeInstruction(text, start, OpCode.K1, 0, 0, 0);
		writeInstruction(text, start + 1, OpCode.ADD, 1, 0, 0);
		writeInstruction(text, start + 2, OpCode.JMP, 0, 63, 61, 255);
	}
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 11, maxStack: 2 }] }, RAM_CODE_FIXTURE_BYTES);
	const { cpu, memory } = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
	memory.writeBytes(DYNAMIC_RAM_BASE, text);
	for (const start of [0, 8]) {
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], DYNAMIC_RAM_BASE + start * INSTRUCTION_BYTES);
		cpu.runUntilDepth(0, 300);
	}
	const page = cpu.rootThread.frameAtDepth(0).decodedPage!;
	const preserved = page.compiledBlocks!.entries[0];
	assert.ok(preserved !== null && page.compiledBlocks!.entries[8] !== null);
	writeInstruction(text, 9, OpCode.SUB, 1, 0, 0);
	memory.writeBytes(DYNAMIC_RAM_BASE + 9 * INSTRUCTION_BYTES, text.subarray(9 * INSTRUCTION_BYTES, 10 * INSTRUCTION_BYTES));
	assert.ok(page.compiledBlocks!.entries[0] === preserved);
	assert.equal(page.compiledBlocks!.entries[8], null);
	assert.equal(cpu.runUntilDepth(0, 3), RunResult.Yielded);
	assert.equal(cpu.readFrameRegister(0, 1), valueInteger(0));
});
