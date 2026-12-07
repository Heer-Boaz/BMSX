import assert from 'node:assert/strict';
import { test } from 'node:test';
import { valueInteger } from '../../machine/ts/machine/cpu/value';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { DYNAMIC_RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { createTestSystemCpu, installRamFunction, linkRamFunctionHostImage, TEST_RAM_FUNCTION, writeABC, writeAJ, writeASD } from '../helpers/blua32';
import { captureCpuCheckpoint, restoreCpuCheckpoint, runFixtureSchedule, compiledEntryAt, compiledEntryInImage } from '../helpers/cpu_execution';

import { BC_CYCLES, Bc } from '../../machine/ts/spec/blua32/bytecode';
for (const operation of [Bc.NEWT, Bc.GETI]) test(`same-frame helpers continue through rewritten RAM code (operation=${operation})`, () => {
	const image = linkRamFunctionHostImage(4);
	const machines = [createTestSystemCpu(image, CpuExecutionBackend.JavaScript), createTestSystemCpu(image, CpuExecutionBackend.Interpreter)];
	const [generated] = machines;
	const sourcePc = DYNAMIC_RAM_BASE;
	const targetPc = sourcePc + INSTRUCTION_BYTES;
	const code = new Uint8Array(3 * INSTRUCTION_BYTES);
	writeABC(code, 0, operation, operation === Bc.NEWT ? 0 : 2, 0, operation === Bc.NEWT ? 0 : 1);
	writeASD(code, 1, Bc.KSMI, 1, 7);
	writeAJ(code, 2, Bc.JMP, 0, -3);
	for (const { cpu, memory } of machines) {
		installRamFunction(memory, code, 3, { maxStack: 4 });
		if (operation === Bc.GETI) cpu.rootThread.frameAtDepth(0).registers.setTable(0, cpu.createTable());
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, TEST_RAM_FUNCTION, sourcePc);
	}
	const loopCycles = BC_CYCLES[operation]
		+ BC_CYCLES[Bc.KSMI] + BC_CYCLES[Bc.JMP];
	for (const { cpu } of machines) {
		assert.equal(cpu.runUntilDepth(0, 80 * loopCycles), RunResult.Yielded);
		assert.equal(cpu.instructionBudgetRemaining, 0);
		assert.equal(cpu.readFramePc(0), sourcePc);
		assert.equal(cpu.readFrameRegister(0, 1), valueInteger(7));
	}
	const frame = generated.cpu.rootThread.frameAtDepth(0);
	const owner = frame.executionImage;
	assert.ok(compiledEntryAt(frame, sourcePc));
	for (const grant of [8 * loopCycles, 1, 2, 3, 4, 5, 6, 7]) {
		for (const { cpu } of machines) {
			const cycles = 8 * loopCycles;
			assert.deepEqual(runFixtureSchedule(cpu, [grant, cycles - grant]), { result: RunResult.Yielded, consumed: cycles });
			assert.equal(cpu.readFramePc(0), sourcePc);
			assert.equal(cpu.readFrameRegister(0, 1), valueInteger(7));
		}
	}
	writeASD(code, 1, Bc.KSMI, 1, 13);
	for (const { memory } of machines) memory.writeBytes(targetPc, code.subarray(INSTRUCTION_BYTES, 2 * INSTRUCTION_BYTES));
	assert.equal(compiledEntryInImage(owner, targetPc), null, 'the edited word has no stale compiled entry');
	for (const { cpu } of machines) {
		assert.equal(cpu.runUntilDepth(0, 80 * loopCycles), RunResult.Yielded);
		assert.equal(cpu.instructionBudgetRemaining, 0);
		assert.equal(cpu.readFramePc(0), sourcePc);
		assert.equal(cpu.readFrameRegister(0, 1), valueInteger(13));
	}
	for (const { cpu } of machines) {
		const saved = captureCpuCheckpoint(cpu);
		const cycles = 32 * loopCycles;
		const funding = [1, 2, 3, 19, 8 * loopCycles, cycles - 25 - 8 * loopCycles];
		assert.deepEqual(runFixtureSchedule(cpu, funding), { result: RunResult.Yielded, consumed: cycles });
		const expected = captureCpuCheckpoint(cpu);
		restoreCpuCheckpoint(cpu, saved);
		if (cpu === generated.cpu) assert.equal(compiledEntryInImage(owner, sourcePc), null, 'restore withdraws the old execution image');
		assert.deepEqual(runFixtureSchedule(cpu, funding), { result: RunResult.Yielded, consumed: cycles });
		assert.deepEqual(captureCpuCheckpoint(cpu), expected, 'restore reproduces this backend\'s own published state');
	}
});
