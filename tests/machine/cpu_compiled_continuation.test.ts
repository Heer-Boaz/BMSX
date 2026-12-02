import assert from 'node:assert/strict';
import { test } from 'node:test';
import { valueInteger } from '../../machine/ts/machine/cpu/value';
import { CpuExecutionBackend, CompiledBlockExit } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode, TABLE_FIELD_MISS_CYCLES } from '../../machine/ts/spec/blua32/opcode';
import { DYNAMIC_RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { RAM_CODE_FIXTURE_BYTES, createTestSystemCpu, linkRawTestSystemBlua32 } from '../helpers/blua32';
import { captureCpuCheckpoint, restoreCpuCheckpoint, runFixtureSchedule } from '../helpers/cpu_execution';

for (const operation of [OpCode.NEWT, OpCode.GETI]) test(`same-frame helper continuations survive cross-page target replacement (operation=${operation})`, () => {
	const text = new Uint8Array(INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 1, maxStack: 4 }] }, RAM_CODE_FIXTURE_BYTES);
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	const [generated] = machines;
	const sourcePc = DYNAMIC_RAM_BASE + MAPPED_PAGE_BYTE_SIZE - INSTRUCTION_BYTES;
	const targetPc = sourcePc + INSTRUCTION_BYTES;
	const code = new Uint8Array(3 * INSTRUCTION_BYTES);
	writeInstruction(code, 0, operation, operation === OpCode.NEWT ? 0 : 2, 0, operation === OpCode.NEWT ? 0 : 1);
	writeInstruction(code, 1, OpCode.KSMI, 1, 0, 7);
	writeInstruction(code, 2, OpCode.JMP, 0, 63, 61, 255);
	for (const { cpu, memory } of machines) {
		memory.writeBytes(sourcePc, code);
		if (operation === OpCode.GETI) cpu.rootThread.frameAtDepth(0).registers.setTable(0, cpu.createTable());
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], sourcePc);
	}
	const loopCycles = BASE_CYCLES[operation] + (operation === OpCode.GETI ? TABLE_FIELD_MISS_CYCLES : 0)
		+ BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.JMP];
	for (const { cpu } of machines) {
		assert.equal(cpu.runUntilDepth(0, 80 * loopCycles), RunResult.Yielded);
		assert.equal(cpu.instructionBudgetRemaining, 0);
		assert.equal(cpu.readFramePc(0), sourcePc);
		assert.equal(cpu.readFrameRegister(0, 1), valueInteger(7));
	}
	const owner = generated.cpu.rootThread.frameAtDepth(0).executionImage;
	const lookup = owner.compiledCodeLookup!;
	const sourcePage = lookup.find(sourcePc, 0)!;
	const sourceWord = (sourcePc & (MAPPED_PAGE_BYTE_SIZE - 1)) / INSTRUCTION_BYTES;
	const source = sourcePage.compiledBlocks!.entries[sourceWord]!;
	const successor = lookup.find(targetPc, 0)!.compiledBlocks!.entries[0]!;
	const exit = source.exits.find(exit => exit.exit === (operation === OpCode.NEWT ? CompiledBlockExit.AllocateTable : CompiledBlockExit.ReadInteger))!;
	assert.equal(exit.linkedBlock, successor);
	let lookups = 0;
	const find = lookup.find.bind(lookup);
	lookup.find = (pc, bank) => { ++lookups; return find(pc, bank); };
	for (const grant of [128, 1, 2, 3, 4, 5, 6, 7]) {
		for (const { cpu } of machines) {
			const cycles = 8 * loopCycles;
			assert.deepEqual(runFixtureSchedule(cpu, [grant, cycles - grant]), { result: RunResult.Yielded, consumed: cycles });
			assert.equal(cpu.readFramePc(0), sourcePc);
			assert.equal(cpu.readFrameRegister(0, 1), valueInteger(7));
		}
	}
	assert.equal(lookups, 0, 'warm same-frame helpers do not repeat page/entry lookup');
	writeInstruction(code, 1, OpCode.KSMI, 1, 0, 13);
	for (const { memory } of machines) memory.writeBytes(targetPc, code.subarray(INSTRUCTION_BYTES, 2 * INSTRUCTION_BYTES));
	assert.equal(sourcePage.compiledBlocks!.entries[sourceWord], source, 'unmodified helper source remains compiled');
	assert.equal(exit.linkedBlock, null, 'target retirement withdraws its incoming helper continuation');
	for (const { cpu } of machines) {
		assert.equal(cpu.runUntilDepth(0, 80 * loopCycles), RunResult.Yielded);
		assert.equal(cpu.instructionBudgetRemaining, 0);
		assert.equal(cpu.readFramePc(0), sourcePc);
		assert.equal(cpu.readFrameRegister(0, 1), valueInteger(13));
	}
	assert.notEqual(exit.linkedBlock, successor);
	assert.equal(exit.linkedBlock, lookup.find(targetPc, 0)!.compiledBlocks!.entries[0]);
	for (const { cpu } of machines) {
		const saved = captureCpuCheckpoint(cpu);
		const cycles = 32 * loopCycles;
		const funding = [1, 2, 3, 19, 512, cycles - 537];
		assert.deepEqual(runFixtureSchedule(cpu, funding), { result: RunResult.Yielded, consumed: cycles });
		const expected = captureCpuCheckpoint(cpu);
		restoreCpuCheckpoint(cpu, saved);
		if (cpu === generated.cpu) assert.equal(exit.linkedBlock, null, 'restore withdraws links owned by the old execution image');
		assert.deepEqual(runFixtureSchedule(cpu, funding), { result: RunResult.Yielded, consumed: cycles });
		assert.deepEqual(captureCpuCheckpoint(cpu), expected, 'restore reproduces this backend\'s own published state');
	}
});
