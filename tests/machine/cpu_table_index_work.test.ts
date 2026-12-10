import { INDEX_KEY } from '../../machine/ts/spec/blua32/machine_strings';
import { valueTag, ValueTag, hashCanonicalTableKey, type Value, valuePayload } from '../../machine/ts/spec/blua32/value';
import { frameOnStack } from '../helpers/frame_view';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { RunResult, type CPU } from '../../machine/ts/machine/cpu/cpu';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';

import {
	isNil, valueBuiltinFunction, valueBool, valueFloat, valueInteger, valueNil, valueTable, valueString,
} from '../../machine/ts/machine/cpu/value';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { BuiltinFunctionId } from '../../machine/ts/spec/blua32/builtin';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { LUA_FAULT_REASON_METATABLE_LOOP } from '../../machine/ts/spec/blua32/cop0';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ } from '../helpers/blua32';
import { captureCpuCheckpoint, publishedValue, restoreCpuCheckpoint, compiledEntryAt, runToFrameCount } from '../helpers/cpu_execution';
import { compileCoroutineTest } from '../helpers/coroutine';
import { materializeCpuCompletionValues } from '../helpers/cpu_test_harness';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
const readOpcodes = {
	[OpCode.GETT]: Bc.GETT, [OpCode.GETI]: Bc.GETI, [OpCode.GETFIELD]: Bc.GETFIELD, [OpCode.SELF]: Bc.SELF,
} as const;
type ReadOp = keyof typeof readOpcodes;
const forms = [[OpCode.GETFIELD, 'string'], [OpCode.SELF, 'string'], [OpCode.GETT, 'string'],
	[OpCode.GETI, 'number'], [OpCode.GETT, 'number'], [OpCode.GETT, 'boolean']] as const;

for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
	test(`function __index calls preserve the issuing PC, detached arguments and one-result placement (${backend})`, () => {
		for (const op of [OpCode.GETT, OpCode.GETI, OpCode.GETFIELD, OpCode.SELF] as const) {
			const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
			writeAD(text, 0, Bc.CLOSURE, 10, 0);
			writeAD(text, 1, Bc.MOV, 6, 0);
			writeABC(text, 2, readOpcodes[op], 6, 6, op === OpCode.GETT || op === OpCode.GETI ? 1 : 0);
			writeAD(text, 3, Bc.MOV, 8, 6);
			writeAJ(text, 4, Bc.JMP, 0, -4);
			writeAD(text, 5, Bc.RET, 1, 2);
			const image = linkRawTestSystemBlua32({ text, constants: ['field'], functions: [
				{ firstWord: 0, wordCount: 5, maxStack: 16 },
				{ firstWord: 5, wordCount: 1, numParams: 2, maxStack: 8 },
			], closureRelocations: [{ wordIndex: 0, functionIndex: 1 }] });
			const { cpu } = createTestSystemCpu(image, backend);
			let frame = cpu.rootThread.currentFrame!;
			const base = frame.pc, loop = base + INSTRUCTION_BYTES, read = base + 2 * INSTRUCTION_BYTES;
			const indexKey = INDEX_KEY;
			const key = op === OpCode.GETT ? valueFloat(1) : op === OpCode.GETI ? valueInteger(1) : valueString(cpu.stringPool.intern('field'));
			const table = cpu.createTable(), forwarded = cpu.createTable();
			const meta = cpu.createTable(0, 1), forwardedMeta = cpu.createTable(0, 1);
			cpu.gc.tables.set(table, key, valueBool(false));
			frame.registers.setTable(0, table); frame.registers.set(1, key);
			frame.registers.setInteger(12, 91); frame.top = 13;
			const readCycles = BASE_CYCLES[op];
			cpu.run(BASE_CYCLES[OpCode.CLOSURE]);
			cpu.run((readCycles + 6) * 68);
			if (backend === CpuExecutionBackend.JavaScript)
				assert.ok(compiledEntryAt(frame, loop));
			cpu.gc.tables.setStringKey(meta, indexKey, valueTable(forwarded));
			cpu.gc.tables.setStringKey(forwardedMeta, indexKey, frame.registers.get(10));
			cpu.gc.tables.setMetatableAddress(table, meta); cpu.gc.tables.setMetatableAddress(forwarded, forwardedMeta);
			cpu.gc.tables.set(table, key, valueNil());
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], loop);
			frame.registers.setInteger(8, 57);
			const grant = BASE_CYCLES[OpCode.MOV] + 1;
			assert.equal(cpu.run(grant), RunResult.Yielded);
			assert.equal(grant - cpu.instructionBudgetRemaining, BASE_CYCLES[OpCode.MOV] + readCycles);
			const callback = cpu.rootThread.currentFrame!;
			assert.equal(cpu.rootThread.frameDepth, 2);
			assert.equal(cpu.readFrameCallSitePc(1), read);
			assert.equal(callback.registers.get(0), valueTable(forwarded));
			assert.equal(callback.registers.get(1), key, 'callback gets the original key, not the normalized table key');
			assert.equal(frameOnStack(cpu, cpu.activeThread, 0).registers.get(6), valueTable(table), 'aliased destination has not received its result yet');
			assert.equal(frameOnStack(cpu, cpu.activeThread, 0).registers.getInteger(8), 57);
			if (op === OpCode.SELF) assert.equal(frameOnStack(cpu, cpu.activeThread, 0).registers.get(7), valueTable(table));
			const checkpoint = captureCpuCheckpoint(cpu);
			for (let replay = 0; replay < 2; ++replay) {
				assert.ok(runToFrameCount(cpu, 1, 1));
				assert.equal(1 - cpu.instructionBudgetRemaining, BASE_CYCLES[OpCode.RET]);
				frame = cpu.rootThread.currentFrame!;
				assert.equal(frame.registers.get(6), key);
				assert.equal(frame.registers.getInteger(12), 91);
				assert.equal(frame.top, 13);
				assert.equal(frame.pc, base + 3 * INSTRUCTION_BYTES);
				if (replay === 0) restoreCpuCheckpoint(cpu, checkpoint);
			}
		}
	});

	test(`a directly yielding __index builtin survives coroutine checkpoint and preserves outer results (${backend})`, () => {
		const image = compileCoroutineTest(`
local receiver = setmetatable({}, {})
lookup_target = receiver
local task = coroutine.create(function(a, b)
  local result = receiver.name
  return result, a, b
end)
local ok, actual_receiver, key = coroutine.resume(task, 41, 42)
assert(ok, actual_receiver)
assert(actual_receiver == receiver, 'wrong receiver')
assert(key == 'name', 'wrong key')
waiting_to_resume = true
local completed, result, a, b = coroutine.resume(task, 73, 99)
assert(completed and result == 73 and a == 41 and b == 42)
local nested = setmetatable({}, { __index = xpcall })
local handler = pcall
local function read(case, held)
  local v = case[handler]
  return v, held
end
local v, held = read(nested, 91)
assert(v == false and held == 91)
return true`, 0);
		const { cpu } = createTestSystemCpu(image, backend);
		cpu.installBootPrimitives();
		const targetKey = cpu.stringPool.intern('lookup_target');
		for (let attempts = 0; attempts < 2048 && isNil(cpu.getGlobalByKey(targetKey)); ++attempts) {
			assert.equal(cpu.run(1), RunResult.Yielded);
			assert.equal(cpu.readLuaFaultReasonWord(), 0);
		}
		const target = cpu.getGlobalByKey(targetKey);
		assert.notEqual(valueTag(target), ValueTag.Nil);
		cpu.gc.tables.setStringKey(cpu.gc.tables.metatableAddress(valuePayload(target)), INDEX_KEY,
			valueBuiltinFunction(BuiltinFunctionId.CoroutineYield));
		const waitKey = cpu.stringPool.intern('waiting_to_resume');
		for (let attempts = 0; attempts < 2048 && valueTag(cpu.getGlobalByKey(waitKey)) !== ValueTag.True; ++attempts) {
			assert.equal(cpu.run(1), RunResult.Yielded);
			assert.equal(cpu.readLuaFaultReasonWord(), 0);
		}
		assert.equal(valueTag(cpu.getGlobalByKey(waitKey)), ValueTag.True);
		const saved = captureCpuCheckpoint(cpu);
		let expected: ReturnType<typeof captureCpuCheckpoint>;
		for (let replay = 0; replay < 2; ++replay) {
			assert.equal(cpu.run(20000), RunResult.Halted);
			assert.equal(cpu.readLuaFaultReasonWord(), 0);
			assert.deepEqual(materializeCpuCompletionValues(cpu), [valueBool(true)]);
			const completed = captureCpuCheckpoint(cpu);
			if (replay === 0) {
				expected = completed;
				restoreCpuCheckpoint(cpu, saved);
			} else assert.deepEqual(completed, expected!);
		}
	});
}

function readProgram(op: ReadOp, stringReceiver = false) {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	const start = stringReceiver ? 1 : 0;
	if (stringReceiver) writeABC(text, 0, Bc.CALL, 20, 2, 1);
	writeAD(text, start, Bc.MOV, 6, 0);
	writeABC(text, start + 1, readOpcodes[op], 6, 6, op === OpCode.GETFIELD || op === OpCode.SELF ? 0 : 1);
	writeAD(text, start + 2, Bc.MOV, 8, 6);
	writeAJ(text, start + 3, Bc.JMP, 0, -4);
	writeAD(text, 64, Bc.HALT, 0, 0);
	writeAJ(text, 65, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text, constants: ['field'], functions: [
		{ firstWord: 0, wordCount: start + 4, maxStack: 24 }, { firstWord: 64, wordCount: 2 }], exceptionFunctionIndex: 1 });
	return { image, starts: [start, start + 1, start + 2, start + 3] };
}

for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {

}

function chain(cpu: CPU, root: number, depth: number, key: Value, value: Value): number {
	let current = root;
	for (let i = 1; i < depth; ++i) {
		const next = cpu.createTable(2, 2), meta = cpu.createTable(0, 1);
		cpu.gc.tables.setStringKey(meta, INDEX_KEY, valueTable(next)); cpu.gc.tables.setMetatableAddress(current, meta); current = next;
	}
	cpu.gc.tables.set(current, key, value);
	return current;
}

for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {

}

for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
	test(`an integer store retires at its fixed tariff, including array growth (${backend})`, () => {
		const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
		writeAD(text, 0, Bc.MOV, 6, 0);
		writeABC(text, 1, Bc.SETT, 6, 1, 2);
		writeAD(text, 2, Bc.MOV, 8, 6);
		writeAJ(text, 3, Bc.JMP, 0, -4);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 4, maxStack: 12 }] });
		const { cpu } = createTestSystemCpu(image, backend), frame = cpu.rootThread.currentFrame!, start = frame.pc;
		const r = frame.registers, tables = cpu.gc.tables;
		r.setTable(0, cpu.createTable(1, 0)); r.setInteger(1, 1); r.set(2, valueBool(false)); frame.top = 9;
		cpu.run(2000);
		if (backend === CpuExecutionBackend.JavaScript) assert.ok(compiledEntryAt(frame, start));
		for (const capacity of [1, 8192]) for (const spare of [0, 1]) {
			const table = cpu.createTable(capacity, spare);
			for (let i = 1; i <= capacity; ++i) tables.setInteger(table, i, valueInteger(i));
			r.setTable(0, table); r.set(1, valueFloat(capacity + 1)); r.setInteger(8, 91);
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], start);
			const lap = 2 * BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.SETT] + BASE_CYCLES[OpCode.JMP];
			assert.equal(cpu.run(lap), RunResult.Yielded);
			assert.equal(cpu.instructionBudgetRemaining, 0);
			assert.equal(frame.pc, start);
			assert.equal(valueTag(tables.getInteger(table, capacity + 1)), ValueTag.False);
			assert.equal(r.get(8), valueTable(table));
		}
	});
}
