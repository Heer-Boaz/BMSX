import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BUILTIN_CYCLES, BuiltinFunctionId } from '../../machine/ts/spec/blua32/builtin';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { INSTRUCTION_BYTES, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { MAPPED_PAGE_BYTE_MASK } from '../../machine/ts/machine/memory/mapped_page';
import { createTestSystemCpu, linkRawTestSystemBlua32 } from '../helpers/blua32';
import { valueTag, valueBool, valueBuiltinFunction, ValueTag } from '../../machine/ts/machine/cpu/value';

test('all nominal opcode prices include instruction issue, while WIDE remains free', () => {
	const expected = [
		0, 2, 2, 2, 3, 2, 2, 8,
		2, 2, 8, 2, 3, 2, 16, 16,
		24, 2, 2, 2, 32, 34, 33, 128,
		2, 2, 2, 2, 2, 2, 3, 2,
		2, 3, 2, 2, 2, 2, 2, 2,
		2, 2, 2, 8, 3, 4, 3, 32,
		16, 3, 3, 3, 2, 2, 4, 2,
		3, 4, 8, 8, 16, 16, 17, 2,
	];
	assert.deepEqual([...BASE_CYCLES], expected);
});

for (const backend of [CpuExecutionBackend.Interpreter]) {
	for (const wide of [false, true]) {
		test(`fixed division budgets preserve every admission boundary and debt (${backend}, WIDE=${wide})`, () => {
			const text = new Uint8Array(7 * INSTRUCTION_BYTES);
			const quotient = wide ? 256 : 0, floor = quotient + 1;
			writeInstruction(text, 0, OpCode.MOV, 2, 3, 0);
			let word = 1;
			const divWord = word;
			if (wide) writeInstruction(text, word++, OpCode.WIDE, 1, 0, 0);
			writeInstruction(text, word++, OpCode.DIV, 0, 4, 5);
			const floorWord = word;
			if (wide) writeInstruction(text, word++, OpCode.WIDE, 1, 0, 0);
			writeInstruction(text, word++, OpCode.FLOORDIV, 1, 4, 5);
			const markerWord = word;
			writeInstruction(text, word++, OpCode.KBOOL, 2, 1, 0);
			const jumpWord = word;
			writeInstruction(text, word, OpCode.JMP, 0, 63, (-(word + 1)) & 63, 255);
			++word;
			const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: word, maxStack: quotient + 6 }] });
			const { cpu } = createTestSystemCpu(image, backend);
			const frame = cpu.rootThread.frameAtDepth(0), base = frame.pc;
			frame.registers.setInteger(3, 9); frame.registers.setInteger(4, -7); frame.registers.setInteger(5, 3);
			cpu.runUntilDepth(0, 7100);
			if (backend === CpuExecutionBackend.JavaScript) {
				const page = frame.decodedPage!;
				assert.ok(page.compiledBlocks!.entries[(base & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES], 'the measured loop really has generated code');
			}
			const boundaries = [0, divWord, floorWord, markerWord, jumpWord, 0];
			const charges = [2, 32, 33, 2, 2];
			for (let grant = 0; grant <= 71; ++grant) {
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], base);
				frame.registers.clear(1, quotient); frame.registers.clear(1, floor); frame.registers.clear(1, 2);
				assert.equal(cpu.runUntilDepth(0, grant), RunResult.Yielded);
				let remaining = grant, completed = 0;
				while (remaining > 0) remaining -= charges[completed++];
				assert.equal(cpu.instructionBudgetRemaining, remaining, `full admitted charge including debt at grant ${grant}`);
				assert.equal(frame.pc, base + boundaries[completed] * INSTRUCTION_BYTES, `next instruction at grant ${grant}`);
				assert.equal(frame.registers.getTag(quotient), completed >= 2 ? ValueTag.Float : ValueTag.Nil);
				assert.equal(frame.registers.getTag(floor), completed >= 3 ? ValueTag.Integer : ValueTag.Nil);
				if (completed >= 2) assert.ok(Object.is(frame.registers.getFloat(quotient), Math.fround(-7 / 3)));
				if (completed >= 3) assert.equal(frame.registers.getInteger(floor), -3);
				assert.equal(frame.registers.getTag(2), completed >= 4 ? ValueTag.True : completed >= 1 ? ValueTag.Integer : ValueTag.Nil);
			}
			for (const [left, right, divided, floored] of [[-0, 3, -0, -0], [1, 0, Infinity, Infinity], [0, 0, NaN, NaN], [Infinity, -2, -Infinity, -Infinity]]) {
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], base);
				frame.registers.setFloat(4, left); frame.registers.setFloat(5, right);
				assert.equal(cpu.runUntilDepth(0, 71), RunResult.Yielded);
				assert.equal(cpu.instructionBudgetRemaining, 0);
				assert.equal(frame.pc, base);
				assert.equal(frame.registers.getTag(quotient), ValueTag.Float);
				assert.equal(frame.registers.getTag(floor), ValueTag.Float);
				assert.ok(Object.is(frame.registers.getFloat(quotient), divided));
				assert.ok(Object.is(frame.registers.getFloat(floor), floored));
			}
		});
		test(`skipped division bodies pay no execution budget (${backend}, WIDE=${wide})`, () => {
			const text = new Uint8Array(7 * INSTRUCTION_BYTES);
			let word = 0;
			writeInstruction(text, word++, OpCode.EQ, 0, 4, 4);
			if (wide) writeInstruction(text, word++, OpCode.WIDE, 1, 0, 0);
			writeInstruction(text, word++, OpCode.DIV, 0, 4, 5);
			const second = word;
			writeInstruction(text, word++, OpCode.EQ, 0, 4, 4);
			if (wide) writeInstruction(text, word++, OpCode.WIDE, 1, 0, 0);
			writeInstruction(text, word++, OpCode.FLOORDIV, 1, 4, 5);
			const jump = word;
			writeInstruction(text, word, OpCode.JMP, 0, 63, (-(word + 1)) & 63, 255);
			++word;
			const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: word, maxStack: 258 }] });
			const { cpu } = createTestSystemCpu(image, backend);
			const frame = cpu.rootThread.frameAtDepth(0), base = frame.pc;
			frame.registers.setInteger(4, -7); frame.registers.setInteger(5, 3);
			cpu.runUntilDepth(0, 600);
			if (backend === CpuExecutionBackend.JavaScript) assert.ok(frame.decodedPage!.compiledBlocks!.entries[(base & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES]);
			for (let grant = 0; grant <= 6; ++grant) {
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], base);
				assert.equal(cpu.runUntilDepth(0, grant), RunResult.Yielded);
				const completed = (grant + 1) >> 1;
				assert.equal(cpu.instructionBudgetRemaining, grant - 2 * completed);
				assert.equal(frame.pc, base + [0, second, jump, 0][completed] * INSTRUCTION_BYTES);
				assert.equal(frame.registers.getTag(wide ? 256 : 0), ValueTag.Nil);
				assert.equal(frame.registers.getTag(wide ? 257 : 1), ValueTag.Nil);
			}
		});
	}
}

test('a table copy pays the same fixed call price for sparse and compact backing', () => {
	const text = new Uint8Array(2 * INSTRUCTION_BYTES);
	writeInstruction(text, 0, OpCode.CALL, 0, 2, 2);
	writeInstruction(text, 1, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 2 }] });
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) for (const reserve of [4, 128]) {
		const { cpu } = createTestSystemCpu(image, backend), source = cpu.createTable(reserve, reserve);
		cpu.gc.tables.setInteger(source, 1, valueBool(false));
		const frame = cpu.rootThread.currentFrame!;
		frame.registers.set(0, valueBuiltinFunction(BuiltinFunctionId.TableCopy)); frame.registers.setTable(1, source); frame.top = 2;
		cpu.luaHeap.setCollectionTarget(cpu.luaHeap.capacity());
		assert.equal(cpu.runUntilDepth(0, 512), RunResult.Halted);
		assert.equal(frame.registers.getTag(0), ValueTag.Table);
		assert.equal(valueTag(cpu.gc.tables.getInteger(frame.registers.getPayload(0), 1)), ValueTag.False);
		assert.equal(512 - cpu.instructionBudgetRemaining, BASE_CYCLES[OpCode.CALL] + BUILTIN_CYCLES[BuiltinFunctionId.TableCopy] + BASE_CYCLES[OpCode.HALT]);
	}
});
