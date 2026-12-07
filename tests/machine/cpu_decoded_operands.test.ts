import assert from 'node:assert/strict';
import { test } from 'node:test';
import { numberConstantFromHost } from '../../toolchain/ts/lua/number';
import { valueFloat, valueInteger } from '../../machine/ts/machine/cpu/value';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { BC_CYCLES, Bc } from '../../machine/ts/spec/blua32/bytecode';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { DYNAMIC_RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { RAM_CODE_FIXTURE_BYTES, createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAJ } from '../helpers/blua32';

test('operand kinds are part of the opcode and every eight-bit field reaches its last register or constant', () => {
	const limit = 256;
	for (const instrumented of [false, true]) {
		for (const [bc, b, c] of [[Bc.ADDVK, 255, 255], [Bc.ADDVK, 0, 0], [Bc.ADDKV, 255, 255], [Bc.ADDKV, 0, 0],
			[Bc.ADDVV, 255, 0], [Bc.ADDVV, 0, 255]] as const) {
			const text = new Uint8Array(2 * INSTRUCTION_BYTES);
			writeABC(text, 0, bc, 0, b, c);
			writeAJ(text, 1, Bc.JMP, 0, -2);
			const { cpu } = createTestSystemCpu(linkRawTestSystemBlua32({ text,
				functions: [{ firstWord: 0, wordCount: 2, maxStack: limit }],
				constants: Array.from({ length: limit }, (_, i) => numberConstantFromHost(i + 0.25)),
			}, RAM_CODE_FIXTURE_BYTES));
			if (instrumented) cpu.setExecutionHook(() => false, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
			const registers = cpu.rootThread.frameAtDepth(0).registers;
			for (let i = 0; i < limit; i++) registers.setFloat(i, -(i + 0.75));
			const register = (index: number) => -(index + 0.75), constant = (index: number) => index + 0.25;
			const left = bc === Bc.ADDKV ? constant(b) : register(b);
			const right = bc === Bc.ADDVK ? constant(c) : register(c);
			assert.equal(cpu.runUntilDepth(0, BC_CYCLES[bc]), RunResult.Yielded);
			assert.equal(cpu.instructionBudgetRemaining, 0);
			assert.equal(cpu.readFrameRegister(0, 0), valueFloat(left + right));
		}
	}
});

test('displaced load uses its eight-bit register fields and a word-scaled displacement', () => {
	for (const instrumented of [false, true]) {
		const text = new Uint8Array(2 * INSTRUCTION_BYTES);
		writeABC(text, 0, Bc.LDU32, 255, 255, 255);
		writeAJ(text, 1, Bc.JMP, 0, -2);
		const { cpu, memory } = createTestSystemCpu(linkRawTestSystemBlua32({ text,
			functions: [{ firstWord: 0, wordCount: 2, maxStack: 256 }] }, RAM_CODE_FIXTURE_BYTES));
		if (instrumented) cpu.setExecutionHook(() => false, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		const address = DYNAMIC_RAM_BASE + 0x1000;
		memory.writeMappedU32LE(address, 0x12345678);
		cpu.rootThread.frameAtDepth(0).registers.setInteger(255, address - (255 << 2));
		assert.equal(cpu.runUntilDepth(0, BC_CYCLES[Bc.LDU32]), RunResult.Yielded);
		assert.equal(cpu.instructionBudgetRemaining, 0);
		assert.equal(cpu.readFrameRegister(0, 255), valueInteger(0x12345678));
	}
});

test('counted word store takes its full count from C and its per-word surcharge', () => {
	for (const instrumented of [false, true]) {
		const text = new Uint8Array(2 * INSTRUCTION_BYTES);
		writeABC(text, 0, Bc.STWORDS, 0, 255, 255);
		writeAJ(text, 1, Bc.JMP, 0, -2);
		const { cpu, memory } = createTestSystemCpu(linkRawTestSystemBlua32({ text,
			functions: [{ firstWord: 0, wordCount: 2, maxStack: 256 }] }, RAM_CODE_FIXTURE_BYTES));
		if (instrumented) cpu.setExecutionHook(() => false, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		const address = DYNAMIC_RAM_BASE + 0x4000;
		const registers = cpu.rootThread.frameAtDepth(0).registers;
		for (let i = 1; i < 254; i++) registers.setInteger(i, i);
		registers.setInteger(0, 0x10203040);
		registers.setInteger(254, 0xa1b2c3d4);
		registers.setInteger(255, address);
		assert.equal(cpu.runUntilDepth(0, BC_CYCLES[Bc.STWORDS] + 255), RunResult.Yielded);
		assert.equal(cpu.instructionBudgetRemaining, 0);
		assert.equal(memory.readMappedWord(address), 0x10203040);
		assert.equal(memory.readMappedWord(address + 254 * 4), 0xa1b2c3d4);
		assert.equal(memory.readMappedWord(address + 255 * 4), 0);
	}
});
