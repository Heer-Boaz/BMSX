import { frameOnStack } from '../helpers/frame_view';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { RunResult, type CPU } from '../../machine/ts/machine/cpu/cpu';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';

import { isNil, valueTag, ValueTag, hashCanonicalTableKey, valueBuiltinFunction, valueBool, valueFloat, valueInteger, valueNil, valueTable, valueString, type Value, valuePayload } from '../../machine/ts/machine/cpu/value';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { BuiltinFunctionId } from '../../machine/ts/spec/blua32/builtin';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { LUA_FAULT_REASON_METATABLE_LOOP } from '../../machine/ts/spec/blua32/cop0';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ } from '../helpers/blua32';
import { captureCpuCheckpoint, publishedValue, restoreCpuCheckpoint, compiledEntryAt } from '../helpers/cpu_execution';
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
			const indexKey = cpu.stringPool.intern('__index');
			const key = op === OpCode.GETT ? valueFloat(1) : op === OpCode.GETI ? valueInteger(1) : valueString(cpu.stringPool.intern('field'));
			const table = cpu.createTable(), forwarded = cpu.createTable();
			const meta = cpu.createTable(0, 1), forwardedMeta = cpu.createTable(0, 1);
			cpu.gc.tables.set(table, key, valueBool(false));
			frame.registers.setTable(0, table); frame.registers.set(1, key);
			frame.registers.setInteger(12, 91); frame.top = 13;
			const readCycles = BASE_CYCLES[op];
			cpu.runUntilDepth(0, BASE_CYCLES[OpCode.CLOSURE]);
			cpu.runUntilDepth(0, (readCycles + 6) * 68);
			if (backend === CpuExecutionBackend.JavaScript)
				assert.ok(compiledEntryAt(frame, loop));
			cpu.gc.tables.setStringKey(meta, indexKey, valueTable(forwarded));
			cpu.gc.tables.setStringKey(forwardedMeta, indexKey, frame.registers.get(10));
			cpu.gc.tables.setMetatableAddress(table, meta); cpu.gc.tables.setMetatableAddress(forwarded, forwardedMeta);
			cpu.gc.tables.set(table, key, valueNil());
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], loop);
			frame.registers.setInteger(8, 57);
			assert.equal(cpu.runUntilDepth(0, 3), RunResult.Yielded);
			assert.equal(3 - cpu.instructionBudgetRemaining, 2 + readCycles);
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
				assert.equal(cpu.runUntilDepth(1, 1), RunResult.Halted);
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
			assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
			assert.equal(cpu.readLuaFaultReasonWord(), 0);
		}
		const target = cpu.getGlobalByKey(targetKey);
		assert.notEqual(valueTag(target), ValueTag.Nil);
		cpu.gc.tables.setStringKey(cpu.gc.tables.metatableAddress(valuePayload(target)), cpu.stringPool.intern('__index'),
			valueBuiltinFunction(BuiltinFunctionId.CoroutineYield));
		const waitKey = cpu.stringPool.intern('waiting_to_resume');
		for (let attempts = 0; attempts < 2048 && valueTag(cpu.getGlobalByKey(waitKey)) !== ValueTag.True; ++attempts) {
			assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
			assert.equal(cpu.readLuaFaultReasonWord(), 0);
		}
		assert.equal(valueTag(cpu.getGlobalByKey(waitKey)), ValueTag.True);
		const saved = captureCpuCheckpoint(cpu);
		let expected: ReturnType<typeof captureCpuCheckpoint>;
		for (let replay = 0; replay < 2; ++replay) {
			assert.equal(cpu.runUntilDepth(0, 20000), RunResult.Halted);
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
	test(`direct __index probes consume the instruction grant for every indexed-read form (${backend})`, () => {
		for (const [op, kind] of forms) for (const inherited of [false, true]) {
			const { image } = readProgram(op), { cpu } = createTestSystemCpu(image, backend);
			const frame = cpu.rootThread.currentFrame!, start = frame.pc;
			const root = cpu.createTable(), meta = cpu.createTable(0, 128), parent = cpu.createTable(2, 1);
			const key = kind === 'string' ? valueString(cpu.stringPool.intern('field')) : kind === 'number' ? valueInteger(1) : valueBool(false);
			const method = valueString(cpu.stringPool.intern('__index'));
			frame.registers.setTable(0, root); frame.registers.set(1, key);
			cpu.gc.tables.setMetatableAddress(root, meta); cpu.gc.tables.set(parent, key, valueBool(false));
			for (let i = 0, n = 0; i < 96; ++i) {
				if (inherited && i === 1) cpu.gc.tables.set(meta, method, valueTable(parent));
				else {
					let other: Value;
					do other = valueInteger(n++); while (((hashCanonicalTableKey(other) ^ hashCanonicalTableKey(method)) & 127) !== 0);
					cpu.gc.tables.set(meta, other, valueInteger(i));
				}
			}
			const total = 2 + BASE_CYCLES[op];
			cpu.runUntilDepth(0, (total + 4) * 68);
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], start);
			frame.registers.setInteger(8, 91);
			assert.equal(cpu.runUntilDepth(0, total + 4), RunResult.Yielded);
			assert.equal(cpu.instructionBudgetRemaining, 0, 'one complete lap pays MOV, field read, MOV and JMP');
			const expected = inherited ? valueBool(false) : valueNil();
			assert.equal(frame.registers.get(6), expected); assert.equal(frame.registers.get(8), expected);
			if (inherited) {
				cpu.gc.tables.set(meta, method, valueTable(root));
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], start);
				cpu.runUntilDepth(0, 3);
				assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_METATABLE_LOOP);
				assert.equal(3 - cpu.instructionBudgetRemaining, 2 + BASE_CYCLES[op]);
			}
		}
	});

	test(`a String lookup keeps its flat semantic price, including after restore (${backend})`, () => {
		for (const op of [OpCode.GETFIELD, OpCode.GETT, OpCode.SELF] as const) {
			const { image, starts } = readProgram(op), { cpu } = createTestSystemCpu(image, backend);
			let frame = cpu.rootThread.currentFrame!;
			const start = frame.pc, root = cpu.createTable(0, 128), key = valueString(cpu.stringPool.intern('field'));
			frame.registers.setTable(0, root); frame.registers.set(1, key);
			let n = 0, placed = 0;
			for (const depth of [64, 65, 96]) {
				while (placed < depth) {
					if (placed === 1) cpu.gc.tables.set(root, key, valueInteger(73));
					else {
						let other: Value;
						do other = valueInteger(n++); while (((hashCanonicalTableKey(other) ^ hashCanonicalTableKey(key)) & 127) !== 0);
						cpu.gc.tables.set(root, other, valueBool(false));
					}
					++placed;
				}
				const charge = 2 + BASE_CYCLES[op];
				cpu.runUntilDepth(0, (charge + 4) * 68);
				if (backend === CpuExecutionBackend.JavaScript)
					assert.ok(compiledEntryAt(frame, start));
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], start);
				const saved = captureCpuCheckpoint(cpu);
				for (const grant of [3, charge, charge + 1]) {
					frame.registers.setInteger(8, 91);
					assert.equal(cpu.runUntilDepth(0, grant), RunResult.Yielded);
					const jumped = frame.pc === start;
					const marker = jumped || frame.pc === start + starts[3] * INSTRUCTION_BYTES;
					assert.ok(marker || frame.pc === start + starts[2] * INSTRUCTION_BYTES);
					assert.ok(marker || grant <= charge);
					assert.equal(cpu.instructionBudgetRemaining, grant - charge - (jumped ? 4 : marker ? 2 : 0));
					assert.equal(frame.registers.get(6), valueInteger(73));
					assert.equal(frame.registers.getInteger(8), marker ? 73 : 91);
					restoreCpuCheckpoint(cpu, saved);
					frame = cpu.rootThread.currentFrame!;
				}
			}
			cpu.gc.tables.set(root, key, valueNil());
			chain(cpu, root, 2, key, valueBool(false));
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], start);
			cpu.runUntilDepth(0, 6 + BASE_CYCLES[op]);
			assert.equal(cpu.instructionBudgetRemaining, 0);
			assert.equal(valueTag(frame.registers.get(8)), ValueTag.False);
		}
	});

}

function chain(cpu: CPU, root: number, depth: number, key: Value, value: Value): number {
	let current = root;
	for (let i = 1; i < depth; ++i) {
		const next = cpu.createTable(2, 2), meta = cpu.createTable(0, 1);
		cpu.gc.tables.setStringKey(meta, cpu.stringPool.intern('__index'), valueTable(next)); cpu.gc.tables.setMetatableAddress(current, meta); current = next;
	}
	cpu.gc.tables.set(current, key, value);
	return current;
}

for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
	test(`inherited reads publish the results of their own admitted group (${backend})`, () => {
		for (const [op, kind] of forms) for (const depth of [1, 2, 3, 5, 32]) {
			const { image, starts } = readProgram(op), { cpu } = createTestSystemCpu(image, backend);
			let frame = cpu.rootThread.currentFrame!;
			const base = frame.pc, loop = base + starts[0] * INSTRUCTION_BYTES;
			const key = kind === 'string' ? valueString(cpu.stringPool.intern('field')) : kind === 'number' ? valueInteger(1) : valueBool(false);
			const root = cpu.createTable(2, 2); cpu.gc.tables.set(root, key, valueBool(false));
			frame.registers.setTable(0, root); frame.registers.set(1, key);
			const ownLoop = 2 + (op === OpCode.SELF ? 17 : op === OpCode.GETI ? 8 : 16) + 2 + 2;
			cpu.runUntilDepth(0, ownLoop * 64);
			if (backend === CpuExecutionBackend.JavaScript) assert.ok(compiledEntryAt(frame, loop));
			cpu.gc.tables.set(root, key, valueNil()); chain(cpu, root, depth, key, valueBool(false));
			if (depth === 1) {
				const meta = cpu.createTable(0, 1); cpu.gc.tables.setStringKey(meta, cpu.stringPool.intern('__index'), valueTable(root)); cpu.gc.tables.setMetatableAddress(root, meta);
			}
			const lookup = (op === OpCode.SELF ? 17 : op === OpCode.GETI ? 8 : 16);
			const charges = [2, lookup, 2, 2], total = charges.reduce((a, b) => a + b, 0);
			const heap = cpu.luaHeap.usedBytes();
			for (let grant = 0; grant <= total; ++grant) {
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], loop);
				frame.registers.setInteger(6, 91); frame.registers.setNil(7); frame.registers.setInteger(8, 57);
				frame.top = 2;
				assert.equal(cpu.runUntilDepth(0, grant), RunResult.Yielded);
				const consumed = grant - cpu.instructionBudgetRemaining;
				let charged = 0, completed = 0;
				while (charged < consumed && completed < charges.length) charged += charges[completed++];
				assert.equal(charged, consumed, `${op}/${kind}/${depth}/${grant}: complete semantic debt`);
				assert.ok(consumed >= grant && (completed > 0) === (grant > 0));
				assert.equal(frame.pc, base + starts[completed === 4 ? 0 : completed] * INSTRUCTION_BYTES);
				if (completed === 2) {
					const readPc = base + starts[1] * INSTRUCTION_BYTES;
					assert.equal(cpu.readCurrentInstructionPc(), readPc);
					assert.equal(cpu.lastPc, readPc, 'the last issuing word owns lastPc');
				}
				assert.equal(publishedValue(frame.registers.get(6)), completed >= 2 ? valueBool(false) : completed === 1 ? valueTable(root) : valueInteger(91));
				assert.equal(publishedValue(frame.registers.get(8)), completed >= 3 ? valueBool(false) : valueInteger(57), 'following marker obeys the inherited-read frontier');
				assert.equal(publishedValue(frame.registers.get(7)), op === OpCode.SELF && completed >= 2 ? valueTable(root) : valueNil());
			}
			assert.equal(cpu.luaHeap.usedBytes(), heap, 'warm/cold hints and repeated reads allocate no guest storage');
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], loop);
			const memory = cpu.memory.captureSaveState(), saved = cpu.captureRuntimeState();
			cpu.runUntilDepth(0, total); const debt = cpu.instructionBudgetRemaining, after = cpu.captureRuntimeState();
			cpu.memory.restoreSaveState(memory); cpu.restoreRuntimeState(saved); cpu.runUntilDepth(0, total);
			frame = cpu.rootThread.currentFrame!;
			assert.equal(cpu.instructionBudgetRemaining, debt);
			assert.ok(isDeepStrictEqual(cpu.captureRuntimeState(), after), 'restore reproduces depth/work without derived slot-cache state');
		}
	});

	test(`cyclic reads fault once without destination or following-instruction commit (${backend})`, () => {
		for (const [op, kind] of forms) {
			const { image, starts } = readProgram(op), { cpu } = createTestSystemCpu(image, backend);
			const frame = cpu.rootThread.currentFrame!, base = frame.pc;
			const key = kind === 'string' ? valueString(cpu.stringPool.intern('field')) : kind === 'number' ? valueInteger(1) : valueBool(false);
			const root = cpu.createTable(2, 2); cpu.gc.tables.set(root, key, valueInteger(73));
			frame.registers.setTable(0, root); frame.registers.set(1, key);
			cpu.runUntilDepth(0, (2 + (op === OpCode.SELF ? 17 : op === OpCode.GETI ? 8 : 16) + 2 + 2) * 64);
			cpu.gc.tables.set(root, key, valueNil());
			const meta = cpu.createTable(0, 1); cpu.gc.tables.setStringKey(meta, cpu.stringPool.intern('__index'), valueTable(root)); cpu.gc.tables.setMetatableAddress(root, meta);
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], base);
			frame.registers.setInteger(8, 57);
			cpu.runUntilDepth(0, 3);
			assert.equal(3 - cpu.instructionBudgetRemaining, 2 + (op === OpCode.SELF ? 17 : op === OpCode.GETI ? 8 : 16));
			assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_METATABLE_LOOP);
			assert.equal(cpu.readEpcWord(), base + starts[1] * INSTRUCTION_BYTES, 'the issuing read owns the fault');
			assert.equal(frameOnStack(cpu, cpu.activeThread, 0).registers.get(6), valueTable(root), 'failed inherited read retains original aliased destination');
			assert.equal(frameOnStack(cpu, cpu.activeThread, 0).registers.getInteger(8), 57);
			if (op === OpCode.SELF) assert.equal(frameOnStack(cpu, cpu.activeThread, 0).registers.get(7), valueTable(root), 'SELF retains its preceding receiver publication');
		}
	});

	test(`String receiver starts at installed index Table and follows live prototype replacement (${backend})`, () => {
		const { image, starts } = readProgram(OpCode.GETFIELD, true), { cpu } = createTestSystemCpu(image, backend);
		const frame = cpu.rootThread.currentFrame!, base = frame.pc, key = valueString(cpu.stringPool.intern('field'));
		const installed = cpu.createTable(0, 2); cpu.gc.tables.set(installed, key, valueInteger(19));
		frame.registers.set(20, valueBuiltinFunction(BuiltinFunctionId.SetStringIndex)); frame.registers.setTable(21, installed);
		frame.registers.set(0, valueString(cpu.stringPool.intern('receiver')));
		cpu.runUntilDepth(0, 7);
		assert.equal(frame.pc, base + INSTRUCTION_BYTES);
		cpu.runUntilDepth(0, 22 * 64);
		cpu.gc.tables.set(installed, key, valueNil()); chain(cpu, installed, 3, key, valueInteger(73));
		const loop = base + starts[0] * INSTRUCTION_BYTES;
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], loop);
		frame.registers.setInteger(8, 57); cpu.runUntilDepth(0, 22);
		assert.equal(cpu.instructionBudgetRemaining, 0);
		assert.equal(frame.registers.getInteger(6), 73); assert.equal(frame.registers.getInteger(8), 73);
		cpu.gc.tables.setStringKey(cpu.gc.tables.metatableAddress(installed), cpu.stringPool.intern('__index'), valueTable(cpu.createTable()));
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], loop);
		cpu.runUntilDepth(0, 22);
		assert.equal(cpu.instructionBudgetRemaining, 0);
		assert.equal(valueTag(frame.registers.get(6)), ValueTag.Nil, 'missing terminal mapping is resolved nil, not a fault');
	});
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
		cpu.runUntilDepth(0, 2000);
		if (backend === CpuExecutionBackend.JavaScript) assert.ok(compiledEntryAt(frame, start));
		for (const capacity of [1, 8192]) for (const spare of [0, 1]) {
			const table = cpu.createTable(capacity, spare);
			for (let i = 1; i <= capacity; ++i) tables.setInteger(table, i, valueInteger(i));
			r.setTable(0, table); r.set(1, valueFloat(capacity + 1)); r.setInteger(8, 91);
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], start);
			const lap = 2 * BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.SETT] + BASE_CYCLES[OpCode.JMP];
			assert.equal(cpu.runUntilDepth(0, lap), RunResult.Yielded);
			assert.equal(cpu.instructionBudgetRemaining, 0);
			assert.equal(frame.pc, start);
			assert.equal(valueTag(tables.getInteger(table, capacity + 1)), ValueTag.False);
			assert.equal(r.get(8), valueTable(table));
		}
	});
}
