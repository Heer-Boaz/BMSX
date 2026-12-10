import { valueTag, ValueTag } from '../../machine/ts/spec/blua32/value';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BUILTIN_CYCLES, BuiltinFunctionId } from '../../machine/ts/spec/blua32/builtin';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ } from '../helpers/blua32';
import { valueBool, valueBuiltinFunction } from '../../machine/ts/machine/cpu/value';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';

test('a table copy pays the same fixed call price for sparse and compact backing', () => {
	const text = new Uint8Array(3 * INSTRUCTION_BYTES);
	writeABC(text, 0, Bc.CALL, 0, 2, 2);
	writeAD(text, 1, Bc.HALT, 0, 0);
	writeAJ(text, 2, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 2 }] });
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) for (const reserve of [4, 128]) {
		const { cpu } = createTestSystemCpu(image, backend), source = cpu.createTable(reserve, reserve);
		cpu.gc.tables.setInteger(source, 1, valueBool(false));
		const frame = cpu.rootThread.currentFrame!;
		frame.registers.set(0, valueBuiltinFunction(BuiltinFunctionId.TableCopy)); frame.registers.setTable(1, source); frame.top = 2;
		cpu.luaHeap.setCollectionTarget(cpu.luaHeap.capacity());
		assert.equal(cpu.run(512), RunResult.Halted);
		assert.equal(frame.registers.getTag(0), ValueTag.Table);
		assert.equal(valueTag(cpu.gc.tables.getInteger(frame.registers.getPayload(0), 1)), ValueTag.False);
		assert.equal(512 - cpu.instructionBudgetRemaining, BASE_CYCLES[OpCode.CALL] + BUILTIN_CYCLES[BuiltinFunctionId.TableCopy] + BASE_CYCLES[OpCode.HALT]);
	}
});
