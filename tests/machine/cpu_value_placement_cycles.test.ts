import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { valueBool, valueInteger, valueNil, valuesEqual } from '../../machine/ts/machine/cpu/value';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD } from '../helpers/blua32';
import { materializeCpuCompletionValues, runGuestToHalt } from '../helpers/cpu_test_harness';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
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
		const text = new Uint8Array(5 * INSTRUCTION_BYTES);
		writeAD(text, 0, Bc.CLOSURE, 0, 0);
		writeABC(text, 1, Bc.CALL, 0, supplied + 1, wanted);
		// An open RET consumes MULTRES, so it is only well formed after an open
		// producer. A fixed CALL/VARARG is followed by a RET with an explicit count.
		writeAD(text, 2, Bc.RET, 0, wanted);
		writeAD(text, 3, Bc.VARARG, 2, varargs);
		writeAD(text, 4, Bc.RET, 0, varargs === 0 ? 0 : varargs + 2);
		const image = linkRawTestSystemBlua32({ text, functions: [
			{ firstWord: 0, wordCount: 3, maxStack: 8 },
			{ firstWord: 3, wordCount: 2, maxStack: 8, numParams: 2, isVararg: true },
		], closureRelocations: [{ wordIndex: 0, functionIndex: 1 }] });
		for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
			const { cpu } = createTestSystemCpu(image, backend);
			const root = cpu.rootThread.currentFrame!;
			for (let i = 0; i < supplied; ++i) root.registers.set(i + 1, args[i]);
			assert.equal(cpu.run(price), RunResult.Halted);
			const result = materializeCpuCompletionValues(cpu);
			assert.equal(result.length, expected.length);
			for (let i = 0; i < result.length; ++i) assert.ok(valuesEqual(result[i], expected[i]));
			assert.equal(cpu.instructionBudgetRemaining, 0);
		}
	}
});

test('RFE retains an escaped handler local at its instruction price', () => {
	const text = new Uint8Array(10 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.GETGL, 0, 0); // escaped(0)
	writeAD(text, 1, Bc.KSMI, 1, 0);
	writeABC(text, 2, Bc.CALL, 0, 2, 2);
	writeAD(text, 3, Bc.RET, 0, 2);
	writeAD(text, 4, Bc.KSMI, 0, 1); // captured handler local
	writeAD(text, 5, Bc.CLOSURE, 1, 0);
	writeAD(text, 6, Bc.SETGL, 1, 0);
	writeAD(text, 7, Bc.RFE, 0, 0);
	writeAD(text, 8, Bc.GETUP, 0, 0);
	writeAD(text, 9, Bc.RET, 0, 2);
	const image = linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 4, maxStack: 2 },
		{ firstWord: 4, wordCount: 4, maxStack: 2 },
		{ firstWord: 8, wordCount: 2, maxStack: 1, numParams: 1, staticClosure: false, upvalueDescs: [{ inStack: true, index: 0, immutable: false }] },
	], globalNames: ['escaped'], exceptionFunctionIndex: 1, closureRelocations: [{ wordIndex: 5, functionIndex: 2 }] });
	const handlerPrice = BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.CLOSURE]
		+ BASE_CYCLES[OpCode.SETGL] + BASE_CYCLES[OpCode.RFE];
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const { cpu } = createTestSystemCpu(image, backend);
		cpu.requestNonMaskableInterrupt();
		assert.ok(cpu.enterPendingInterrupt());
		assert.equal(cpu.run(handlerPrice), RunResult.Yielded, 'the grant ends with the handler\'s RFE');
		assert.equal(cpu.instructionBudgetRemaining, 0);
		assert.equal(cpu.getFrameDepth(), 1);
		runGuestToHalt(cpu, 1000);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(1)]);
	}
});
