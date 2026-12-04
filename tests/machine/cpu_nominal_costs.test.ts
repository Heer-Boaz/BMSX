import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { integerConstant } from '../../toolchain/ts/lua/number';
import { type Value, ValueTag, valueInteger, valueFloat, valueNil, valueTable, valueBool } from '../../machine/ts/machine/cpu/value';
import { MAPPED_PAGE_BYTE_MASK, MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { createTestSystemCpu, linkRawTestSystemBlua32 } from '../helpers/blua32';

for (const backend of [CpuExecutionBackend.Interpreter]) for (const wide of [false, true]) {
	test(`nominal work classes retain every admitted effect, prefix and debt (${backend}, WIDE=${wide})`, () => {
		// Literal contract oracle, independent of BASE_CYCLES. The two POWs also
		// force the generated segment's accumulated debit beyond one byte.
		const instructions = [
			[OpCode.K1, 9, 0, 0, 2], [OpCode.POW, 10, 4, 5, 128], [OpCode.POW, 11, 4, 5, 128],
			[OpCode.MOD, 12, 6, 7, 34], [OpCode.LEN, 13, 8, 0, 3],
			[OpCode.GETT, 14, 0, 2, 16], [OpCode.GETI, 15, 0, 1, 8], [OpCode.GETFIELD, 16, 0, 0, 16],
			[OpCode.SETT, 0, 2, 3, 16], [OpCode.SETI, 0, 1, 3, 8], [OpCode.SETFIELD, 0, 0, 3, 16],
			[OpCode.SELF, 17, 0, 0, 17], [OpCode.NEWT, 19, 0, 0, 24],
			[OpCode.GETSYS, 20, 0, 0, 3], [OpCode.SETSYS, 3, 0, 0, 4],
			[OpCode.GETGL, 21, 0, 0, 3], [OpCode.SETGL, 3, 0, 0, 4],
		] as const;
		const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE), starts: number[] = [];
		let word = 0;
		for (const [op, a, b, c] of instructions) {
			starts.push(word);
			if (wide) writeInstruction(text, word++, OpCode.WIDE, 0, 0, 0);
			writeInstruction(text, word++, op, a, b, c);
		}
		starts.push(word);
		writeInstruction(text, word, OpCode.JMP, 0, 63, (-(word + 1)) & 63, 255);
		const image = linkRawTestSystemBlua32({ text, constants: ['field'], globalNames: ['value'], systemGlobalNames: ['value'],
			functions: [{ firstWord: 0, wordCount: word + 1, maxStack: 24 }] });
		const { cpu } = createTestSystemCpu(image, backend), frame = cpu.rootThread.currentFrame!, r = frame.registers;
		const base = frame.pc, key = cpu.stringPool.intern('field'), global = cpu.stringPool.intern('value');
		const table = cpu.createTable(1, 1); cpu.gc.tables.setInteger(table, 1, valueInteger(11)); cpu.gc.tables.setStringKey(table, key, valueInteger(17));
		r.setTable(0, table); r.setInteger(1, 1); r.setString(2, key); r.setInteger(3, 23);
		r.setInteger(4, 2); r.setInteger(5, 3); r.setInteger(6, 7); r.setInteger(7, 3); r.setString(8, cpu.stringPool.intern('abc'));
		const charges = [...instructions.map(row => row[4]), 2], total = charges.reduce((a, b) => a + b, 0);
		cpu.runUntilDepth(0, total * 32);
		if (backend === CpuExecutionBackend.JavaScript) assert.ok(frame.decodedPage!.compiledBlocks!.entries[(base & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES]);
		for (let grant = 0; grant <= total; ++grant) {
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], base);
			r.clear(13, 9); cpu.gc.tables.setInteger(table, 1, valueInteger(11)); cpu.gc.tables.setStringKey(table, key, valueInteger(17));
			cpu.setSystemGlobalByKey(global, valueInteger(31)); cpu.setGlobalByKey(global, valueInteger(37));
			assert.equal(cpu.runUntilDepth(0, grant), RunResult.Yielded);
			let remaining = grant, completed = 0;
			while (remaining > 0) remaining -= charges[completed++];
			assert.equal(cpu.instructionBudgetRemaining, remaining, `debt at grant ${grant}`);
			assert.equal(frame.pc, base + (completed === charges.length ? 0 : starts[completed]) * INSTRUCTION_BYTES);
			for (const [after, slot, value] of [[1, 9, valueInteger(1)], [2, 10, valueFloat(8)], [3, 11, valueFloat(8)], [4, 12, valueInteger(1)], [5, 13, valueInteger(3)], [6, 14, valueInteger(17)], [7, 15, valueInteger(11)], [8, 16, valueInteger(17)], [12, 17, valueInteger(23)], [14, 20, valueInteger(31)], [16, 21, valueInteger(37)]]) {
				assert.equal(r.get(slot), completed >= after ? value : valueNil(), `R${slot} at grant ${grant}`);
			}
			assert.equal(cpu.gc.tables.getStringKey(table, key), valueInteger(completed >= 9 ? 23 : 17));
			assert.equal(cpu.gc.tables.getInteger(table, 1), valueInteger(completed >= 10 ? 23 : 11));
			assert.equal(r.get(18), completed >= 12 ? valueTable(table) : valueNil());
			assert.equal(r.getTag(19), completed >= 13 ? ValueTag.Table : ValueTag.Nil);
			assert.equal(cpu.getSystemGlobalByKey(global), valueInteger(completed >= 15 ? 23 : 31));
			assert.equal(cpu.getGlobalByKey(global), valueInteger(completed >= 17 ? 23 : 37));
		}
	});

	test(`capturing, updating and returning a local pays the issued instructions (${backend}, WIDE=${wide})`, () => {
		const text = new Uint8Array(16 * INSTRUCTION_BYTES);
		let word = 0, price = 0, relocation = 0;
		const emit = (op: OpCode, a: number, b: number, c: number) => {
			if (wide || op === OpCode.CLOSURE) writeInstruction(text, word++, OpCode.WIDE, 0, 0, 0);
			if (op === OpCode.CLOSURE) relocation = word;
			writeInstruction(text, word++, op, a, b, c);
			price += BASE_CYCLES[op];
		};
		emit(OpCode.LOADK, 4, 0, 0); emit(OpCode.CLOSURE, 0, 0, 0); emit(OpCode.CALL, 0, 1, 1); emit(OpCode.RET, 4, 2, 0);
		const child = word;
		emit(OpCode.GETUP, 1, 0, 0); emit(OpCode.LOADK, 2, 0, 1); emit(OpCode.SETUP, 2, 0, 0); emit(OpCode.RET, 0, 1, 0);
		const image = linkRawTestSystemBlua32({ text, constants: [integerConstant(17), integerConstant(29)], functions: [
			{ firstWord: 0, wordCount: child, maxStack: 5 }, { firstWord: child, wordCount: word - child, maxStack: 3, staticClosure: false,
				upvalueDescs: [{ inStack: true, index: 4, immutable: false }] },
		], closureRelocations: [{ wordIndex: relocation, functionIndex: 1 }] });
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

const changed = [OpCode.GETT, OpCode.GETI, OpCode.GETFIELD, OpCode.SETT, OpCode.SETI, OpCode.SETFIELD, OpCode.SELF,
	OpCode.CALL, OpCode.RET, OpCode.NEWT, OpCode.CLOSURE, OpCode.GETUP, OpCode.SETUP, OpCode.GETSYS, OpCode.GETGL,
	OpCode.SETSYS, OpCode.SETGL, OpCode.LEN, OpCode.MOD, OpCode.POW];
for (const backend of [CpuExecutionBackend.Interpreter]) for (const wide of [false, true]) for (const op of changed) {
	test(`skipping work-class opcode ${op} charges neither body nor WIDE (${backend}, WIDE=${wide})`, () => {
		const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
		writeInstruction(text, 0, OpCode.EQ, 0, 4, 4);
		let word = 1; if (wide || op === OpCode.CLOSURE) writeInstruction(text, word++, OpCode.WIDE, 0, 0, 0);
		const body = word; writeInstruction(text, word++, op, 0, 0, 0);
		const marker = word; writeInstruction(text, word++, OpCode.KTRUE, 7, 0, 0);
		const jump = word; writeInstruction(text, word, OpCode.JMP, 0, 63, (-(word + 1)) & 63, 255); ++word;
		writeInstruction(text, 32, OpCode.RET, 0, 1, 0);
		const image = linkRawTestSystemBlua32({ text, constants: ['field'], globalNames: ['value'], systemGlobalNames: ['value'],
			functions: [{ firstWord: 0, wordCount: word, maxStack: 8 }, { firstWord: 32, wordCount: 1 }],
			closureRelocations: op === OpCode.CLOSURE ? [{ wordIndex: body, functionIndex: 1 }] : [] });
		const { cpu } = createTestSystemCpu(image, backend), frame = cpu.rootThread.currentFrame!, base = frame.pc;
		frame.registers.setInteger(4, 1); cpu.runUntilDepth(0, 96);
		if (backend === CpuExecutionBackend.JavaScript) assert.ok(frame.decodedPage!.compiledBlocks!.entries[(base & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES]);
		for (let grant = 0; grant <= 6; ++grant) {
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], base); frame.registers.setNil(7);
			assert.equal(cpu.runUntilDepth(0, grant), RunResult.Yielded);
			const completed = (grant + 1) >> 1;
			assert.equal(cpu.instructionBudgetRemaining, grant - 2 * completed);
			assert.equal(frame.pc, base + [0, marker, jump, 0][completed] * INSTRUCTION_BYTES);
			assert.equal(frame.registers.get(0), valueNil()); assert.equal(frame.registers.get(7), completed >= 2 ? valueBool(true) : valueNil());
			assert.equal(cpu.getFrameDepth(), 1); assert.equal(cpu.readCauseWord(), 0);
		}
	});
}
