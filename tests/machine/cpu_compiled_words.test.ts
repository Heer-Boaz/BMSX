import { frameOnStack } from '../helpers/frame_view';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertPublishedCpuState, runFixedOffer, runFixtureSchedule, compiledEntryAt } from '../helpers/cpu_execution';
import { CPU, RunResult } from '../../machine/ts/machine/cpu/cpu';
import { CompiledBlockExit, CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { valueBool, valueFloat, valueFloatBits, valueInteger, valueNil } from '../../machine/ts/machine/cpu/value';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { LUA_FAULT_REASON_INVALID_ARGUMENT, CPU_CAUSE_CODE_ADDRESS_ERROR_STORE, CPU_CAUSE_CODE_DATA_BUS_ERROR } from '../../machine/ts/spec/blua32/cop0';
import { DYNAMIC_RAM_BASE, IO_BASE, RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { BUS_FAULT_UNMAPPED, IO_SYS_BUS_FAULT_ADDR, IO_SYS_BUS_FAULT_CODE } from '../../machine/ts/spec/bmsx/io';
import { RAM_CODE_FIXTURE_BYTES, createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ, writeASD } from '../helpers/blua32';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
function assertParity(a: CPU, b: CPU): void {
	assertPublishedCpuState(a.captureRuntimeState(), b.captureRuntimeState(), 'published CPU control state at the declared observation');
	assert.equal(a.memory.ramBusEnd(), b.memory.ramBusEnd());
	assert.deepEqual(a.memory.ramData().subarray(0, a.memory.ramBusEnd() - RAM_BASE), b.memory.ramData().subarray(0, b.memory.ramBusEnd() - RAM_BASE), 'public RAM and device words');
	assert.equal(a.readCurrentInstructionPc(), b.readCurrentInstructionPc()); assert.equal(a.lastPc, b.lastPc);
}

/** Resumes a fixture halted at its HALT: the JMP after the HALT returns to the entry. */
function rewind(cpu: CPU): void {
	cpu.clearHaltUntilIrq();
	assert.equal(cpu.run(BASE_CYCLES[OpCode.JMP]), RunResult.Yielded);
}

/** The cycles of whole `wordProgram(count)` loop iterations covering `cycles`; a run of them ends at the loop head. */
function wholeIterations(cycles: number, count: number): number {
	const loop = 2 * BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.STORE_MEM_WORDS] + count
		+ BASE_CYCLES[OpCode.ADD] + BASE_CYCLES[OpCode.JMP];
	return Math.ceil(cycles / loop) * loop;
}

function wordProgram(count: number, bssBytes = RAM_CODE_FIXTURE_BYTES, loop = true) {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.KSMI, 6, 1); writeAD(text, 1, Bc.MOV, 8, 12);
	writeAD(text, 2, Bc.KSMI, 9, 1);
	writeABC(text, 3, Bc.STWORDS, 8, 0, count);
	writeABC(text, 4, Bc.ADDVV, 7, 6, 9);
	if (loop) writeAJ(text, 5, Bc.JMP, 0, -6);
	else {
		writeAD(text, 5, Bc.HALT, 0, 0);
		writeAJ(text, 6, Bc.JMP, 0, -7);
	}
	writeAD(text, 32, Bc.HALT, 0, 0);
	writeAJ(text, 33, Bc.JMP, 0, -2);
	return linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: loop ? 6 : 7, maxStack: Math.max(16, 8 + count) },
		{ firstWord: 32, wordCount: 2 }], exceptionFunctionIndex: 1 }, bssBytes);
}

for (const count of [0, 5, 128]) test(`generated word span preserves conversions, cached sources and complete charges (count=${count})`, () => {
	const image = wordProgram(count, RAM_CODE_FIXTURE_BYTES, false), pc = image.image.functions[0].codeAddress, target = DYNAMIC_RAM_BASE + 0x2ffc;
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript), ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
	const charge = 2 * BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.STORE_MEM_WORDS]
		+ count + BASE_CYCLES[OpCode.ADD] + BASE_CYCLES[OpCode.HALT];
	for (const { cpu } of [js, ref]) {
		const r = cpu.rootThread.currentFrame!.registers;
		r.setInteger(0, target); r.setInteger(12, 73);
		for (let i = 0; i < count; ++i) if (i !== 4) r.setInteger(8 + i, i + 100);
		for (let visit = 0; visit < 24; ++visit) {
			if (visit !== 0) rewind(cpu);
			assert.equal(cpu.run(charge), RunResult.Halted);
			assert.equal(cpu.instructionBudgetRemaining, 0);
		}
	}
	const frame = js.cpu.rootThread.currentFrame!, page = frame.code!, block = page.compiledBlocks!.entries[0]!;
	assert.equal(block.sourceWords, 6, 'inline RAM and its consuming arithmetic share the bounded source group');
	assert.ok(block.region.exits.some(exit => exit.exit === CompiledBlockExit.WriteWords && exit.currentPc === pc + 3 * INSTRUCTION_BYTES));
	for (const [value, expectedWord] of [[valueFloat(-0), 0], [valueFloat(-1.75), 0xffffffff], [valueFloat(2 ** 32 + 512), 512], [valueFloat(3.4028234663852886e38), 0], [valueInteger(-1), 0xffffffff]] as const) {
		for (const grant of [1, 3, 4, 5, charge - 1, charge, 4 * charge]) {
			for (const { cpu, memory } of [js, ref]) {
				rewind(cpu);
				const active = cpu.rootThread.currentFrame!; active.registers.set(12, value); active.top = 0;
				const run = runFixtureSchedule(cpu, [grant, charge]);
				assert.equal(run.result, RunResult.Halted); assert.equal(run.consumed, charge);
				assert.equal(active.registers.getInteger(7), 2, 'clean cached operands survive the bulk write');
				for (let index = 0; index < count; ++index)
					assert.equal(memory.readMappedWord(target + index * 4), index === 0 || index === 4 ? expectedWord : index === 1 ? 1 : index + 100);
			}
			assertParity(js.cpu, ref.cpu);
		}
	}
});

test('an invalid word after a valid prefix faults at STWORDS, without undoing the prefix or writing the suffix', () => {
	// r8 comes from r12 and r9 from a KSMI; the test supplies r10 and r11.
	const image = wordProgram(4, RAM_CODE_FIXTURE_BYTES, false), entry = image.image.functions[0].codeAddress, pc = entry + 3 * INSTRUCTION_BYTES;
	const prefixCycles = 2 * BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.MOV];
	for (const invalid of [valueFloatBits(0xffc01234), valueFloat(Infinity), valueNil(), valueBool(true)]) {
		const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript), ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
		for (const { cpu, memory } of [js, ref]) {
			const r = cpu.rootThread.currentFrame!.registers;
			r.setInteger(0, DYNAMIC_RAM_BASE); r.set(12, valueFloat(-1.75)); r.setInteger(10, 93); r.setInteger(11, 94);
			for (let i = 0; i < 12; ++i) {
				if (i !== 0) rewind(cpu);
				assert.equal(cpu.run(100), RunResult.Halted);
			}
			if (cpu === js.cpu) assert.ok(compiledEntryAt(cpu.rootThread.currentFrame!, entry));
			for (const offset of [0, 4, 8, 12]) memory.writeMappedWord(DYNAMIC_RAM_BASE + offset, 0x87654321);
			rewind(cpu);
			r.set(10, invalid);
		}
		assert.equal(runFixedOffer(js.cpu, ref.cpu, 100), RunResult.Halted); assertParity(js.cpu, ref.cpu);
		for (const { cpu, memory } of [js, ref]) {
			assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT); assert.equal(cpu.readEpcWord(), pc);
			assert.equal(cpu.instructionBudgetRemaining, 100 - prefixCycles - BASE_CYCLES[OpCode.STORE_MEM_WORDS] - 4 - BASE_CYCLES[OpCode.HALT]);
			assert.deepEqual([0, 4, 8, 12].map(offset => memory.readMappedWord(DYNAMIC_RAM_BASE + offset)),
				[0xffffffff, 1, 0x87654321, 0x87654321]);
		}
	}
});

for (const unaligned of [false, true]) test(`a zero-count store checks only alignment, without an IO or mapping preflight (unaligned=${unaligned})`, () => {
	const image = wordProgram(0, RAM_CODE_FIXTURE_BYTES, false), pc = image.image.functions[0].codeAddress;
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript), ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
	for (const { cpu } of [js, ref]) for (let visit = 0; visit < 24; ++visit) {
		if (visit !== 0) rewind(cpu);
		cpu.rootThread.currentFrame!.registers.setInteger(0, DYNAMIC_RAM_BASE);
		assert.equal(cpu.run(100), RunResult.Halted);
	}
	for (const address of unaligned ? [IO_BASE + 0x5001] : [0, 0xfffffffc, IO_BASE + 0x5000]) {
		const probes: number[] = [];
		for (const { cpu, memory } of [js, ref]) {
			memory.mapIoWrite(IO_BASE + 0x5000, probes, () => assert.fail('empty stores do not write'));
			memory.mapIoWriteReady(IO_BASE + 0x5000, () => { probes.push(1); return false; });
			rewind(cpu);
			cpu.rootThread.currentFrame!.registers.setInteger(0, address);
		}
		assert.equal(runFixedOffer(js.cpu, ref.cpu, 100), RunResult.Halted);
		assertParity(js.cpu, ref.cpu); assert.equal(probes.length, 0); assert.equal(js.memory.readBusFaultSequence(), 0);
		assert.equal(js.cpu.captureRuntimeState().memoryWriteBlocked, false);
		if (unaligned) { assert.equal(js.cpu.readCauseWord(), CPU_CAUSE_CODE_ADDRESS_ERROR_STORE); assert.equal(js.cpu.readBadAddressWord(), address); assert.equal(js.cpu.readEpcWord(), pc + 3 * INSTRUCTION_BYTES); }
		else assert.equal(js.cpu.readCauseWord(), 0);
	}
});

test('counted preflight blocks on a later IO word before an earlier bus fault or sequence charge', () => {
	const image = wordProgram(3), pc = image.image.functions[0].codeAddress;
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript), ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
	for (const { cpu } of [js, ref]) {
		const r = cpu.rootThread.currentFrame!.registers; r.setInteger(0, DYNAMIC_RAM_BASE);
		for (let i = 8; i <= 12; ++i) r.setInteger(i, 0);
		cpu.run(wholeIterations(160, 3));
	}
	const devices = [];
	for (const { cpu, memory } of [js, ref]) {
		const device = { ready: false, probes: [] as number[], writes: 0 }; devices.push(device);
		for (let i = 0; i < 2; ++i) {
			memory.mapIoWrite(IO_BASE + i * 4, device, state => { ++state.writes; });
			memory.mapIoWriteReady(IO_BASE + i * 4, (state: typeof device, address) => { state.probes.push(address); return address === IO_BASE || state.ready; });
		}
		assert.equal(cpu.readFramePc(0), pc, 'whole loop iterations end at the loop head');
		cpu.rootThread.currentFrame!.registers.setInteger(0, IO_BASE - 4);
		assert.equal(cpu.run(20), RunResult.Halted);
		assert.equal(cpu.instructionBudgetRemaining, 20 - (2 * BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.STORE_MEM_WORDS]), 'no sequence charge'); assert.equal(memory.readBusFaultSequence(), 0);
		assert.equal(cpu.readFramePc(0), pc + 3 * INSTRUCTION_BYTES); assert.equal(cpu.stalledMemoryWriteAddress(), IO_BASE + 4);
		assert.deepEqual(device.probes, [IO_BASE, IO_BASE + 4]); assert.equal(device.writes, 0);
		cpu.resumeMemoryWrite(IO_BASE); assert.equal(cpu.captureRuntimeState().memoryWriteBlocked, true);
		device.ready = true; cpu.resumeMemoryWrite(IO_BASE + 4); cpu.run(2);
		assert.equal(cpu.instructionBudgetRemaining, -1, 'resuming the latched store does not charge its base twice'); assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_DATA_BUS_ERROR);
		assert.equal(cpu.readEpcWord(), pc + 3 * INSTRUCTION_BYTES); assert.equal(device.writes, 0);
	}
	assertParity(js.cpu, ref.cpu); assert.deepEqual(devices[0], devices[1]);
});

test('counted stores commit their public RAM prefix before faulting at the live aperture', () => {
	const image = wordProgram(5);
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript);
	const scalar = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
	const end = js.memory.ramBusEnd(), target = end - 3 * 4;
	for (const { cpu, memory } of [js, scalar]) {
		const frame = cpu.rootThread.currentFrame!;
		frame.registers.setInteger(0, DYNAMIC_RAM_BASE);
		for (let i = 8; i <= 12; ++i) frame.registers.setInteger(i, 0);
		cpu.run(wholeIterations(180, 5));
		assert.equal(frame.pc, image.image.functions[0].codeAddress, 'whole loop iterations end at the loop head');
		for (let i = 0; i < 3; ++i) memory.writeMappedU32LE(target + i * 4, 0xfeedface);
		frame.registers.setInteger(0, target);
		frame.registers.setInteger(12, 42);
		frame.registers.setInteger(10, 73);
		cpu.run(20);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_CODE), BUS_FAULT_UNMAPPED);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_ADDR), end);
		assert.deepEqual([0, 1, 2].map(i => memory.readMappedU32LE(target + i * 4)), [42, 1, 73]);
	}
	assertParity(js.cpu, scalar.cpu);
});

test('counted IO writes preflight once, preserve the completed fault prefix, and charge the whole sequence', () => {
	const image = wordProgram(5), pc = image.image.functions[0].codeAddress, target = IO_BASE + 0x5000;
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript), ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter), devices = [];
	for (const { cpu } of [js, ref]) {
		const r = cpu.rootThread.currentFrame!.registers; r.setInteger(0, DYNAMIC_RAM_BASE);
		for (let i = 8; i <= 12; ++i) r.setInteger(i, 0);
		cpu.run(wholeIterations(180, 5));
	}
	for (const { cpu, memory } of [js, ref]) {
		const device = { ready: true, trace: [] as string[], values: [] as number[] }; devices.push(device);
		for (let i = 0; i < 5; ++i) {
			memory.mapIoWrite(target + i * 4, device, (state, address, value) => {
				state.trace.push(`w${i}`); state.values.push(value); state.ready = false;
				if (address === target + 8) memory.writeMappedWord(0xdead0000, value);
			});
			memory.mapIoWriteReady(target + i * 4, (state: typeof device) => { state.trace.push(`r${i}`); return state.ready; });
		}
		const frame = cpu.rootThread.currentFrame!; frame.registers.setInteger(0, target); frame.registers.setInteger(12, 42); frame.registers.setInteger(10, 73); frame.registers.setInteger(7, 99);
		assert.equal(frame.pc, pc, 'whole loop iterations end at the loop head'); cpu.run(20);
		assert.deepEqual(device.trace, ['r0', 'r1', 'r2', 'r3', 'r4', 'w0', 'w1', 'w2']); assert.deepEqual(device.values, [42, 1, 73]);
		assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_DATA_BUS_ERROR); assert.equal(cpu.readEpcWord(), pc + 3 * INSTRUCTION_BYTES);
		assert.equal(frameOnStack(cpu, cpu.activeThread, 0).registers.getInteger(7), 99); assert.equal(cpu.captureRuntimeState().memoryWriteBlocked, false);
	}
	assertParity(js.cpu, ref.cpu); assert.deepEqual(devices[0], devices[1]);
});

for (const blocked of [false, true]) test(`later counted blocks retain earlier cycle debits, but exclude their own blocked surcharge (blocked=${blocked})`, () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.KSMI, 6, 1); writeABC(text, 1, Bc.STWORDS, 8, 0, 5);
	writeABC(text, 2, Bc.STWORDS, 20, 1, 3); writeAD(text, 3, Bc.MOV, 7, 6);
	writeAJ(text, 4, Bc.JMP, 0, -5); writeAD(text, 32, Bc.HALT, 0, 0); writeAJ(text, 33, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 5, maxStack: 32 }, { firstWord: 32, wordCount: 2 }], exceptionFunctionIndex: 1 }, RAM_CODE_FIXTURE_BYTES);
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript), ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter), pc = image.image.functions[0].codeAddress;
	for (const { cpu } of [js, ref]) { const r = cpu.rootThread.currentFrame!.registers;
		for (let i = 8; i < 23; ++i) r.setInteger(i, 0);
		r.setInteger(0, DYNAMIC_RAM_BASE); r.setInteger(1, DYNAMIC_RAM_BASE + 64);
		const loopCycles = BASE_CYCLES[OpCode.KSMI] + 2 * BASE_CYCLES[OpCode.STORE_MEM_WORDS] + 5 + 3
			+ BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP];
		cpu.run(Math.ceil(200 / loopCycles) * loopCycles); }
	const block = compiledEntryAt(js.cpu.rootThread.currentFrame!, pc)!;
	assert.equal(block.sourceWords, 5, 'both guarded RAM spans remain in the same bounded group');
	for (const { cpu, memory } of [js, ref]) {
		memory.mapIoWrite(IO_BASE + 0x5000, null, () => assert.fail('not ready')); memory.mapIoWriteReady(IO_BASE + 0x5000, () => false);
		const frame = cpu.rootThread.currentFrame!; frame.top = 0; frame.registers.setInteger(1, blocked ? IO_BASE + 0x5000 : memory.ramBusEnd() - 4);
		frame.registers.setInteger(7, 99); frame.registers.setInteger(20, 73);
		assert.equal(frame.pc, pc, 'whole loop iterations end at the loop head'); cpu.run(20);
		assert.equal(frameOnStack(cpu, cpu.activeThread, 0).registers.getInteger(7), 99);
		if (blocked) assert.equal(cpu.instructionBudgetRemaining, 20 - (BASE_CYCLES[OpCode.KSMI] + 2 * BASE_CYCLES[OpCode.STORE_MEM_WORDS] + 5));
		else { assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_DATA_BUS_ERROR); assert.equal(memory.readMappedWord(memory.ramBusEnd() - 4), 73); }
	}
	assertParity(js.cpu, ref.cpu);
});

for (const count of [1, 128, 242]) test(`a counted span retains its full charge across independently funded continuation (count=${count})`, () => {
	const text = new Uint8Array(4 * INSTRUCTION_BYTES);
	writeABC(text, 0, Bc.STWORDS, 8, 0, count);
	writeASD(text, 1, Bc.KSMI, 7, 73);
	writeAD(text, 2, Bc.HALT, 0, 0);
	writeAJ(text, 3, Bc.JMP, 0, -4);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 4, maxStack: Math.max(16, 8 + count) }] },
		Math.max(RAM_CODE_FIXTURE_BYTES, 0x4000 + count * 4));
	const start = image.image.functions[0].codeAddress, target = DYNAMIC_RAM_BASE + 0x4000;
	const charge = BASE_CYCLES[OpCode.STORE_MEM_WORDS] + count + BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.HALT];
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript), ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
	for (let attempt = 0; attempt < 24; ++attempt) for (const { cpu, memory } of [js, ref]) {
		if (attempt !== 0) rewind(cpu);
		const frame = cpu.rootThread.currentFrame!; frame.registers.setInteger(0, target); frame.registers.setInteger(7, 99);
		for (let i = 0; i < count; ++i) frame.registers.setInteger(8 + i, 0x20000000 | i);
		assert.equal(cpu.run(0), RunResult.Yielded);
		assert.equal(frame.pc, start); assert.equal(frame.registers.getInteger(7), 99);
		const run = runFixtureSchedule(cpu, [1, charge]);
		assert.equal(run.result, RunResult.Halted); assert.equal(run.consumed, charge);
		assert.equal(frame.pc, start + 3 * INSTRUCTION_BYTES); assert.equal(frame.registers.getInteger(7), 73);
		if (count > 0) {
			assert.equal(memory.readMappedWord(target), 0x20000000);
			assert.equal(memory.readMappedWord(target + (count - 1) * 4), 0x20000000 | (count - 1));
		}
	}
	assertParity(js.cpu, ref.cpu);
	assert.ok(compiledEntryAt(js.cpu.rootThread.currentFrame!, start));
});
