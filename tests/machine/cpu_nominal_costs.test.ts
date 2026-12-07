import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { integerConstant } from '../../toolchain/ts/lua/number';
import { type Value, ValueTag, valueInteger, valueFloat, valueTable } from '../../machine/ts/machine/cpu/value';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES, instructionABC, instructionAD, instructionASD, writeInstructionWord } from '../../machine/ts/spec/blua32/instruction_format';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ } from '../helpers/blua32';
import { runFixtureSchedule, compiledEntryAt } from '../helpers/cpu_execution';

import { BC_CYCLES, Bc } from '../../machine/ts/spec/blua32/bytecode';
for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
	test(`nominal work classes pay the full price and deliver the same effects (${backend})`, () => {
		// Literal contract oracle, independent of BASE_CYCLES. The two POWs also
		// force the generated segment's accumulated debit beyond one byte.
		const instructions = [
			[instructionASD(Bc.KSMI, 9, 1), 2],
			[instructionABC(Bc.POWVV, 10, 4, 5), 128], [instructionABC(Bc.POWVV, 11, 4, 5), 128],
			[instructionABC(Bc.MODVV, 12, 6, 7), 34], [instructionAD(Bc.LEN, 13, 8), 3],
			[instructionABC(Bc.GETT, 14, 0, 2), 16], [instructionABC(Bc.GETI, 15, 0, 1), 8], [instructionABC(Bc.GETFIELD, 16, 0, 0), 16],
			[instructionABC(Bc.SETT, 0, 2, 3), 16], [instructionABC(Bc.SETI, 0, 1, 3), 8], [instructionABC(Bc.SETFIELD, 0, 0, 3), 16],
			[instructionABC(Bc.SELF, 17, 0, 0), 17], [instructionABC(Bc.NEWT, 19, 0, 0), 24],
			[instructionAD(Bc.GETSGL, 20, 0), 3], [instructionAD(Bc.SETSGL, 3, 0), 4],
			[instructionAD(Bc.GETGL, 21, 0), 3], [instructionAD(Bc.SETGL, 3, 0), 4],
			[instructionAD(Bc.HALT, 0, 0), 2],
		] as const;
		const text = new Uint8Array((instructions.length + 1) * INSTRUCTION_BYTES);
		for (const [index, [word]] of instructions.entries()) writeInstructionWord(text, index, word);
		writeAJ(text, instructions.length, Bc.JMP, 0, -2);
		const image = linkRawTestSystemBlua32({ text, constants: ['field'], globalNames: ['value'], systemGlobalNames: ['value'],
			functions: [{ firstWord: 0, wordCount: instructions.length + 1, maxStack: 24 }] });
		const { cpu } = createTestSystemCpu(image, backend), frame = cpu.rootThread.currentFrame!, r = frame.registers;
		const base = frame.pc, key = cpu.stringPool.intern('field'), global = cpu.stringPool.intern('value');
		const table = cpu.createTable(1, 1); cpu.gc.tables.setInteger(table, 1, valueInteger(11)); cpu.gc.tables.setStringKey(table, key, valueInteger(17));
		r.setTable(0, table); r.setInteger(1, 1); r.setString(2, key); r.setInteger(3, 23);
		r.setInteger(4, 2); r.setInteger(5, 3); r.setInteger(6, 7); r.setInteger(7, 3); r.setString(8, cpu.stringPool.intern('abc'));
		const total = instructions.reduce((sum, [, cycles]) => sum + cycles, 0);
		for (let visit = 0; visit < 16; ++visit) {
			cpu.clearHaltUntilIrq();
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], base);
			r.clear(13, 9);
			cpu.gc.tables.setInteger(table, 1, valueInteger(11)); cpu.gc.tables.setStringKey(table, key, valueInteger(17));
			cpu.setSystemGlobalByKey(global, valueInteger(31)); cpu.setGlobalByKey(global, valueInteger(37));
			assert.equal(cpu.runUntilDepth(0, 0), RunResult.Yielded);
			assert.equal(frame.pc, base);
			assert.equal(r.getTag(9), ValueTag.Nil);
			assert.deepEqual(runFixtureSchedule(cpu, [1, total - 1]), { result: RunResult.Halted, consumed: total });
			for (const [slot, value] of [[9, valueInteger(1)], [10, valueFloat(8)], [11, valueFloat(8)], [12, valueInteger(1)],
				[13, valueInteger(3)], [14, valueInteger(17)], [15, valueInteger(11)], [16, valueInteger(17)], [17, valueInteger(23)],
				[18, valueTable(table)], [20, valueInteger(31)], [21, valueInteger(37)]]) assert.equal(r.get(slot), value);
			assert.equal(r.getTag(19), ValueTag.Table);
			assert.equal(cpu.gc.tables.getStringKey(table, key), valueInteger(23));
			assert.equal(cpu.gc.tables.getInteger(table, 1), valueInteger(23));
			assert.equal(cpu.getSystemGlobalByKey(global), valueInteger(23));
			assert.equal(cpu.getGlobalByKey(global), valueInteger(23));
		}
		if (backend === CpuExecutionBackend.JavaScript) assert.ok(compiledEntryAt(frame, base));
	});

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
			assert.equal(cpu.runUntilDepth(0, price), RunResult.Halted);
			assert.equal(cpu.instructionBudgetRemaining, 0);
			const values: Value[] = []; cpu.readCompletionValues(values);
			assert.deepEqual(values, [valueInteger(29)]);
		}
	});
}
