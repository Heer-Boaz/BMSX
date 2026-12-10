import { valueTag, ValueTag } from '../../machine/ts/spec/blua32/value';
import { publishedValue, assertPublishedCpuState, allocatedObjectRecords, preparedCodes, runBothToFrameCount } from '../helpers/cpu_execution';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compiledEntryAt, runFixedOffer, runFixtureSchedule } from '../helpers/cpu_execution';
import { RunResult, type CPU } from '../../machine/ts/machine/cpu/cpu';
import { COMPILED_BLOCK_MAX_INSTRUCTIONS, COMPILED_BLOCK_THRESHOLD, CpuExecutionBackend, CompiledBlockExit } from '../../machine/ts/machine/cpu/compiled_block';
import { integerConstant, numberConstantFromHost } from '../../toolchain/ts/lua/number';
import { COP0_EPC, LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../machine/ts/spec/blua32/cop0';
import { asClosure, isNil, valueBool, valueFloat, valueFloatBits, valueNil, valueInteger } from '../../machine/ts/machine/cpu/value';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { DYNAMIC_RAM_BASE, RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { HOST_ENTRY_WORD_COUNT, RAM_CODE_FIXTURE_BYTES, createTestSystemCpu, enterFunction, installRamFunction, linkRamFunctionHostImage, linkRawTestSystemBlua32, linkTestSystemBlua32, writeABC, writeAD, writeAJ, writeASD, writeHostEntry } from '../helpers/blua32';
import { compileLuaSource } from '../helpers/cpu_test_harness';
import { compileCoroutineTest } from '../helpers/coroutine';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { captureRuntimeCheckpointState } from '../../machine/ts/machine/runtime/save_state';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import type { Blua32ExecutionImage } from '../../machine/ts/machine/cpu/execution_image';

import { BC_ARITH_OPERATIONS, BC_ARITH_FIRST_VV, BC_ARITH_FIRST_VK, BC_ARITH_FIRST_KV, BC_CYCLES, Bc } from '../../machine/ts/spec/blua32/bytecode';
function compiledEntries(cpu: CPU): number {
	const frame = cpu.rootThread.currentFrame;
	let count = 0;
	if (frame === null) return count;
	for (const page of preparedCodes(frame.executionImage)) {
		if (page.compiledBlocks === null) continue;
		for (const block of page.compiledBlocks.entries) if (block !== null) ++count;
	}
	return count;
}

function loopCode() {
	const text = new Uint8Array(6 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.KSMI, 0, 1);
	writeABC(text, 1, Bc.ADDVV, 1, 1, 0);
	writeABC(text, 2, Bc.SHLVV, 2, 1, 0);
	writeABC(text, 3, Bc.BXORVV, 3, 2, 0);
	writeAD(text, 4, Bc.MOV, 4, 3);
	writeAJ(text, 5, Bc.JMP, 0, -6);
	return text;
}

function loopImage() {
	return linkRawTestSystemBlua32({ text: loopCode(), functions: [{ firstWord: 0, wordCount: 6, maxStack: 5 }] });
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
	const options = { systemRomBytes: rom, cartridge: null, machineModel: PSX_MACHINE_SPEC };
	const input = { sampleInputControllerSnapshot: () => {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect: () => {} };
	const fast = new Runtime({ ...options, cpuExecutionBackend: CpuExecutionBackend.JavaScript }, input), scalar = new Runtime(options, input);
	const images: Blua32ExecutionImage[] = [], charges: number[] = [];
	for (const runtime of [fast, scalar]) {
		runtime.boot(); const cpu = runtime.machine.cpu;
		images.push(cpu.rootThread.currentFrame!.executionImage);
		let result = RunResult.Yielded, cycles = 0;
		while (result === RunResult.Yielded) { result = cpu.run(31); cycles += 31 - cpu.instructionBudgetRemaining; }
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
	for (const page of preparedCodes(images[0])) if (page.compiledBlocks !== null) {
		for (const block of page.compiledBlocks.entries) if (block !== null) ++generated;
	}
	assert.ok(generated > 0, 'the JavaScript Runtime must actually execute the codegen route');
	for (const page of preparedCodes(images[1])) assert.equal(page.compiledBlocks, null, 'the default Runtime interprets');
});

test('generated JavaScript preserves complete loop work across independent funding schedules', () => {
	const image = loopImage(), entry = image.image.functions[0].codeAddress;
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu,
		createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu];
	const loopCharge = [OpCode.KSMI, OpCode.ADD, OpCode.SHL, OpCode.BXOR, OpCode.MOV, OpCode.JMP]
		.reduce((sum, op) => sum + BASE_CYCLES[op], 0);
	const iterations = 64, total = iterations * loopCharge;
	for (const cpu of machines) {
		cpu.rootThread.currentFrame!.registers.setInteger(1, 0);
		cpu.run((COMPILED_BLOCK_THRESHOLD + 1) * loopCharge);
	}
	assert.ok(compiledEntries(machines[0]) > 0);
	for (const cpu of machines) assert.equal(cpu.readFramePc(0), entry, 'whole loop iterations end at the loop head');
	for (const first of [0, 1, 2, 3, 5, 6, 7, 63, 257]) for (const cpu of machines) {
		cpu.rootThread.currentFrame!.registers.setInteger(1, 0);
		assert.deepEqual(runFixtureSchedule(cpu, [first, total - first]), { result: RunResult.Yielded, consumed: total });
		assert.equal(cpu.instructionBudgetRemaining, 0);
		assert.equal(cpu.readFramePc(0), entry);
		assert.equal(cpu.readFrameRegister(0, 1), valueInteger(iterations));
		assert.equal(cpu.readFrameRegister(0, 4), valueInteger((iterations << 1) ^ 1));
	}
});

test('long generated runs yield at bounded groups, resume with edited Values', () => {
	const group = COMPILED_BLOCK_MAX_INSTRUCTIONS, additions = 2 * group + 2;
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	for (let word = 0; word < additions; ++word) writeABC(text, word, Bc.ADDVV, 0, 0, 1);
	writeAJ(text, additions, Bc.JMP, 0, -additions - 1);
	const image = linkRamFunctionHostImage();
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript)];
	const js = machines[0].cpu, pc = DYNAMIC_RAM_BASE;
	for (const { cpu, memory } of machines) {
		installRamFunction(memory, text, additions + 1, { maxStack: 3 });
		enterFunction(cpu);
		cpu.rootThread.currentFrame!.registers.setInteger(0, 0);
		cpu.rootThread.currentFrame!.registers.setInteger(1, 1);
	}
	const iteration = additions * BASE_CYCLES[OpCode.ADD] + BASE_CYCLES[OpCode.JMP];
	js.run(Math.ceil(10000 / iteration) * iteration);
	const frame = js.rootThread.currentFrame!, page = frame.code!;
	assert.ok(compiledEntryAt(frame, pc));
	assert.equal(frame.pc, pc, 'whole loop iterations end at the loop head');
	frame.registers.setInteger(0, 0);
	js.run(1);
	assert.equal(frame.registers.getInteger(0), group);
	assert.equal(frame.pc, pc + group * INSTRUCTION_BYTES);
	assert.equal(js.lastPc, frame.pc - INSTRUCTION_BYTES);
	assert.equal(js.instructionBudgetRemaining, 1 - group * BASE_CYCLES[OpCode.ADD]);
	js.run(0);
	assert.equal(frame.registers.getInteger(0), group, 'zero credit executes no next group');
	assert.equal(frame.pc, pc + group * INSTRUCTION_BYTES);
	for (const cpu of [js]) {
		const current = cpu.rootThread.currentFrame!;
		current.registers.setFloat(0, 0.25); current.registers.setInteger(1, 2); current.top = 1;
	}
	js.run(1);
	assert.equal(frame.registers.get(0), valueFloat(0.25 + 2 * group), 'a cold resume reads the edited tag and payload');
	assert.equal(frame.pc, pc + 2 * group * INSTRUCTION_BYTES);
	assert.equal(frame.top, 1, 'reading a backed source above top does not activate that slot');
	js.run(1);
	assert.equal(frame.pc, pc);
	assert.equal(frame.registers.get(0), valueFloat(0.25 + 2 * group + 4));
	assert.equal(js.instructionBudgetRemaining, 1 - 2 * BASE_CYCLES[OpCode.ADD] - BASE_CYCLES[OpCode.JMP]);

	const replacement = new Uint8Array(INSTRUCTION_BYTES);
	writeAD(replacement, 0, Bc.KSMI, 0, 1);
	machines[0].memory.writeBytes(pc + group * INSTRUCTION_BYTES, replacement);
	assert.equal(page.compiledBlocks!.entries[0], null, 'a resumed-source edit retires the owner as well as its continuation');
});

test('fragmented funding pays for one complete allocation iteration', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.KSMI, 0, 1);
	writeAD(text, 1, Bc.MOV, 1, 0);
	writeAD(text, 2, Bc.MOV, 2, 0);
	writeABC(text, 3, Bc.NEWT, 3, 0, 0);
	writeAJ(text, 4, Bc.JMP, 0, -5);
	const image = linkRamFunctionHostImage();
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	const total = [OpCode.KSMI, OpCode.MOV, OpCode.MOV, OpCode.NEWT, OpCode.JMP].reduce((sum, op) => sum + BASE_CYCLES[op], 0);
	for (const { cpu, memory } of machines) {
		installRamFunction(memory, text, 5, { maxStack: 5 });
		enterFunction(cpu);
	}
	runFixedOffer(machines[0].cpu, machines[1].cpu, (COMPILED_BLOCK_THRESHOLD + 1) * total);
	assert.ok(compiledEntries(machines[0].cpu) > 0);
	for (const { cpu } of machines) assert.equal(cpu.readFramePc(0), DYNAMIC_RAM_BASE, 'whole loop iterations end at the loop head');
	for (const grant of [0, 1, total - 1, total]) for (const { cpu } of machines) {
		cpu.rootThread.currentFrame!.registers.clear(4, 0);
		const before = allocatedObjectRecords(cpu).length;
		assert.deepEqual(runFixtureSchedule(cpu, [grant, total - grant]), { result: RunResult.Yielded, consumed: total }, `offer=${grant}, backend=${cpu === machines[0].cpu ? 'JS' : 'scalar'}, pc=${cpu.readFramePc(0)}, last=${cpu.lastPc}, remaining=${cpu.instructionBudgetRemaining}`);
		assert.equal(cpu.readFramePc(0), DYNAMIC_RAM_BASE);
		assert.equal(allocatedObjectRecords(cpu).length, before + 1, 'one complete iteration allocates exactly once');
		for (const slot of [0, 1, 2]) assert.equal(cpu.readFrameRegister(0, slot), valueInteger(1));
		assert.equal(cpu.rootThread.currentFrame!.registers.getTag(3), ValueTag.Table);
	}
});

test('fragmented funding preserves one complete public RAM store iteration', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE), target = DYNAMIC_RAM_BASE + 0x1000;
	writeAD(text, 0, Bc.KSMI, 0, 1);
	writeAD(text, 1, Bc.MOV, 1, 0);
	writeAD(text, 2, Bc.MOV, 2, 0);
	writeABC(text, 3, Bc.STU32, 5, 4, 0);
	writeAJ(text, 4, Bc.JMP, 0, -5);
	const image = linkRamFunctionHostImage();
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	const total = [OpCode.KSMI, OpCode.MOV, OpCode.MOV, OpCode.STORE_MEM_D, OpCode.JMP].reduce((sum, op) => sum + BASE_CYCLES[op], 0);
	for (const { cpu, memory } of machines) {
		installRamFunction(memory, text, 5, { maxStack: 6 });
		enterFunction(cpu);
		const registers = cpu.rootThread.currentFrame!.registers;
		registers.setInteger(4, target); registers.setInteger(5, 0x12345678);
	}
	runFixedOffer(machines[0].cpu, machines[1].cpu, (COMPILED_BLOCK_THRESHOLD + 1) * total);
	assert.ok(compiledEntries(machines[0].cpu) > 0);
	for (const { cpu } of machines) assert.equal(cpu.readFramePc(0), DYNAMIC_RAM_BASE, 'whole loop iterations end at the loop head');
	for (const grant of [0, 1, total - 1, total]) for (const { cpu, memory } of machines) {
		memory.writeU32(target, 0);
		assert.deepEqual(runFixtureSchedule(cpu, [grant, total - grant]), { result: RunResult.Yielded, consumed: total }, `offer=${grant}, backend=${cpu === machines[0].cpu ? 'JS' : 'scalar'}, pc=${cpu.readFramePc(0)}, last=${cpu.lastPc}, remaining=${cpu.instructionBudgetRemaining}`);
		assert.equal(cpu.readFramePc(0), DYNAMIC_RAM_BASE);
		assert.equal(memory.readU32(target), 0x12345678);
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
			if (op === OpCode.UNM || op === OpCode.BNOT) writeAD(text, 0, op === OpCode.UNM ? Bc.UNM : Bc.BNOT, destination, 0);
			else writeABC(text, 0, BC_ARITH_FIRST_VV + BC_ARITH_OPERATIONS.indexOf(op), destination, 0, 1);
			writeAD(text, 1, Bc.MOV, 3, destination);
			writeAJ(text, 2, Bc.JMP, 0, -3);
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
				points: [new Set([image.image.functions[1].codeAddress]), new Set()],
				observe() { assertFaultPrefix(cpu); ++faultObservations[index]; },
			});
			// Warm the actual arithmetic entry with valid inputs even for in-place MOD/DIV.
			for (let pass = 0; pass <= COMPILED_BLOCK_THRESHOLD; ++pass) {
				for (const cpu of [js, ref]) {
					const r = cpu.rootThread.currentFrame!.registers;
					r.setInteger(0, 3); r.setInteger(1, 2);
				}
				runFixedOffer(js, ref, BASE_CYCLES[op] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP]);
			}
			assert.ok(compiledEntries(js) > 0);
			const frame = js.rootThread.currentFrame!;
			assert.ok(compiledEntryAt(frame, pc), 'the numeric entry compiled');
			// A skipped fault resumes the loop after the faulting word; the rest of that iteration
			// (MOV, JMP) brings it back to the loop head.
			const finishIteration = () => {
				for (const cpu of [js, ref]) {
					const word = (cpu.readFramePc(0) - pc) / INSTRUCTION_BYTES;
					if (word !== 0) cpu.run((word === 1 ? BASE_CYCLES[OpCode.MOV] : 0) + BASE_CYCLES[OpCode.JMP]);
					assert.equal(cpu.readFramePc(0), pc);
				}
			};
			for (const left of values) for (const right of values) {
				faultObservations.fill(0);
				expectedFaultDestination = destination === 0 ? left : destination === 1 ? right : valueInteger(91);
				for (const cpu of [js, ref]) {
					const r = cpu.rootThread.currentFrame!.registers;
					r.set(0, left); r.set(1, right); r.setInteger(2, 91); r.setInteger(3, 97);
				}
				runFixedOffer(js, ref, BASE_CYCLES[op] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP]);
				assert.equal(js.getFrameDepth(), ref.getFrameDepth());
				if (js.getFrameDepth() === 2) {
					assertFaultPrefix(js);
					assertFaultPrefix(ref);
					runBothToFrameCount(js, ref, 1, 32);
				} else if (faultObservations[0] === 0) {
					assert.equal(js.readFrameRegister(0, destination), js.readFrameRegister(0, 3),
						`completed numeric suffix op=${op}, dst=${destination}, left=${left}, right=${right}, pc=${js.readFramePc(0)}, budget=${js.instructionBudgetRemaining}`);
					assert.equal(js.readFramePc(0), pc);
				}
				assert.equal(faultObservations[0], faultObservations[1], 'both routes publish the same actual faults');
				for (let register = 0; register < 4; ++register) {
					assert.equal(js.readFrameRegister(0, register), ref.readFrameRegister(0, register));
				}
				finishIteration();
			}
		}
	});
}

test('writes to cached RAM source retire generated functions before the next execution', () => {
	const { cpu, memory } = createTestSystemCpu(linkRamFunctionHostImage(), CpuExecutionBackend.JavaScript);
	installRamFunction(memory, loopCode(), 6, { maxStack: 5 });
	enterFunction(cpu);
	cpu.rootThread.currentFrame!.registers.setInteger(1, 0);
	cpu.run(600);
	assert.ok(compiledEntries(cpu) > 0);
	const replacement = new Uint8Array(INSTRUCTION_BYTES);
	writeASD(replacement, 0, Bc.KSMI, 0, -1);
	memory.writeBytes(DYNAMIC_RAM_BASE, replacement);
	assert.equal(compiledEntries(cpu), 0);
	cpu.run(6);
	assert.equal(cpu.readFrameRegister(0, 0), valueInteger(-1));
});

// Each instruction in these two generated programs is one word. An invalid
// arithmetic operand raises a real guest trap; advance EPC so the *next*
// dependency and its cycle boundary are exercised too.
function writeSkipFaultInstructionHandler(text: Uint8Array, firstWord: number) {
	writeAD(text, firstWord, Bc.MFC0, 0, COP0_EPC);
	writeASD(text, firstWord + 1, Bc.KSMI, 1, INSTRUCTION_BYTES);
	writeABC(text, firstWord + 2, Bc.ADDVV, 0, 0, 1);
	writeAD(text, firstWord + 3, Bc.MTC0, 0, COP0_EPC);
	writeAD(text, firstWord + 4, Bc.RFE, 0, 0);
	return { firstWord, wordCount: 5, maxStack: 2 };
}

test('generated VK and KV arithmetic uses the owning function’s constants', () => {
	const text = new Uint8Array((HOST_ENTRY_WORD_COUNT + 3) * INSTRUCTION_BYTES);
	writeHostEntry(text);
	writeABC(text, HOST_ENTRY_WORD_COUNT, Bc.ADDVK, 0, 0, 0);
	writeABC(text, HOST_ENTRY_WORD_COUNT + 1, Bc.SUBKV, 1, 1, 0);
	writeAJ(text, HOST_ENTRY_WORD_COUNT + 2, Bc.JMP, 0, -3);
	const image = linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: HOST_ENTRY_WORD_COUNT, constants: [{ kind: 'value', constIndex: 2 }] },
		{ firstWord: HOST_ENTRY_WORD_COUNT, wordCount: 3, maxStack: 2, constants: [
			{ kind: 'value', constIndex: 0 }, { kind: 'value', constIndex: 1 },
		] },
	], constants: [2, 17, -100].map(integerConstant), closureRelocations: [{ wordIndex: 0, functionIndex: 1 }] });
	const pc = image.image.functions[1].codeAddress;
	const loopCharge = BC_CYCLES[Bc.ADDVK] + BC_CYCLES[Bc.SUBKV] + BC_CYCLES[Bc.JMP];
	for (const backend of [CpuExecutionBackend.JavaScript, CpuExecutionBackend.Interpreter]) {
		const { cpu } = createTestSystemCpu(image, backend);
		enterFunction(cpu);
		cpu.rootThread.currentFrame!.registers.setInteger(0, 0);
		assert.deepEqual(runFixtureSchedule(cpu, [7, 64 * loopCharge - 7]), { result: RunResult.Yielded, consumed: 64 * loopCharge });
		assert.equal(cpu.readFrameRegister(0, 0), valueInteger(128));
		assert.equal(cpu.readFrameRegister(0, 1), valueInteger(17 - 128));
		if (backend === CpuExecutionBackend.JavaScript) assert.ok(compiledEntryAt(cpu.rootThread.currentFrame!, pc));
	}
});

test('dependent generated instructions preserve return values, faults and total charges across funding schedules', () => {
	const operations = [Bc.ADDVV, Bc.SUBVV, Bc.MULVV, Bc.DIVVV, Bc.MODVV, Bc.IDIVVV, Bc.POWVV,
		Bc.BANDVV, Bc.BORVV, Bc.BXORVV, Bc.SHLVV, Bc.SHRVV, Bc.UNM, Bc.BNOT,
		Bc.MOV, Bc.LOADK, Bc.LOADNIL, Bc.KBOOL, Bc.KSMI, Bc.NOT];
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
		writeHostEntry(text);
		let previous = 0;
		for (let word = HOST_ENTRY_WORD_COUNT; word < HOST_ENTRY_WORD_COUNT + 32; ++word) {
			const op = operations[next() % operations.length];
			const a = word % 3 === 0 ? previous : next() & 7;
			const b = word % 3 === 0 ? previous : next() & 7;
			const c = word % 3 === 1 ? previous : next() & 7;
			if (op >= Bc.ADDVV && op <= Bc.SHRVV) {
				if ((next() & 3) === 0) writeABC(text, word, BC_ARITH_FIRST_KV + op - Bc.ADDVV, a, next() % constants.length, c);
				else if ((next() & 3) === 0) writeABC(text, word, BC_ARITH_FIRST_VK + op - Bc.ADDVV, a, b, next() % constants.length);
				else writeABC(text, word, op, a, b, c);
			} else if (op === Bc.KSMI) writeASD(text, word, op, a, (next() & 127) - 64);
			else {
				const d = op === Bc.LOADNIL ? 1 : op === Bc.KBOOL ? b & 1 : op === Bc.LOADK ? next() % constants.length : b;
				writeAD(text, word, op, a, d);
			}
			previous = a;
		}
		writeAD(text, HOST_ENTRY_WORD_COUNT + 32, Bc.RET, 0, 9);
		const image = linkRawTestSystemBlua32({ text, functions: [
			{ firstWord: 0, wordCount: HOST_ENTRY_WORD_COUNT },
			{ firstWord: HOST_ENTRY_WORD_COUNT, wordCount: 33, maxStack: 8 },
			writeSkipFaultInstructionHandler(text, HOST_ENTRY_WORD_COUNT + 33),
		], exceptionFunctionIndex: 2, constants, closureRelocations: [{ wordIndex: 0, functionIndex: 1 }] }, RAM_CODE_FIXTURE_BYTES);
		const cpus = [CpuExecutionBackend.JavaScript, CpuExecutionBackend.Interpreter].map(backend => createTestSystemCpu(image, backend).cpu);
		const owner = cpus[0].rootThread.currentFrame!.executionImage;
		const programs = cpus.map(cpu => enterFunction(cpu));
		for (let visit = 0; visit < COMPILED_BLOCK_THRESHOLD + 8; ++visit) {
			const outputs = cpus.map((cpu, index) => {
				if (visit !== 0) cpu.beginCompletionCall(programs[index]);
				const registers = cpu.rootThread.currentFrame!.registers;
				for (let reg = 0; reg < initialValues.length; ++reg) registers.set(reg, initialValues[reg]);
				registers.setTable(0, cpu.createTable());
				const inputTable = registers.get(0);
				registers.setFloat(7, -0);
				const run = runFixtureSchedule(cpu, [[1, 3, 7, 31][visit % 4], 16384]);
				assert.equal(run.result, RunResult.Halted);
				assert.equal(cpu.getFrameDepth(), 0);
				const values: ReturnType<typeof valueInteger>[] = []; cpu.readCompletionValues(values);
				assert.equal(values.length, 8);
				return { values: values.map(value => value === inputTable ? 'input-table' : publishedValue(value)), consumed: run.consumed, cause: cpu.readCauseWord(), epc: cpu.readEpcWord(), fault: cpu.readLuaFaultReasonWord() };
			});
			assert.deepEqual(outputs[0], outputs[1], `program ${program}, completion ${visit}`);
		}
		assert.ok(preparedCodes(owner).some(page => page.compiledBlocks?.entries.some(block => block !== null)),
			`dependent program ${program} used generated code`);
	}
});

test('generated field access retains metatables, deletion, rehash, reference values and GC roots', t => {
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
	const executionImage = js.rootThread.currentFrame!.executionImage;
	const entered: Array<() => number> = [];
	let expected = 0, field = 2;
	for (let i = 1; i <= 120; ++i) { if (i % 11 === 0) field = 2; ++field; expected += field; }
	for (const cpu of [js, ref]) {
		const offers = Array.from({ length: 10000 }, (_, i) => [1, 2, 3, 9, 33, 256][i % 6]);
		for (let stop = 0; stop <= 5; ++stop) {
			assert.equal(runFixtureSchedule(cpu, offers).result, RunResult.Halted);
			assert.equal(cpu.isHaltedUntilIrq(), stop < 5);
			if (cpu === js && stop === 0) {
				const regions = new Set(preparedCodes(executionImage).flatMap(page =>
					page.compiledBlocks?.entries.flatMap(block => block ? [block.region] : []) ?? []));
				for (const region of regions) {
					const spy = t.mock.method(region, 'execute');
					entered.push(() => spy.mock.callCount());
				}
			}
			if (stop < 5) { cpu.collectTrackedHeapBytes(); cpu.clearHaltUntilIrq(); }
		}
		assert.equal(cpu.readLuaFaultReasonWord(), 0);
		assert.equal(cpu.getFrameDepth(), 0);
		const values: ReturnType<typeof valueInteger>[] = []; cpu.readCompletionValues(values);
		assert.deepEqual(values, [expected, field, field].map(valueInteger));
	}
	assert.ok(entered.some(calls => calls() > 0), 'the guest ran generated code after resuming');
});

test('generated field hits commit their stores and faults publish only the executed prefix', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.KSMI, 3, 1);
	writeABC(text, 1, Bc.GETFIELD, 4, 0, 0);
	writeABC(text, 2, Bc.ADDVV, 4, 4, 1);
	writeABC(text, 3, Bc.SETFIELD, 0, 0, 4);
	writeAJ(text, 4, Bc.JMP, 0, -5);
	writeAD(text, 5, Bc.HALT, 0, 0);
	writeAJ(text, 6, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 5, maxStack: 8 }, { firstWord: 5, wordCount: 2 },
	], constants: ['field'], exceptionFunctionIndex: 1 }, RAM_CODE_FIXTURE_BYTES);
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu;
	const ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	const entry = image.image.functions[0].codeAddress;
	const loopCharge = BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.GETFIELD]
		+ BASE_CYCLES[OpCode.ADD] + BASE_CYCLES[OpCode.SETFIELD] + BASE_CYCLES[OpCode.JMP];
	for (const cpu of [js, ref]) {
		const table = cpu.createTable(0, 1);
		cpu.gc.tables.storeStringKey(table, cpu.stringPool.intern('field'), ValueTag.Integer, 0);
		cpu.rootThread.currentFrame!.registers.setTable(0, table);
		cpu.rootThread.currentFrame!.registers.setInteger(1, 1);
		cpu.run(Math.ceil(1200 / loopCharge) * loopCharge);
		assert.equal(cpu.readFramePc(0), entry, 'whole loop iterations end at the loop head');
	}
	assert.ok(compiledEntryAt(js.rootThread.currentFrame!, entry));
	for (let grant = 1; grant <= 40; ++grant) for (const cpu of [js, ref]) {
		const current = cpu.rootThread.currentFrame!, table = current.registers.getPayload(0), field = cpu.stringPool.intern('field');
		cpu.gc.tables.setStringKey(table, field, valueInteger(0));
		const total = 4 * loopCharge;
		assert.deepEqual(runFixtureSchedule(cpu, [grant, total - grant]), { result: RunResult.Yielded, consumed: total });
		assert.equal(cpu.instructionBudgetRemaining, 0);
		assert.equal(cpu.readFramePc(0), entry);
		assert.equal(cpu.gc.tables.getStringKey(table, field), valueInteger(4));
		assert.equal(cpu.readFrameRegister(0, 4), valueInteger(4));
	}
	for (const cpu of [js, ref]) {
		const frame = cpu.rootThread.currentFrame!;
		frame.registers.setBoolean(0, false); frame.top = 0;
		assert.equal(cpu.run(100), RunResult.Halted);
		assert.equal(cpu.readEpcWord(), entry + INSTRUCTION_BYTES);
	}
	assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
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
			result = cpu.run(credit);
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
	writeAD(text, 0, Bc.NOT, 2, 0);
	writeAJ(text, 1, op === OpCode.JMPIF ? Bc.JMPIF : Bc.JMPIFNOT, 63, 2);
	writeAD(text, 2, Bc.KSMI, 3, 1);
	writeAJ(text, 3, Bc.JMP, 0, 1);
	writeASD(text, 4, Bc.KSMI, 3, -1);
	writeAJ(text, 5, Bc.JMP, 0, -6);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 6, maxStack: 64 }] }, RAM_CODE_FIXTURE_BYTES);
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu;
	const ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	// Warm with nil operands, in whole iterations: NOT makes R2 true, so only JMPIF falls through.
	for (const cpu of [js, ref]) { cpu.rootThread.currentFrame!.registers.setNil(0); cpu.rootThread.currentFrame!.registers.setNil(63); }
	const warmCharge = BASE_CYCLES[OpCode.NOT] + BASE_CYCLES[op] + BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.JMP] * (op === OpCode.JMPIF ? 2 : 1);
	runFixedOffer(js, ref, Math.ceil(600 / warmCharge) * warmCharge);
	assert.ok(compiledEntries(js) > 0);
	for (const cpu of [js, ref]) assert.equal(cpu.readFramePc(0), image.image.functions[0].codeAddress, 'whole loop iterations end at the loop head');
	for (const value of [valueNil(), valueBool(false), valueBool(true), valueInteger(0), valueFloat(-0), valueFloatBits(0xffa12345), valueFloat(Infinity), valueInteger(-1)]) {
		for (let grant = 1; grant <= 30; ++grant) {
			for (const cpu of [js, ref]) {
				const registers = cpu.rootThread.currentFrame!.registers;
				registers.set(0, value);
				registers.set(63, value);
			}
			const truthy = !isNil(value) && valueTag(value) !== ValueTag.False;
			const taken = op === OpCode.JMPIF ? truthy : !truthy;
			const loopCharge = BASE_CYCLES[OpCode.NOT] + BASE_CYCLES[op] + BASE_CYCLES[OpCode.KSMI]
				+ BASE_CYCLES[OpCode.JMP] * (taken ? 1 : 2);
			const total = 4 * loopCharge;
			if (grant >= total) break; // the split lies inside the four iterations
			for (const cpu of [js, ref]) {
				assert.deepEqual(runFixtureSchedule(cpu, [grant, total - grant]), { result: RunResult.Yielded, consumed: total });
				assert.equal(cpu.readFramePc(0), image.image.functions[0].codeAddress);
				assert.equal(valueTag(cpu.readFrameRegister(0, 2)), (!truthy ? ValueTag.True : ValueTag.False));
				assert.equal(cpu.readFrameRegister(0, 3), valueInteger(taken ? -1 : 1));
			}
		}
	}
});

test('generated HALT survives a nested call and resumes after NMI', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	// R5 holds the closure of the nested call's function.
	writeAD(text, 0, Bc.CLOSURE, 5, 0);
	writeAD(text, 1, Bc.KSMI, 0, 1);
	writeAD(text, 2, Bc.NOT, 1, 0);
	writeAD(text, 3, Bc.HALT, 0, 0);
	// While R4 holds, a resumed HALT starts the prefix again.
	writeAJ(text, 4, Bc.JMPIF, 4, -4);
	writeASD(text, 5, Bc.KSMI, 2, 7);
	writeAD(text, 6, Bc.RET, 2, 2);
	writeAD(text, 7, Bc.RFE, 0, 0);
	writeASD(text, 8, Bc.KSMI, 0, 9);
	writeAD(text, 9, Bc.RET, 0, 2);
	const image = linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 7, maxStack: 6 }, { firstWord: 7, wordCount: 1 }, { firstWord: 8, wordCount: 2 },
	], exceptionFunctionIndex: 1, irqFunctionIndex: 1, closureRelocations: [{ wordIndex: 0, functionIndex: 2 }] }, RAM_CODE_FIXTURE_BYTES);
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu;
	const ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	const loop = image.image.functions[0].codeAddress + INSTRUCTION_BYTES;
	const grant = BC_CYCLES[Bc.HALT] + BC_CYCLES[Bc.KSMI] + BC_CYCLES[Bc.NOT];
	for (const cpu of [js, ref]) cpu.rootThread.currentFrame!.registers.setBoolean(4, true);
	for (let warmup = 0; warmup < 20; ++warmup) {
		for (const cpu of [js, ref]) {
			cpu.clearHaltUntilIrq();
			assert.equal(cpu.run(grant + BC_CYCLES[warmup === 0 ? Bc.CLOSURE : Bc.JMPIF]), RunResult.Halted);
			assert.equal(cpu.instructionBudgetRemaining, 0);
			assert.equal(cpu.readFramePc(0), loop + 3 * INSTRUCTION_BYTES);
			assert.equal(cpu.isHaltedUntilIrq(), true);
		}
		assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
	}
	const block = compiledEntryAt(js.rootThread.currentFrame!, loop)!;
	assert.equal(block.terminal.exit, CompiledBlockExit.Halt, 'the executed HALT is a generated exit, not interpreter dispatch');
	for (const cpu of [js, ref]) cpu.rootThread.currentFrame!.registers.setBoolean(4, false);
	for (const cpu of [js, ref]) {
		const saved = cpu.captureRuntimeState();
		cpu.restoreRuntimeState(saved);
		assert.equal(cpu.isHaltedUntilIrq(), true);
		const depth = cpu.getFrameDepth();
		cpu.beginCompletionCall(asClosure(cpu.readFrameRegister(0, 5)));
		assert.equal(cpu.run(100), RunResult.Returned);
		assert.equal(cpu.getFrameDepth(), depth);
		assert.equal(cpu.isHaltedUntilIrq(), false, 'a host call ends the wait: the root re-tests its condition');
		cpu.requestNonMaskableInterrupt();
		assert.equal(cpu.enterPendingInterrupt(), true);
		assert.equal(cpu.isHaltedUntilIrq(), false);
		assert.equal(cpu.run(100), RunResult.Halted);
		assert.equal(cpu.getFrameDepth(), 0);
	}
	assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
});
