import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { RunResult, type CPU } from '../../machine/ts/machine/cpu/cpu';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { ProtectedField } from '../../machine/ts/machine/cpu/call_state';

import { hashCanonicalTableKey, valueBuiltinFunction, valueBool, valueFloat, valueInteger, valueNil, valueTable, valueString, type Value, valuePayload } from '../../machine/ts/machine/cpu/value';
import { MAPPED_PAGE_BYTE_SIZE, MAPPED_PAGE_BYTE_MASK } from '../../machine/ts/machine/memory/mapped_page';
import { BuiltinFunctionId } from '../../machine/ts/spec/blua32/builtin';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { LUA_FAULT_REASON_METATABLE_LOOP } from '../../machine/ts/spec/blua32/cop0';
import { INSTRUCTION_BYTES, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode, TABLE_FIELD_MISS_CYCLES } from '../../machine/ts/spec/blua32/opcode';
import { createTestSystemCpu, linkRawTestSystemBlua32 } from '../helpers/blua32';
import { captureCpuCheckpoint, restoreCpuCheckpoint } from '../helpers/cpu_execution';
import { compileCoroutineTest } from '../helpers/coroutine';
import { materializeCpuCompletionValues } from '../helpers/cpu_test_harness';

const forms = [[OpCode.GETFIELD, 'string'], [OpCode.SELF, 'string'], [OpCode.GETT, 'string'],
	[OpCode.GETI, 'number'], [OpCode.GETT, 'number'], [OpCode.GETT, 'boolean']] as const;

for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
	test(`function __index calls retain the WIDE frontier, detached arguments and one-result placement (${backend})`, () => {
		for (const op of [OpCode.GETT, OpCode.GETI, OpCode.GETFIELD, OpCode.SELF]) {
			const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
			writeInstruction(text, 0, OpCode.WIDE, 0, 0, 0);
			writeInstruction(text, 1, OpCode.CLOSURE, 10, 0, 0);
			writeInstruction(text, 2, OpCode.MOV, 6, 0, 0);
			writeInstruction(text, 3, OpCode.WIDE, 0, 0, 0);
			writeInstruction(text, 4, op, 6, 6, op === OpCode.GETT || op === OpCode.GETI ? 1 : 0);
			writeInstruction(text, 5, OpCode.MOV, 8, 6, 0);
			writeInstruction(text, 6, OpCode.JMP, 0, 63, 59, 255);
			writeInstruction(text, 7, OpCode.RET, 1, 2, 0);
			const image = linkRawTestSystemBlua32({ text, constants: ['field'], functions: [
				{ firstWord: 0, wordCount: 7, maxStack: 16 },
				{ firstWord: 7, wordCount: 1, numParams: 2, maxStack: 8 },
			], closureRelocations: [{ wordIndex: 1, functionIndex: 1 }] });
			const { cpu } = createTestSystemCpu(image, backend);
			let frame = cpu.rootThread.currentFrame!;
			const base = frame.pc, loop = base + 2 * INSTRUCTION_BYTES, read = base + 3 * INSTRUCTION_BYTES;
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
				assert.ok(frame.decodedPage!.compiledBlocks!.entries[(loop & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES]);
			cpu.gc.tables.setStringKey(meta, indexKey, valueTable(forwarded));
			cpu.gc.tables.setStringKey(forwardedMeta, indexKey, frame.registers.get(10));
			cpu.gc.tables.setMetatableAddress(table, meta); cpu.gc.tables.setMetatableAddress(forwarded, forwardedMeta);
			cpu.gc.tables.set(table, key, valueNil());
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], loop);
			frame.registers.setInteger(8, 57);
			assert.equal(cpu.runUntilDepth(0, 3), RunResult.Yielded);
			assert.equal(3 - cpu.instructionBudgetRemaining, 2 + readCycles + 8 + 2);
			const callback = cpu.rootThread.currentFrame!;
			assert.equal(cpu.rootThread.frameDepth, 2);
			assert.equal(callback.callSitePc, read);
			assert.equal(callback.registers.get(0), valueTable(forwarded));
			assert.equal(callback.registers.get(1), key, 'callback gets the original key, not the normalized table key');
			assert.equal(frame.registers.get(6), valueTable(table), 'aliased destination has not received its result yet');
			assert.equal(frame.registers.getInteger(8), 57);
			if (op === OpCode.SELF) assert.equal(frame.registers.get(7), valueTable(table));
			const checkpoint = captureCpuCheckpoint(cpu);
			for (let replay = 0; replay < 2; ++replay) {
				assert.equal(cpu.runUntilDepth(1, 1), RunResult.Halted);
				assert.equal(1 - cpu.instructionBudgetRemaining, BASE_CYCLES[OpCode.RET] + 1);
				frame = cpu.rootThread.currentFrame!;
				assert.equal(frame.registers.get(6), key);
				assert.equal(frame.registers.getInteger(12), 91);
				assert.equal(frame.top, 13);
				assert.equal(frame.pc, base + 5 * INSTRUCTION_BYTES);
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
		for (let attempts = 0; attempts < 2048 && cpu.getGlobalByKey(targetKey) === valueNil(); ++attempts) {
			assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
			assert.equal(cpu.readLuaFaultReasonWord(), 0);
		}
		const target = cpu.getGlobalByKey(targetKey);
		assert.notEqual(target, valueNil());
		cpu.gc.tables.setStringKey(cpu.gc.tables.metatableAddress(valuePayload(target)), cpu.stringPool.intern('__index'),
			valueBuiltinFunction(BuiltinFunctionId.CoroutineYield));
		const waitKey = cpu.stringPool.intern('waiting_to_resume');
		for (let attempts = 0; attempts < 2048 && cpu.getGlobalByKey(waitKey) !== valueBool(true); ++attempts) {
			assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
			assert.equal(cpu.readLuaFaultReasonWord(), 0);
		}
		assert.equal(cpu.getGlobalByKey(waitKey), valueBool(true));
		const saved = captureCpuCheckpoint(cpu);
		let expected: ReturnType<typeof captureCpuCheckpoint>;
		for (let replay = 0; replay < 2; ++replay) {
			assert.equal(cpu.runUntilDepth(0, 20000), RunResult.Halted);
			assert.equal(cpu.readLuaFaultReasonWord(), 0);
			assert.deepEqual(materializeCpuCompletionValues(cpu), [valueBool(true)]);
			assert.notEqual(cpu.rootThread.protectedWord(0, ProtectedField.Base), 0, 'the outer read returns into a nonzero slot');
			assert.equal(cpu.rootThread.protectedWord(1, ProtectedField.Base), 0, 'the discard-only handler continuation has no receiving slot');
			const completed = captureCpuCheckpoint(cpu);
			if (replay === 0) {
				expected = completed;
				restoreCpuCheckpoint(cpu, saved);
			} else assert.deepEqual(completed, expected!);
		}
	});
}

function readProgram(op: OpCode, wide: boolean, stringReceiver = false) {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE), starts: number[] = [];
	let word = 0;
	if (stringReceiver) writeInstruction(text, word++, OpCode.CALL, 20, 2, 1);
	for (const [code, a, b, c] of [[OpCode.MOV, 6, 0, 0], [op, 6, 6, op === OpCode.GETFIELD || op === OpCode.SELF ? 0 : 1],
		[OpCode.MOV, 8, 6, 0]]) {
		starts.push(word); if (wide) writeInstruction(text, word++, OpCode.WIDE, 0, 0, 0);
		writeInstruction(text, word++, code, a, b, c);
	}
	starts.push(word);
	writeInstruction(text, word, OpCode.JMP, 0, 63, (starts[0] - word - 1) & 63, 255);
	writeInstruction(text, 64, OpCode.HALT, 0, 0, 0);
	const image = linkRawTestSystemBlua32({ text, constants: ['field'], functions: [
		{ firstWord: 0, wordCount: word + 1, maxStack: 24 }, { firstWord: 64, wordCount: 1 }], exceptionFunctionIndex: 1 });
	return { image, starts };
}

for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
	test(`direct __index probes consume the instruction grant for every indexed-read form (${backend})`, () => {
		for (const [op, kind] of forms) for (const inherited of [false, true]) {
			const { image } = readProgram(op, false), { cpu } = createTestSystemCpu(image, backend);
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
			const total = 2 + BASE_CYCLES[op] + TABLE_FIELD_MISS_CYCLES;
			cpu.runUntilDepth(0, (total + 4) * 68);
			for (const grant of [3, total, total + 1]) {
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], start);
				frame.registers.setInteger(8, 91);
				assert.equal(cpu.runUntilDepth(0, grant), RunResult.Yielded);
				const marker = grant > total, expected = inherited ? valueBool(false) : valueNil();
				const suffix = marker ? (backend === CpuExecutionBackend.JavaScript ? 4 : 2) : 0;
				assert.equal(cpu.instructionBudgetRemaining, grant - total - suffix,
					'the fixed miss and the admitted scalar or generated suffix are charged once');
				assert.equal(frame.registers.get(6), expected);
				assert.equal(frame.registers.get(8), marker ? expected : valueInteger(91));
			}
			if (inherited) {
				cpu.gc.tables.set(meta, method, valueTable(root));
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], start);
				cpu.runUntilDepth(0, 3);
				assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_METATABLE_LOOP);
				assert.equal(3 - cpu.instructionBudgetRemaining, 2 + BASE_CYCLES[op] + TABLE_FIELD_MISS_CYCLES);
			}
		}
	});

	test(`a trained String slot keeps its flat semantic price, including after restore (${backend})`, () => {
		for (const op of [OpCode.GETFIELD, OpCode.GETT, OpCode.SELF]) {
			const { image, starts } = readProgram(op, false), { cpu } = createTestSystemCpu(image, backend);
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
					assert.ok(frame.decodedPage!.compiledBlocks!.entries[(start & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES]);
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
			cpu.runUntilDepth(0, 3);
			assert.equal(3 - cpu.instructionBudgetRemaining, 2 + BASE_CYCLES[op] + TABLE_FIELD_MISS_CYCLES);
			assert.equal(frame.registers.get(6), valueBool(false));
		}
	});

	test(`an exhausted String chain pays one fixed miss cost before its successor (${backend})`, () => {
		for (const op of [OpCode.GETFIELD, OpCode.GETT, OpCode.SELF]) {
			const { image } = readProgram(op, false), { cpu } = createTestSystemCpu(image, backend);
			const frame = cpu.rootThread.currentFrame!, start = frame.pc;
			const key = valueString(cpu.stringPool.intern('field')), root = cpu.createTable(0, 8);
			// The receiver and key stay collector roots while the chain is built.
			frame.registers.setTable(0, root); frame.registers.set(1, key); frame.top = 2;
			for (let n = 0, placed = 0; placed < 8; ++n) {
				const candidate = valueString(cpu.stringPool.intern('chain' + n));
				if (((hashCanonicalTableKey(candidate) ^ hashCanonicalTableKey(key)) & 7) === 0)
					cpu.gc.tables.set(root, candidate, valueInteger(++placed));
			}
			const total = 2 + BASE_CYCLES[op] + TABLE_FIELD_MISS_CYCLES;
			cpu.runUntilDepth(0, (total + 4) * 68);
			if (backend === CpuExecutionBackend.JavaScript)
				assert.ok(frame.decodedPage!.compiledBlocks!.entries[(start & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES]);
			for (const grant of [3, total - 1, total, total + 1]) {
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], start);
				frame.registers.setInteger(8, 91);
				assert.equal(cpu.runUntilDepth(0, grant), RunResult.Yielded);
				const marker = grant > total;
				assert.equal(cpu.instructionBudgetRemaining, grant - total - (marker ? 2 : 0));
				assert.equal(frame.registers.get(6), valueNil());
				assert.equal(frame.registers.get(8), marker ? valueNil() : valueInteger(91));
			}
			const meta = cpu.createTable(0, 1);
			cpu.gc.tables.setStringKey(meta, cpu.stringPool.intern('__index'), valueTable(root));
			cpu.gc.tables.setMetatableAddress(root, meta);
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], start);
			cpu.runUntilDepth(0, 3);
			assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_METATABLE_LOOP);
			assert.equal(3 - cpu.instructionBudgetRemaining, total);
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

for (const backend of [CpuExecutionBackend.Interpreter]) for (const wide of [false, true]) {
	test(`semantic inherited visits retain every grant frontier and aliased read (${backend}, WIDE=${wide})`, () => {
		for (const [op, kind] of forms) for (const depth of [1, 2, 3, 5, 32]) {
			const { image, starts } = readProgram(op, wide), { cpu } = createTestSystemCpu(image, backend);
			let frame = cpu.rootThread.currentFrame!;
			const base = frame.pc, loop = base + starts[0] * INSTRUCTION_BYTES;
			const key = kind === 'string' ? valueString(cpu.stringPool.intern('field')) : kind === 'number' ? valueInteger(1) : valueBool(false);
			const root = cpu.createTable(2, 2); cpu.gc.tables.set(root, key, valueBool(false));
			frame.registers.setTable(0, root); frame.registers.set(1, key);
			const ownLoop = 2 + (op === OpCode.SELF ? 17 : op === OpCode.GETI ? 8 : 16) + 2 + 2;
			cpu.runUntilDepth(0, ownLoop * 64);
			if (backend === CpuExecutionBackend.JavaScript) assert.ok(frame.decodedPage!.compiledBlocks!.entries[(loop & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES]);
			cpu.gc.tables.set(root, key, valueNil()); chain(cpu, root, depth, key, valueBool(false));
			if (depth === 1) {
				const meta = cpu.createTable(0, 1); cpu.gc.tables.setStringKey(meta, cpu.stringPool.intern('__index'), valueTable(root)); cpu.gc.tables.setMetatableAddress(root, meta);
			}
			const lookup = (op === OpCode.SELF ? 17 : op === OpCode.GETI ? 8 : 16) + (depth === 1 ? 0 : TABLE_FIELD_MISS_CYCLES);
			const charges = [2, lookup, 2, 2], total = charges.reduce((a, b) => a + b, 0);
			const heap = cpu.luaHeap.usedBytes();
			for (let grant = 0; grant <= total; ++grant) {
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], loop);
				frame.registers.setInteger(6, 91); frame.registers.setNil(7); frame.registers.setInteger(8, 57);
				frame.top = 2;
				assert.equal(cpu.runUntilDepth(0, grant), RunResult.Yielded);
				let remaining = grant, completed = 0;
				while (remaining > 0) remaining -= charges[completed++];
				assert.equal(cpu.instructionBudgetRemaining, remaining, `${op}/${kind}/${depth}/${grant}: complete semantic debt`);
				assert.equal(frame.pc, base + starts[completed === 4 ? 0 : completed] * INSTRUCTION_BYTES);
				const top = completed >= 3 ? 9 : completed === 2 && op === OpCode.SELF ? 8 : completed !== 0 ? 7 : 2;
				assert.equal(frame.top, top, 'the exhausted grant publishes only results written by admitted instructions');
				if (completed === 2) {
					const readPc = base + starts[1] * INSTRUCTION_BYTES;
					assert.equal(cpu.readCurrentInstructionPc(), readPc);
					assert.equal(cpu.lastPc, readPc + (wide ? INSTRUCTION_BYTES : 0), 'the final admitted WIDE body owns lastPc');
				}
				assert.equal(frame.registers.get(6), completed >= 2 ? valueBool(false) : completed === 1 ? valueTable(root) : valueInteger(91));
				assert.equal(frame.registers.get(8), completed >= 3 ? valueBool(false) : valueInteger(57), 'following marker obeys the inherited-read frontier');
				assert.equal(frame.registers.get(7), op === OpCode.SELF && completed >= 2 ? valueTable(root) : valueNil());
			}
			assert.equal(cpu.luaHeap.usedBytes(), heap, 'warm/cold hints and repeated reads allocate no guest storage');
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], loop);
			const memory = cpu.memory.captureSaveState(), saved = cpu.captureRuntimeState();
			cpu.runUntilDepth(0, 3); const debt = cpu.instructionBudgetRemaining, after = cpu.captureRuntimeState();
			cpu.memory.restoreSaveState(memory); cpu.restoreRuntimeState(saved); cpu.runUntilDepth(0, 3);
			frame = cpu.rootThread.currentFrame!;
			assert.equal(cpu.instructionBudgetRemaining, debt);
			assert.ok(isDeepStrictEqual(cpu.captureRuntimeState(), after), 'restore reproduces depth/work without derived slot-cache state');
		}
	});

	test(`attempted32 visits fault once without destination or following-instruction commit (${backend}, WIDE=${wide})`, () => {
		for (const [op, kind] of forms) for (const cyclic of [false, true]) {
			const { image, starts } = readProgram(op, wide), { cpu } = createTestSystemCpu(image, backend);
			const frame = cpu.rootThread.currentFrame!, base = frame.pc;
			const key = kind === 'string' ? valueString(cpu.stringPool.intern('field')) : kind === 'number' ? valueInteger(1) : valueBool(false);
			const root = cpu.createTable(2, 2); cpu.gc.tables.set(root, key, valueInteger(73));
			frame.registers.setTable(0, root); frame.registers.set(1, key);
			cpu.runUntilDepth(0, (2 + (op === OpCode.SELF ? 17 : op === OpCode.GETI ? 8 : 16) + 2 + 2) * 64);
			cpu.gc.tables.set(root, key, valueNil());
			if (cyclic) {
				const meta = cpu.createTable(0, 1); cpu.gc.tables.setStringKey(meta, cpu.stringPool.intern('__index'), valueTable(root)); cpu.gc.tables.setMetatableAddress(root, meta);
			} else chain(cpu, root, 33, key, valueInteger(73));
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], base);
			frame.registers.setInteger(8, 57);
			cpu.runUntilDepth(0, 3);
			assert.equal(3 - cpu.instructionBudgetRemaining, 2 + (op === OpCode.SELF ? 17 : op === OpCode.GETI ? 8 : 16) + TABLE_FIELD_MISS_CYCLES);
			assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_METATABLE_LOOP);
			assert.equal(cpu.readEpcWord(), base + starts[1] * INSTRUCTION_BYTES, 'WIDE fault belongs to prefix start');
			assert.equal(frame.registers.get(6), valueTable(root), 'failed inherited read retains original aliased destination');
			assert.equal(frame.registers.getInteger(8), 57);
			if (op === OpCode.SELF) assert.equal(frame.registers.get(7), valueTable(root), 'SELF retains its preceding receiver publication');
		}
	});

	test(`String receiver starts at installed index Table and follows live prototype replacement (${backend}, WIDE=${wide})`, () => {
		const { image, starts } = readProgram(OpCode.GETFIELD, wide, true), { cpu } = createTestSystemCpu(image, backend);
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
		frame.registers.setInteger(8, 57); cpu.runUntilDepth(0, 3);
		assert.equal(cpu.instructionBudgetRemaining, 3 - 2 - 16 - TABLE_FIELD_MISS_CYCLES);
		assert.equal(frame.registers.getInteger(6), 73); assert.equal(frame.registers.getInteger(8), 57);
		cpu.gc.tables.setStringKey(cpu.gc.tables.metatableAddress(installed), cpu.stringPool.intern('__index'), valueTable(cpu.createTable()));
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], loop);
		cpu.runUntilDepth(0, 3);
		assert.equal(cpu.instructionBudgetRemaining, 3 - 2 - 24);
		assert.equal(frame.registers.get(6), valueNil(), 'missing terminal mapping is resolved nil, not a fault');
	});
}

for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
	test(`an integer store pays for the scanned array, not merely its capacity (${backend})`, () => {
		const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
		writeInstruction(text, 0, OpCode.MOV, 6, 0, 0);
		writeInstruction(text, 1, OpCode.SETT, 6, 1, 2);
		writeInstruction(text, 2, OpCode.MOV, 8, 6, 0);
		writeInstruction(text, 3, OpCode.JMP, 0, 63, 60, 255);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 4, maxStack: 12 }] });
		const { cpu } = createTestSystemCpu(image, backend), frame = cpu.rootThread.currentFrame!, start = frame.pc;
		const r = frame.registers, tables = cpu.gc.tables;
		r.setTable(0, cpu.createTable(1, 0)); r.setInteger(1, 1); r.set(2, valueBool(false)); frame.top = 9;
		cpu.runUntilDepth(0, 2000);
		if (backend === CpuExecutionBackend.JavaScript) assert.ok(frame.decodedPage!.compiledBlocks!.entries[(start & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES]);
		for (const capacity of [64, 65, 68, 69, 8192]) for (const spare of [0, 1]) {
			const table = cpu.createTable(capacity, spare);
			for (let i = 1; i <= capacity; ++i) tables.setInteger(table, i, valueInteger(i));
			r.setTable(0, table); r.set(1, valueFloat(capacity + 1)); r.setInteger(8, 91);
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], start);
			assert.equal(cpu.runUntilDepth(0, 3), RunResult.Yielded);
			assert.equal(3 - cpu.instructionBudgetRemaining, 18 + TABLE_FIELD_MISS_CYCLES + (spare || capacity >= 1024 ? 0 : (capacity - 64 + 3) >>> 2));
			if (capacity === 8192 && !spare) {
				cpu.runUntilDepth(0, (capacity - 64) / 4); assert.ok(cpu.tableRebuild.arrayStorage);
				assert.equal(cpu.tableRebuild.record, table); assert.equal(tables.getInteger(table, capacity + 1), valueNil());
				cpu.runUntilDepth(0, 2 * capacity * 5 / 16); assert.equal(cpu.instructionBudgetRemaining, 0);
			}
			assert.equal(tables.getInteger(table, capacity + 1), valueBool(false));
			assert.equal(r.get(8), valueInteger(91));
		}
	});
}


for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
	test(`field tariff and published state do not depend on cold, trained, stale or restored hints (${backend})`, () => {
		for (const capacity of [8, 128]) {
			const { image } = readProgram(OpCode.GETFIELD, false), { cpu } = createTestSystemCpu(image, backend);
			let frame = cpu.rootThread.currentFrame!;
			const start = frame.pc, table = cpu.createTable(0, capacity), key = cpu.stringPool.intern('field');
			const otherKey = cpu.stringPool.intern('other');
			cpu.gc.tables.setStringKey(table, key, valueBool(false));
			cpu.gc.tables.setStringKey(table, otherKey, valueInteger(91));
			const result = { value: valueNil(), slot: -1 };
			cpu.gc.tables.getStringKeyCached(table, key, -1, result);
			const slot = result.slot;
			cpu.gc.tables.getStringKeyCached(table, otherKey, -1, result);
			const other = result.slot;
			frame.registers.setTable(0, table);
			cpu.runUntilDepth(0, (BASE_CYCLES[OpCode.GETFIELD] + 6) * 68);
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], start);
			const checkpoint = captureCpuCheckpoint(cpu);
			const word = ((start + INSTRUCTION_BYTES) & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
			const bindRead = () => {
				// Restore invalidates decoded instructions as well as their hints.
				// Decode the read before changing the prediction under test.
				cpu.runUntilDepth(0, BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.GETFIELD]);
				cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], start);
				cpu.runUntilDepth(0, BASE_CYCLES[OpCode.MOV]);
				return frame.decodedPage!;
			};
			for (const hint of [-1, slot, other, 0x7fffffff]) {
				restoreCpuCheckpoint(cpu, checkpoint);
				frame = cpu.rootThread.currentFrame!;
				const page = bindRead();
				page.tableCacheSlots[word] = hint;
				assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
				assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.GETFIELD]);
				assert.equal(frame.registers.get(6), valueBool(false));
				assert.equal(page.tableCacheSlots[word], slot, 'only a live own result trains the shared site');
			}
			for (const inherited of [false, true]) {
				restoreCpuCheckpoint(cpu, checkpoint);
				frame = cpu.rootThread.currentFrame!;
				const page = bindRead();
				cpu.gc.tables.setStringKey(table, key, valueNil());
				if (inherited) chain(cpu, table, 2, valueString(key), valueInteger(73));
				page.tableCacheSlots[word] = other;
				cpu.runUntilDepth(0, 1);
				assert.equal(cpu.instructionBudgetRemaining, 1 - BASE_CYCLES[OpCode.GETFIELD] - TABLE_FIELD_MISS_CYCLES);
				assert.equal(frame.registers.get(6), inherited ? valueInteger(73) : valueNil());
				assert.equal(page.tableCacheSlots[word], other, 'absence and inherited results cannot train an own-slot hint');
			}
		}
	});
}
