import { runGuestToHalt } from '../helpers/cpu_test_harness';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { valueInteger } from '../../machine/ts/machine/cpu/value';

import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { createTestSystemCpu, linkRawTestSystemBlua32, type TestBlua32Image, writeABC, writeAD, writeAJ } from '../helpers/blua32';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
function makePairImage(): TestBlua32Image {
	const code = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(code, 0, Bc.KSMI, 0, 1);
	writeAD(code, 1, Bc.KSMI, 1, 1);
	writeABC(code, 2, Bc.SHLVV, 2, 0, 1);
	writeABC(code, 3, Bc.BXORVV, 3, 2, 1);
	writeABC(code, 4, Bc.ADDVV, 4, 3, 1);
	writeABC(code, 5, Bc.SHLVV, 5, 4, 1);
	writeABC(code, 6, Bc.SHRVV, 6, 5, 1);
	writeABC(code, 7, Bc.BXORVV, 7, 6, 1);
	writeAD(code, 8, Bc.HALT, 0, 0);
	writeAJ(code, 9, Bc.JMP, 0, -2);
	writeAD(code, 10, Bc.RFE, 0, 0);
	return linkRawTestSystemBlua32({
		text: code,
		functions: [
			{ firstWord: 0, wordCount: 10, maxStack: 8 },
			{ firstWord: 10, wordCount: 1 },
		],
		functionIds: ['pairs', 'interrupt_return'],
		startupFunctionIndex: 0,
		irqFunctionIndex: 1,
		exceptionFunctionIndex: 1,
	});
}

test('a funded interpreter pair charges both instructions and stops before the next group without credit', () => {
	const image = makePairImage();
	const { cpu } = createTestSystemCpu(image, CpuExecutionBackend.Interpreter);
	const entryPc = image.image.functions[0].codeAddress;
	const setup = 2 * BASE_CYCLES[OpCode.KSMI];
	assert.equal(cpu.runUntilDepth(0, setup), RunResult.Yielded);
	assert.equal(cpu.readFramePc(0), entryPc + 2 * INSTRUCTION_BYTES);

	assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
	assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.SHL] - BASE_CYCLES[OpCode.BXOR]);
	assert.equal(cpu.readFramePc(0), entryPc + 4 * INSTRUCTION_BYTES);
	assert.equal(cpu.lastPc, entryPc + 3 * INSTRUCTION_BYTES);
	assert.equal(cpu.readFrameRegister(0, 3), valueInteger(3));

	runGuestToHalt(cpu, 100);
	assert.equal(cpu.readFrameRegister(0, 4), valueInteger(4));
	assert.equal(cpu.readFrameRegister(0, 5), valueInteger(8));
	assert.equal(cpu.readFrameRegister(0, 6), valueInteger(4));
	assert.equal(cpu.readFrameRegister(0, 7), valueInteger(5));
});
