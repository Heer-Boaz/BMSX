import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { valueBool, valueInteger, valueNil, valuesEqual } from '../../machine/ts/machine/cpu/value';
import { INSTRUCTION_BYTES, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { createTestSystemCpu, linkRawTestSystemBlua32 } from '../helpers/blua32';
import { materializeCpuCompletionValues, runGuestToHalt } from '../helpers/cpu_test_harness';

// All images execute the same five opcodes. Only argument and result selection differ.
test('CALL, VARARG and RET keep one price across missing, discarded, padded and open tuples', () => {
	const args = [valueInteger(17), valueNil(), valueBool(false), valueInteger(29), valueNil()];
	const price = BASE_CYCLES[OpCode.CLOSURE] + BASE_CYCLES[OpCode.CALL] + BASE_CYCLES[OpCode.VARARG] + 2 * BASE_CYCLES[OpCode.RET];
	for (const [supplied, varargs, wanted, expected] of [
		[1, 0, 0, [valueInteger(17), valueNil()]],
		[5, 0, 0, args],
		[5, 2, 0, args.slice(0, 3)],
		[2, 4, 0, [valueInteger(17), valueNil(), valueNil(), valueNil(), valueNil()]],
		[5, 0, 1, []],
		[5, 0, 3, args.slice(0, 2)],
		[1, 1, 5, [valueInteger(17), valueNil(), valueNil(), valueNil()]],
	] as const) {
		const text = new Uint8Array(6 * INSTRUCTION_BYTES);
		writeInstruction(text, 0, OpCode.WIDE, 0, 0, 0);
		writeInstruction(text, 1, OpCode.CLOSURE, 0, 0, 0);
		writeInstruction(text, 2, OpCode.CALL, 0, supplied + 1, wanted);
		writeInstruction(text, 3, OpCode.RET, 0, 0, 0);
		writeInstruction(text, 4, OpCode.VARARG, 2, varargs, 0);
		writeInstruction(text, 5, OpCode.RET, 0, 0, 0);
		const image = linkRawTestSystemBlua32({ text, functions: [
			{ firstWord: 0, wordCount: 4, maxStack: 8 },
			{ firstWord: 4, wordCount: 2, maxStack: 8, numParams: 2, isVararg: true },
		], closureRelocations: [{ wordIndex: 1, functionIndex: 1 }] });
		for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
			const { cpu } = createTestSystemCpu(image, backend);
			const root = cpu.rootThread.currentFrame!;
			for (let i = 0; i < supplied; ++i) root.registers.set(i + 1, args[i]);
			assert.equal(cpu.runUntilDepth(0, price), RunResult.Halted);
			const result = materializeCpuCompletionValues(cpu);
			assert.equal(result.length, expected.length);
			for (let i = 0; i < result.length; ++i) assert.ok(valuesEqual(result[i], expected[i]));
			assert.equal(cpu.instructionBudgetRemaining, 0);
		}
	}
});

test('RFE retains an escaped handler local at its instruction price', () => {
	const text = new Uint8Array(11 * INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.GETGL, 0, 0, 0); // escaped(0)
	writeInstruction(text, 1, OpCode.K0, 1, 0, 0);
	writeInstruction(text, 2, OpCode.CALL, 0, 2, 2);
	writeInstruction(text, 3, OpCode.RET, 0, 2, 0);
	writeInstruction(text, 4, OpCode.K1, 0, 0, 0); // captured handler local
	writeInstruction(text, 5, OpCode.WIDE, 0, 0, 0);
	writeInstruction(text, 6, OpCode.CLOSURE, 1, 0, 0);
	writeInstruction(text, 7, OpCode.SETGL, 1, 0, 0);
	writeInstruction(text, 8, OpCode.RFE, 0, 0, 0);
	writeInstruction(text, 9, OpCode.GETUP, 0, 0, 0);
	writeInstruction(text, 10, OpCode.RET, 0, 2, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 4, maxStack: 2 },
		{ firstWord: 4, wordCount: 5, maxStack: 2 },
		{ firstWord: 9, wordCount: 2, maxStack: 1, numParams: 1, staticClosure: false, upvalueDescs: [{ inStack: true, index: 0, immutable: false }] },
	], globalNames: ['escaped'], exceptionFunctionIndex: 1, closureRelocations: [{ wordIndex: 6, functionIndex: 2 }] });
	const handlerPrice = BASE_CYCLES[OpCode.K1] + BASE_CYCLES[OpCode.CLOSURE] + 1 /* capture descriptor */
		+ BASE_CYCLES[OpCode.SETGL] + BASE_CYCLES[OpCode.RFE];
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const { cpu } = createTestSystemCpu(image, backend);
		cpu.requestNonMaskableInterrupt();
		assert.ok(cpu.enterPendingInterrupt());
		runGuestToHalt(cpu, handlerPrice, 1);
		assert.equal(cpu.instructionBudgetRemaining, 0);
		runGuestToHalt(cpu, 1000);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(1)]);
	}
});
