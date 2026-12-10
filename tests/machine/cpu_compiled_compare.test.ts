import { ValueTag } from '../../machine/ts/spec/blua32/value';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { compileLuaChunkToProgram } from '../../toolchain/ts/lua/compiler';
import { BASE_FIRMWARE_MODULES, COROUTINE_FIRMWARE_MODULES } from '../helpers/firmware_modules';
import { materializeCpuCompletionValues, parseLuaChunk, runGuestToHalt } from '../helpers/cpu_test_harness';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertPublishedCpuState, captureCpuCheckpoint, restoreCpuCheckpoint, observeRegisterStores, runFixedOffer, runFixtureSchedule } from '../helpers/cpu_execution';
import { CpuExecutionBackend, CompiledBlockExit } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { valueBool, valueFloat, valueFloatBits, valueInteger, valueNil } from '../../machine/ts/machine/cpu/value';
import { integerConstant, numberConstantFromHost } from '../../toolchain/ts/lua/number';
import { textToByteString } from '../../machine/ts/common/byte_string';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { DYNAMIC_RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import {
	RAM_CODE_FIXTURE_BYTES,
	createTestSystemCpu,
	linkTestSystemBlua32,
	linkRawTestSystemBlua32,
	type TestBlua32Source,
	writeABC,
	writeAD,
	writeAJ,
	writeASD,
	installRamFunction,
	enterRamFunction,
	linkRamFunctionHostImage,
} from '../helpers/blua32';

import { Bc, BC_COMPARE_FIRST_VK, BC_COMPARE_FIRST_KV, BC_COMPARE_FIRST_VV } from '../../machine/ts/spec/blua32/bytecode';
const ramHostImage = linkRamFunctionHostImage();

function compareBc(op: OpCode, expected: boolean, left: number, right: number): [Bc, number, number] {
	const variant = (op === OpCode.EQ ? 0 : op === OpCode.LT ? 2 : 4) + (expected ? 0 : 1);
	if (right < 0) return [BC_COMPARE_FIRST_VK + variant, left, -1 - right];
	if (left < 0) return [BC_COMPARE_FIRST_KV + variant, -1 - left, right];
	return [BC_COMPARE_FIRST_VV + variant, left, right];
}

/** Negative selectors name constant -1 - selector; the other operand is a register. */
function comparisonImage(op: OpCode, expected: boolean, left = 0, right = 1, constants: TestBlua32Source['constants'] = []) {
	const text = new Uint8Array(7 * INSTRUCTION_BYTES);
	const [bc, b, c] = compareBc(op, expected, left, right);
	writeAD(text, 0, Bc.KSMI, 3, 0);
	writeABC(text, 1, bc, 0, b, c);
	writeAD(text, 2, Bc.KSMI, 3, 1);
	writeAD(text, 3, Bc.MOV, 4, 3);
	writeAJ(text, 4, Bc.JMP, 0, -5);
	writeAD(text, 5, Bc.HALT, 0, 0);
	writeAJ(text, 6, Bc.JMP, 0, -2);
	return linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 5, maxStack: 8 }, { firstWord: 5, wordCount: 2 },
	], constants, exceptionFunctionIndex: 1 }, RAM_CODE_FIXTURE_BYTES);
}

function fundingFor(total: number, quantum: number): number[] {
	const funding = new Array(Math.floor(total / quantum)).fill(quantum);
	if (total % quantum !== 0) funding.push(total % quantum);
	return funding;
}

function numericPredicate(op: OpCode, left: number, right: number): boolean {
	return op === OpCode.EQ ? left === right : op === OpCode.LT ? left < right : left <= right;
}

for (const operator of ['comparison', 'concat']) test(`Lua ${operator} results, errors and method calls use an independent guest oracle`, () => {
	const corpus = readFileSync(`tests/fixtures/lua_${operator}_contracts.lua`, 'utf8');
	const source = `require('base')
coroutine = require('coroutine')
local function exercise(...) ${corpus} end
exercise(function() halt_until_irq end)
return true`;
	const modules = [...BASE_FIRMWARE_MODULES, ...COROUTINE_FIRMWARE_MODULES,
		{ path: 'tty/console', source: 'return {write=function() end, end_line=function() end}' }];
	const image = linkTestSystemBlua32(compileLuaChunkToProgram(parseLuaChunk(source),
		modules.map(m => ({ ...m, chunk: parseLuaChunk(m.source, m.path) })),
		{ entrySource: source, optLevel: 3, programDomain: 'system' }));
	const budget = 20_000_000;
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const { cpu } = createTestSystemCpu(image, backend);
		cpu.installBootPrimitives();
		runGuestToHalt(cpu, budget);
		assert.ok(cpu.isHaltedUntilIrq());
		const suspended = captureCpuCheckpoint(cpu);
		for (let pass = 0; pass < 2; ++pass) {
			if (pass) restoreCpuCheckpoint(cpu, suspended);
			cpu.collectTrackedHeapBytes();
			cpu.clearHaltUntilIrq();
			runGuestToHalt(cpu, budget);
			assert.deepEqual(materializeCpuCompletionValues(cpu), [valueBool(true)]);
		}
	}
	const runner = process.env.BMSX_CPU32_RUNNER;
	if (runner) {
		const output = execFileSync(runner, ['--execute-rom', '--boot-primitives', String(budget), '--collect-at-halt'],
			{ input: image.romBytes, encoding: 'utf8' });
		assert.match(output, /^budget -?\d+ fault 0\n2 [0-9a-f]+\n$/);
	}
});

for (const op of [OpCode.LT, OpCode.LE]) test(`compiled ordering ${op} retains live values across String comparison and fused jump`, () => {
	for (const expected of [true, false]) {
		const text = new Uint8Array(8 * INSTRUCTION_BYTES);
		writeAD(text, 0, Bc.LOADK, 3, 0);
		writeASD(text, 1, Bc.KSMI, 4, 2);
		writeABC(text, 2, compareBc(op, expected, 0, 1)[0], 0, 0, 1);
		writeAJ(text, 3, Bc.JMP, 0, 2);
		writeAD(text, 4, Bc.MOV, 7, 4);
		writeAJ(text, 5, Bc.JMP, 0, 1);
		writeAD(text, 6, Bc.MOV, 8, 4);
		writeAJ(text, 7, Bc.JMP, 0, -8);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 8, maxStack: 9 }],
			constants: [integerConstant(9)] });
		const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu;
		const ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
		const pc = image.image.functions[0].codeAddress;
		const entry = 0;
		const grant = BASE_CYCLES[OpCode.LOADK] + BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[op];
		// Both paths finish with one MOV and two JMPs.
		const finish = BASE_CYCLES[OpCode.MOV] + 2 * BASE_CYCLES[OpCode.JMP], loopCharge = grant + finish;
		// Warm through both numeric outcomes before comparing Strings.
		for (const left of [0, 2]) {
			for (const cpu of [js, ref]) {
				cpu.rootThread.currentFrame!.registers.setInteger(0, left);
				cpu.rootThread.currentFrame!.registers.setInteger(1, 1);
			}
			runFixedOffer(js, ref, Math.ceil(256 / loopCharge) * loopCharge);
		}
		const frame = js.rootThread.currentFrame!, page = frame.code!;
		const block = page.compiledBlocks!.entries[entry]!;
		assert.ok(block, 'the comparison has generated code for a positive grant');
		assert.equal(block.region, page.compiledBlocks!.entries[entry + 4]!.region);
		assert.equal(block.region, page.compiledBlocks!.entries[entry + 6]!.region);
		let countStores = 0;
		observeRegisterStores(frame.registers, index => { if (index === 4) ++countStores; });
		for (const cpu of [js, ref]) {
			const current = cpu.rootThread.currentFrame!;
			current.registers.setString(0, cpu.stringPool.intern('mz'));
			current.registers.setString(1, cpu.stringPool.intern('my'));
			assert.equal(cpu.readFramePc(0), pc, 'whole loop iterations end at the loop head');
		}
		countStores = 0;
		assert.equal(runFixedOffer(js, ref, grant), RunResult.Yielded);
		for (const cpu of [js, ref]) {
			assert.equal(cpu.rootThread.currentFrame!.pc, pc + (expected ? 4 : 3) * INSTRUCTION_BYTES);
			assert.equal(cpu.readCurrentInstructionPc(), pc + 2 * INSTRUCTION_BYTES);
			assert.equal(cpu.lastPc, pc + 2 * INSTRUCTION_BYTES);
			assert.equal(cpu.instructionBudgetRemaining, 0);
		}
		assert.equal(countStores, 1, 'the read-only comparison publishes the dirty resident value only once');
		assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
		assert.equal(runFixedOffer(js, ref, finish), RunResult.Yielded);
		for (const cpu of [js, ref]) {
			const current = cpu.rootThread.currentFrame!;
			assert.equal(current.pc, pc, 'the finished path is back at the loop head');
			current.registers.setInteger(3, 0);
			current.registers.setInteger(4, 1);
		}
		const continuation = BASE_CYCLES[OpCode.MOV] + (expected ? 1 : 2) * BASE_CYCLES[OpCode.JMP];
		assert.equal(runFixedOffer(js, ref, grant + continuation), RunResult.Yielded);
		assert.equal(frame.pc, pc + (expected ? 7 : 0) * INSTRUCTION_BYTES);
		assert.equal(js.lastPc, pc + (expected ? 5 : 7) * INSTRUCTION_BYTES);
		assert.equal(js.instructionBudgetRemaining, 0, 'the complete chosen path pays for its MOV and all branches');
		assert.equal(frame.registers.getInteger(expected ? 7 : 8), 2, 'the linked successor sees the retained value');
		assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
	}
});

test('comparison constants preserve complete loop work under independently funded short grants', () => {
	const constants = [null, false, true, ...[-0, NaN, Infinity, 0.25].map(numberConstantFromHost),
		...['', 'a\0b', '\ue000', '\u{10000}'].map(textToByteString)];
	for (const op of [OpCode.EQ]) for (const selectors of [[-1, 1], [0, -2]]) {
		const image = comparisonImage(op, true, selectors[0], selectors[1], constants);
		const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
		const entry = image.image.functions[0].codeAddress;
		// Nil registers match the Nil selector and miss the False selector.
		const warmCharge = 2 * BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[op] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP]
			- (selectors[0] === -1 ? 0 : BASE_CYCLES[OpCode.KSMI]);
		for (const { cpu } of machines) { cpu.rootThread.currentFrame!.registers.set(0, valueNil()); cpu.rootThread.currentFrame!.registers.set(1, valueNil()); }
		runFixedOffer(machines[0].cpu, machines[1].cpu, Math.ceil(800 / warmCharge) * warmCharge);
		for (let grant = 1; grant <= 31; ++grant) for (const value of [valueNil(), valueBool(false), valueFloatBits(0xffc01234), valueFloat(-0), valueFloat(0.25), valueFloat(Infinity)]) {
			// The fixed selectors compare against Nil or False. Price eight
			// whole traversals before either CPU runs.
			const matched = value === (selectors[0] === -1 ? valueNil() : valueBool(false));
			const loopCharge = BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[op]
				+ (matched ? BASE_CYCLES[OpCode.KSMI] : 0) + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP];
			const total = 8 * loopCharge, funding = fundingFor(total, grant);
			for (const { cpu } of machines) {
				const current = cpu.rootThread.currentFrame!; current.registers.set(0, value); current.registers.set(1, value);
				current.registers.setInteger(3, 73); current.registers.setInteger(4, 91); current.top = 0;
				assert.equal(current.pc, entry, 'whole loop iterations end at the loop head');
				assert.deepEqual(runFixtureSchedule(cpu, funding), { result: RunResult.Yielded, consumed: total });
				assert.equal(current.pc, entry, `completed constant loops: op=${op}, selectors=${selectors}, quantum=${grant}, value=${value}`);
				assert.equal(current.registers.get(0), value); assert.equal(current.registers.get(1), value);
				assert.equal(current.registers.get(3), valueInteger(matched ? 1 : 0));
				assert.equal(current.registers.get(4), valueInteger(matched ? 1 : 0));
			}
			assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
		}
	}
});

test('EQ ignores unused Nil/boolean payloads without changing either Lua value', () => {
	const image = comparisonImage(OpCode.EQ, false);
	for (const backend of [CpuExecutionBackend.JavaScript, CpuExecutionBackend.Interpreter]) {
		const { cpu } = createTestSystemCpu(image, backend);
		const entry = image.image.functions[0].codeAddress, frame = cpu.rootThread.currentFrame!;
		// Equal values skip the KSMI after the comparison.
		const loopCharge = BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.EQ] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP];
		frame.registers.set(0, valueNil()); frame.registers.set(1, valueNil());
		cpu.run(Math.ceil(800 / loopCharge) * loopCharge);
		for (const kind of [ValueTag.Nil, ValueTag.False, ValueTag.True]) {
			assert.equal(frame.pc, entry, 'whole loop iterations end at the loop head');
			frame.registers.setEncoded(0, kind, 1); frame.registers.setEncoded(1, kind, 2);
			cpu.run(BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.EQ]);
			assert.equal(frame.pc, entry + 3 * INSTRUCTION_BYTES);
			assert.equal(frame.registers.getTag(0), kind); assert.equal(frame.registers.getTag(1), kind);
			cpu.run(BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP]);
		}
	}
});

test('both resolved comparison paths stay in one region and return their full cycle charge', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeABC(text, 0, Bc.EQVV, 0, 0, 2);
	writeAJ(text, 1, Bc.JMP, 0, 2);
	writeABC(text, 2, Bc.ADDVV, 3, 3, 1);
	writeAJ(text, 3, Bc.JMP, 0, -4);
	writeABC(text, 4, Bc.ADDVV, 4, 4, 1);
	writeAJ(text, 5, Bc.JMP, 0, -6);
	const machines = [createTestSystemCpu(ramHostImage, CpuExecutionBackend.JavaScript), createTestSystemCpu(ramHostImage, CpuExecutionBackend.Interpreter)];
	for (const { cpu, memory } of machines) {
		installRamFunction(memory, text, 6, { maxStack: 5 });
		enterRamFunction(cpu);
		const registers = cpu.rootThread.currentFrame!.registers;
		for (let i = 0; i < 5; ++i) registers.setInteger(i, i === 1 ? 1 : 0);
	}
	for (const value of [0, 1]) {
		const loopCharge = BASE_CYCLES[OpCode.EQ] + BASE_CYCLES[OpCode.ADD] + (value === 0 ? 2 : 1) * BASE_CYCLES[OpCode.JMP];
		for (const { cpu } of machines) cpu.rootThread.currentFrame!.registers.setInteger(0, value);
		runFixedOffer(machines[0].cpu, machines[1].cpu, Math.ceil(2048 / loopCharge) * loopCharge);
	}
	const cache = machines[0].cpu.rootThread.currentFrame!.code!.compiledBlocks!, root = cache.entries[0]!;
	assert.equal(root.sourceWords, 2);
	assert.ok(cache.entries[2]?.region === root.region && cache.entries[4]?.region === root.region,
		'both comparison targets are entries of one generated function');
	assert.equal(cache.entries[1], null, 'the folded JMP itself needs no separate entry');
	assert.equal(root.terminal.linkedBlock, null);
	const skipped = root.region.exits.find(exit => exit.nextPc === DYNAMIC_RAM_BASE + 2 * INSTRUCTION_BYTES)!;
	assert.equal(skipped.exit, CompiledBlockExit.Continue);
	assert.equal(skipped.linkedBlock, null);
	for (const value of [0, 1]) for (let grant = 1; grant <= 32; ++grant) {
		const loopCharge = BASE_CYCLES[OpCode.EQ] + BASE_CYCLES[OpCode.ADD]
			+ (value === 0 ? 2 : 1) * BASE_CYCLES[OpCode.JMP];
		const total = 8 * loopCharge, funding = fundingFor(total, grant);
		for (const { cpu } of machines) {
			const frame = cpu.rootThread.currentFrame!;
			assert.equal(frame.pc, DYNAMIC_RAM_BASE, 'whole loop iterations end at the loop head');
			frame.registers.setInteger(0, value); frame.registers.setInteger(3, 0); frame.registers.setInteger(4, 0); frame.top = 0;
			assert.deepEqual(runFixtureSchedule(cpu, funding), { result: RunResult.Yielded, consumed: total });
			assert.equal(frame.pc, DYNAMIC_RAM_BASE);
			assert.equal(frame.registers.get(3), valueInteger(value === 0 ? 0 : 8));
			assert.equal(frame.registers.get(4), valueInteger(value === 0 ? 8 : 0));
		}
		assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
	}
	const observations = [0, 0];
	for (const [index, { cpu }] of machines.entries()) {
		cpu.setInstructionObserver({ points: [new Set([DYNAMIC_RAM_BASE + INSTRUCTION_BYTES]), new Set()],
			observe: () => { ++observations[index]; } });
		cpu.rootThread.currentFrame!.registers.setInteger(0, 0);
	}
	assert.equal(cache.entries[0], null, 'adding an observer retires the region that consumed the JMP');
	runFixedOffer(machines[0].cpu, machines[1].cpu,
		64 * (BASE_CYCLES[OpCode.EQ] + BASE_CYCLES[OpCode.ADD] + 2 * BASE_CYCLES[OpCode.JMP]));
	assert.equal(observations[0], 64); assert.equal(observations[0], observations[1]);
	assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
	assert.equal(cache.entries[0]!.terminal.currentPc, DYNAMIC_RAM_BASE, 'an observed JMP is not consumed by the comparison');
});

test('paired comparison/JMP retains per-path charges and mutable targets', () => {
		for (const op of [OpCode.EQ, OpCode.LT, OpCode.LE]) for (const expected of [false, true]) {
			const text = new Uint8Array(25 * INSTRUCTION_BYTES);
			writeABC(text, 0, compareBc(op, expected, 0, 2)[0], 0, 0, 2);
			const jumpWord = 1, jumpBody = 1;
			writeAJ(text, 1, Bc.JMP, 0, 14);
			writeABC(text, 2, Bc.ADDVV, 3, 3, 1);
			writeAJ(text, 3, Bc.JMP, 0, -4);
			for (const [start, reg] of [[16, 4], [20, 6]]) {
				writeABC(text, start, Bc.ADDVV, reg, reg, 1);
				writeAJ(text, start + 1, Bc.JMP, 0, -(start + 2));
			}
			writeAJ(text, 24, Bc.JMP, 0, -25);
			const machines = [createTestSystemCpu(ramHostImage, CpuExecutionBackend.JavaScript), createTestSystemCpu(ramHostImage, CpuExecutionBackend.Interpreter)];
			for (const { cpu, memory } of machines) {
				installRamFunction(memory, text, 25, { maxStack: 8 });
				enterRamFunction(cpu);
				const r = cpu.rootThread.currentFrame!.registers;
				for (let reg = 0; reg < 8; ++reg) r.setInteger(reg, reg === 1 ? 1 : reg === 2 ? 7 : 0);
			}
			for (const value of [6, 7, 8]) {
				const loopCharge = BASE_CYCLES[op] + BASE_CYCLES[OpCode.ADD]
					+ (numericPredicate(op, value, 7) === expected ? 2 : 1) * BASE_CYCLES[OpCode.JMP];
				for (const { cpu } of machines) cpu.rootThread.currentFrame!.registers.setInteger(0, value);
				runFixedOffer(machines[0].cpu, machines[1].cpu, Math.ceil(1024 / loopCharge) * loopCharge);
			}
			// Operands for which the comparison takes its paired JMP.
			const jumpingLeft = op === OpCode.EQ ? (expected ? 7 : 6) : (expected ? 6 : 8);
			const jumpedTail = BASE_CYCLES[OpCode.ADD] + 2 * BASE_CYCLES[OpCode.JMP];
			const cache = machines[0].cpu.rootThread.currentFrame!.code!.compiledBlocks!;
			const root = cache.entries[0]!, jumped = root.region.exits.find(exit => exit.currentPc === DYNAMIC_RAM_BASE + jumpWord * INSTRUCTION_BYTES)!;
			assert.ok(jumped); assert.equal(jumped.nextPc, DYNAMIC_RAM_BASE + 16 * INSTRUCTION_BYTES);
			assert.equal(jumped.lastPc, DYNAMIC_RAM_BASE + jumpBody * INSTRUCTION_BYTES);
			assert.equal(root.terminal, jumped);
			assert.equal(cache.entries[jumpWord], null, 'a JMP reached only through its fused comparison has no redundant body');
			{
				for (const strings of [false, true]) {
					for (const { cpu } of machines) {
						assert.equal(cpu.readFramePc(0), DYNAMIC_RAM_BASE, 'whole loop iterations end at the loop head');
						const r = cpu.rootThread.currentFrame!.registers;
						if (strings) {
							r.setString(0, cpu.stringPool.intern(expected ? 'aaaaaa' : 'zzzzzz'));
							r.setString(2, cpu.stringPool.intern(op === OpCode.EQ && expected ? 'aaaaaa' : 'mmmmmm'));
						} else {
							r.setInteger(0, jumpingLeft);
							r.setInteger(2, 7);
						}
						assert.equal(cpu.run(BASE_CYCLES[op]), RunResult.Yielded);
					}
					const [js, scalar] = machines.map(machine => machine.cpu);
					assert.equal(js.readFramePc(0), DYNAMIC_RAM_BASE + jumpWord * INSTRUCTION_BYTES);
					assert.equal(js.readFramePc(0), scalar.readFramePc(0));
					assert.equal(js.lastPc, scalar.lastPc);
					assert.equal(js.instructionBudgetRemaining, scalar.instructionBudgetRemaining);
					assert.equal(js.instructionBudgetRemaining, 0,
						'ordered strings cost the same opcode price as numbers');
					runFixedOffer(js, scalar, jumpedTail);
				}
			}
			for (const { cpu } of machines) cpu.rootThread.currentFrame!.registers.setInteger(2, 7);
			for (const value of [6, 7, 8]) for (let grant = 1; grant <= 16; ++grant) {
				const jumps = numericPredicate(op, value, 7) === expected;
				const loopCharge = BASE_CYCLES[op] + BASE_CYCLES[OpCode.ADD]
					+ (jumps ? 2 : 1) * BASE_CYCLES[OpCode.JMP];
				const total = 8 * loopCharge, funding = fundingFor(total, grant);
				for (const { cpu } of machines) {
					const frame = cpu.rootThread.currentFrame!, r = frame.registers;
					assert.equal(frame.pc, DYNAMIC_RAM_BASE, 'whole loop iterations end at the loop head');
					r.setInteger(0, value); r.setInteger(3, 0); r.setInteger(4, 0); r.setInteger(6, 0); frame.top = 0;
					assert.deepEqual(runFixtureSchedule(cpu, funding), { result: RunResult.Yielded, consumed: total });
					assert.equal(frame.pc, DYNAMIC_RAM_BASE);
					assert.equal(r.get(3), valueInteger(jumps ? 0 : 8));
					assert.equal(r.get(4), valueInteger(jumps ? 8 : 0)); assert.equal(r.get(6), valueInteger(0));
				}
				assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
				assert.equal(machines[0].cpu.readCurrentInstructionPc(), machines[1].cpu.readCurrentInstructionPc());
				assert.equal(machines[0].cpu.lastPc, machines[1].cpu.lastPc);
			}
			{
				// A run that stops after a jumping comparison enters the next run at its JMP.
				for (let visit = 0; visit < 16; ++visit) {
					const jumps = numericPredicate(op, 8, 7) === expected;
					const loopCharge = BASE_CYCLES[op] + BASE_CYCLES[OpCode.ADD]
						+ (jumps ? 2 : 1) * BASE_CYCLES[OpCode.JMP];
					for (const { cpu } of machines) cpu.rootThread.currentFrame!.registers.setInteger(0, jumpingLeft);
					runFixedOffer(machines[0].cpu, machines[1].cpu, BASE_CYCLES[op]);
					for (const { cpu } of machines) {
						const frame = cpu.rootThread.currentFrame!, r = frame.registers;
						assert.equal(frame.pc, DYNAMIC_RAM_BASE + jumpWord * INSTRUCTION_BYTES);
						r.setInteger(0, 8); r.setInteger(3, 0); r.setInteger(4, 0); r.setInteger(6, 0); frame.top = 0;
					}
					runFixedOffer(machines[0].cpu, machines[1].cpu, jumpedTail + 8 * loopCharge);
					for (const { cpu } of machines) {
						assert.equal(cpu.readFramePc(0), DYNAMIC_RAM_BASE); assert.equal(cpu.instructionBudgetRemaining, 0);
						assert.equal(cpu.rootThread.currentFrame!.registers.get(3), valueInteger(jumps ? 0 : 8));
						assert.equal(cpu.rootThread.currentFrame!.registers.get(4), valueInteger(jumps ? 9 : 1));
					}
					assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
				}
				assert.ok(cache.entries[0], 'the comparison remains compiled when an interior entry is added');
			}
			const replacement = new Uint8Array(INSTRUCTION_BYTES);
			writeAJ(replacement, 0, Bc.JMP, 0, 19 - jumpBody);
			for (const { cpu, memory } of machines) {
				memory.writeBytes(DYNAMIC_RAM_BASE + jumpBody * INSTRUCTION_BYTES, replacement);
				const frame = cpu.rootThread.currentFrame!, r = frame.registers;
				r.setInteger(0, op === OpCode.EQ ? (expected ? 7 : 6) : (expected ? 6 : 8));
				r.setInteger(3, 0); r.setInteger(4, 0); r.setInteger(6, 0); frame.top = 0;
			}
			assert.equal(cache.entries[0], null, 'changing the paired target retires the comparison');
			runFixedOffer(machines[0].cpu, machines[1].cpu,
				128 * (BASE_CYCLES[op] + BASE_CYCLES[OpCode.ADD] + 2 * BASE_CYCLES[OpCode.JMP]));
			for (const { cpu } of machines) {
				assert.equal(cpu.readFramePc(0), DYNAMIC_RAM_BASE); assert.equal(cpu.instructionBudgetRemaining, 0);
				assert.equal(cpu.rootThread.currentFrame!.registers.get(3), valueInteger(0));
				assert.equal(cpu.rootThread.currentFrame!.registers.get(4), valueInteger(0));
				assert.equal(cpu.rootThread.currentFrame!.registers.get(6), valueInteger(128));
			}
			assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
			assert.equal(cache.entries[0]!.region.exits.find(exit => exit.currentPc === DYNAMIC_RAM_BASE + jumpWord * INSTRUCTION_BYTES)!.nextPc,
				DYNAMIC_RAM_BASE + 20 * INSTRUCTION_BYTES);
		}
});

test('a paired JMP keeps a distant target in its region and retires when that target changes', () => {
	const text = new Uint8Array(2 * MAPPED_PAGE_BYTE_SIZE), second = MAPPED_PAGE_BYTE_SIZE / INSTRUCTION_BYTES;
	writeABC(text, 0, Bc.EQVV, 0, 0, 2);
	writeAJ(text, 1, Bc.JMP, 0, second - 2);
	writeABC(text, 2, Bc.ADDVV, 3, 3, 1); writeAJ(text, 3, Bc.JMP, 0, -4);
	writeABC(text, second, Bc.ADDVV, 4, 4, 1);
	writeAJ(text, second + 1, Bc.JMP, 0, -(second + 2));
	const machines = [createTestSystemCpu(ramHostImage, CpuExecutionBackend.JavaScript), createTestSystemCpu(ramHostImage, CpuExecutionBackend.Interpreter)];
	for (const { cpu, memory } of machines) {
		installRamFunction(memory, text, second + 2, { maxStack: 5 });
		enterRamFunction(cpu);
		for (let reg = 0; reg < 5; ++reg) cpu.rootThread.currentFrame!.registers.setInteger(reg, reg === 1 ? 1 : 0);
	}
	const loopCharge = BASE_CYCLES[OpCode.EQ] + BASE_CYCLES[OpCode.ADD] + 2 * BASE_CYCLES[OpCode.JMP];
	const warmup = Math.ceil(2048 / loopCharge) * loopCharge;
	runFixedOffer(machines[0].cpu, machines[1].cpu, warmup);
	const cache = machines[0].cpu.rootThread.currentFrame!.code!.compiledBlocks!;
	const root = cache.entries[0]!, jumped = root.region.exits.find(exit => exit.currentPc === DYNAMIC_RAM_BASE + INSTRUCTION_BYTES)!;
	assert.equal(jumped.nextPc, DYNAMIC_RAM_BASE + MAPPED_PAGE_BYTE_SIZE);
	assert.equal(cache.entries[second]!.region, root.region, 'the distant target is part of the comparison region');
	const replacement = new Uint8Array(INSTRUCTION_BYTES); writeABC(replacement, 0, Bc.SUBVV, 4, 4, 1);
	for (const { memory } of machines) memory.writeBytes(DYNAMIC_RAM_BASE + MAPPED_PAGE_BYTE_SIZE, replacement);
	assert.equal(cache.entries[0], null, 'writing the target retires the region that contains it');
	for (const { cpu } of machines) assert.equal(cpu.readFramePc(0), DYNAMIC_RAM_BASE, 'whole loop iterations end at the loop head');
	runFixedOffer(machines[0].cpu, machines[1].cpu, warmup);
	assertPublishedCpuState(machines[0].cpu.captureRuntimeState(), machines[1].cpu.captureRuntimeState());
	assert.ok(cache.entries[0]); assert.equal(cache.entries[second]!.region, cache.entries[0]!.region);
});
