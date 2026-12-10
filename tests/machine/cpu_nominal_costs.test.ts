import { type Value, ValueTag } from '../../machine/ts/spec/blua32/value';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { integerConstant } from '../../toolchain/ts/lua/number';
import { valueInteger, valueFloat, valueTable } from '../../machine/ts/machine/cpu/value';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES, instructionABC, instructionAD, instructionASD, writeInstructionWord } from '../../machine/ts/spec/blua32/instruction_format';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ } from '../helpers/blua32';
import { runFixtureSchedule, compiledEntryAt } from '../helpers/cpu_execution';

import { BC_CYCLES, Bc } from '../../machine/ts/spec/blua32/bytecode';
for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {

	test(`capturing, updating and returning a local pays the issued instructions (${backend})`, () => {
		const text = new Uint8Array(9 * INSTRUCTION_BYTES);
		writeAD(text, 0, Bc.LOADK, 4, 0);
		writeAD(text, 1, Bc.CLOSURE, 0, 0);
		writeABC(text, 2, Bc.CALL, 0, 1, 1);
		writeAJ(text, 3, Bc.JMP, 1, 0);
		writeAD(text, 4, Bc.RET, 4, 2);
		writeAD(text, 5, Bc.GETUP, 1, 0);
		writeAD(text, 6, Bc.LOADK, 2, 1);
		writeAD(text, 7, Bc.SETUP, 2, 0);
		writeAD(text, 8, Bc.RET, 0, 1);
		const child = 5, price = 2 * BC_CYCLES[Bc.LOADK] + BC_CYCLES[Bc.CLOSURE]
			+ BC_CYCLES[Bc.CALL] + 2 * BC_CYCLES[Bc.RET] + BC_CYCLES[Bc.JMP]
			+ BC_CYCLES[Bc.GETUP] + BC_CYCLES[Bc.SETUP];
		const image = linkRawTestSystemBlua32({ text, constants: [integerConstant(17), integerConstant(29)], functions: [
			{ firstWord: 0, wordCount: child, maxStack: 5 }, { firstWord: child, wordCount: 4, maxStack: 3, staticClosure: false,
				upvalueDescs: [{ inStack: true, index: 4, immutable: false }] },
		], closureRelocations: [{ wordIndex: 1, functionIndex: 1 }] });
		const { cpu } = createTestSystemCpu(image, backend), closure = cpu.rootThread.currentFrame!.closureAddress;
		for (let i = 0; i < 32; ++i) {
			if (i) cpu.beginCompletionCall(closure);
			assert.equal(cpu.run(price), RunResult.Halted);
			assert.equal(cpu.instructionBudgetRemaining, 0);
			const values: Value[] = []; cpu.readCompletionValues(values);
			assert.deepEqual(values, [valueInteger(29)]);
		}
	});
}
