import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { assertPublishedCpuState, compiledEntryInImage, runFixedOffer, runFixtureSchedule } from '../helpers/cpu_execution';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { COMPILED_BLOCK_THRESHOLD, CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import * as ClosureRecord from '../../machine/ts/machine/cpu/closure';
import * as Upvalue from '../../machine/ts/machine/cpu/upvalue';
import { integerConstant, numberConstantFromHost } from '../../toolchain/ts/lua/number';
import { asClosure, valueBool, valueFloat, valueFloatBits, valueInteger, valueNil, valuePayload, ValueTag, valueString, valueTable } from '../../machine/ts/machine/cpu/value';
import { GC_COLOR_OFFSET, GC_OBJECT_PREFIX } from '../../machine/ts/machine/cpu/gc_object';
import { GcPhase } from '../../machine/ts/machine/cpu/gc_heap';
import { MAPPED_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/mapped_page';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES, instructionABC, instructionAD, instructionOp, writeInstructionWord } from '../../machine/ts/spec/blua32/instruction_format';
import { CPU_CAUSE_CODE_TRAP, LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../machine/ts/spec/blua32/cop0';
import { BASE_CYCLES, OpCode } from '../../machine/ts/spec/blua32/opcode';
import { createTestSystemCpu, linkRawTestSystemBlua32, linkTestSystemBlua32, writeABC, writeAD, writeAJ, writeASD } from '../helpers/blua32';
import { compileLuaSource, materializeCpuCompletionValues, runCompletionClosure, runGuestToHalt } from '../helpers/cpu_test_harness';

import { BC_CYCLES, Bc } from '../../machine/ts/spec/blua32/bytecode';
for (const [description, fixture, expected] of [
	['one closure prototype can write a live local and then a different, closed variable', 'lua_open_capture_binding', 140328],
	['several calls at the same depth keep separate captures even when the last callee changes each lap', 'lua_loop_closure_calls', 229056],
] as const) test(description, () => {
	const source = readFileSync(`tests/fixtures/${fixture}.lua`, 'utf8');
	const image = linkTestSystemBlua32(compileLuaSource(source, fixture, 3));
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const { cpu } = createTestSystemCpu(image, backend);
		runGuestToHalt(cpu, 100000);
		const entry = asClosure(materializeCpuCompletionValues(cpu)[0], cpu.gc);
		for (let n = 0; n < 8; ++n) {
			runCompletionClosure(cpu, entry, []);
			assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(expected)]);
		}
	}
});

test('a local declaration keeps its initializers and nils only the missing suffix on every entry', () => {
	const source = `
return function(seed)
 local sum = 0
 for i = 1, 120 do
  local a,b,c,d,e,f = i, seed, false
  if d ~= nil or e ~= nil or f ~= nil or c ~= false then return -1 end
  d,e,f = a,b,1
  sum = sum + d+e+f
 end
 return sum
end`;
	for (const opt of [0, 3] as const) {
		const image = linkTestSystemBlua32(compileLuaSource(source, 'local-suffix', opt));
		for (const mode of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
			const { cpu } = createTestSystemCpu(image, mode);
			runGuestToHalt(cpu, 100000);
			const closure = asClosure(materializeCpuCompletionValues(cpu)[0], cpu.gc);
			runCompletionClosure(cpu, closure, [valueInteger(7)]);
			assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(8220)]);
		}
	}
});

test('compiled globals use the live banks across growth, keep namespaces distinct and preserve raw value kinds', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.GETGL, 0, 0);
	writeAD(text, 1, Bc.SETSGL, 0, 1);
	writeAD(text, 2, Bc.GETSGL, 1, 0);
	writeAD(text, 3, Bc.SETGL, 1, 1);
	writeAD(text, 4, Bc.KSMI, 2, 1);
	writeAD(text, 5, Bc.SETGL, 2, 2);
	writeAD(text, 6, Bc.SETSGL, 12, 2);
	writeAJ(text, 7, Bc.JMP, 0, -8);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 8, maxStack: 16 }],
		globalNames: ['shared', 'copied', 'numeric'], systemGlobalNames: ['shared', 'copied', 'numeric'] });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	const loopCycles = 2 * BASE_CYCLES[OpCode.GETGL] + 4 * BASE_CYCLES[OpCode.SETGL] + BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.JMP];
	runFixedOffer(js, ref, 50 * loopCycles);
	const frame = js.rootThread.frameAtDepth(0), page = frame.code!;
	const entry = 0;
	const block = page.compiledBlocks!.entries[entry]!;
	assert.equal(block.sourceWords, 8);
	for (const cpu of [js, ref]) for (let i = 0; i < 257; ++i) {
		cpu.setGlobalByKey(cpu.stringPool.intern(`grown-${i}`), valueInteger(i));
	}
	for (const value of [valueNil(), valueBool(false), valueBool(true), valueInteger(-1), valueFloat(-0), valueFloatBits(0xffa12345), valueFloat(Infinity), 'text'] as const) {
		for (const cpu of [js, ref]) {
			const r = cpu.rootThread.frameAtDepth(0).registers;
			r.set(12, value === 'text' ? valueString(cpu.stringPool.intern(value)) : value);
			cpu.setGlobalByKey(cpu.stringPool.intern('shared'), r.get(12));
			cpu.setSystemGlobalByKey(cpu.stringPool.intern('shared'), valueInteger(73));
		}
		runFixedOffer(js, ref, loopCycles);
		assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
		assert.equal(js.getSystemGlobalByKey(js.stringPool.find('copied')!), frame.registers.get(12));
		assert.equal(js.getGlobalByKey(js.stringPool.find('copied')!), valueInteger(73));
		assert.equal(frame.top, 3, 'global stores do not extend top to the source register');
	}
	for (const cpu of [js, ref]) {
		const r = cpu.rootThread.frameAtDepth(0).registers;
		r.setTable(12, cpu.createTable(0, 0));
		cpu.setGlobalByKey(cpu.stringPool.intern('shared'), r.get(12));
	}
	runFixedOffer(js, ref, loopCycles);
	assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
	assert.equal(js.getSystemGlobalByKey(js.stringPool.find('copied')!), frame.registers.get(12));
	assert.ok(page.compiledBlocks!.entries[entry] === block, 'growing the bank does not retire or strand the compiled consumer');
	const saved = js.captureRuntimeState();
	js.restoreRuntimeState(saved);
	assert.deepEqual(js.captureRuntimeState(), saved, 'retained bank capacity is not serialized as extra globals');
});

for (const [phaseName, phase] of [['Mark', GcPhase.Mark], ['MarkAgain', GcPhase.MarkAgain]] as const)
test(`writes to both global banks retain generated execution in ${phaseName} and preserve descendants`, () => {
	const text = new Uint8Array(5 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.SETGL, 0, 0);
	writeAD(text, 1, Bc.SETSGL, 1, 0);
	writeAD(text, 2, Bc.LOADNIL, 0, 2);
	writeAD(text, 3, Bc.KSMI, 2, 1);
	writeAJ(text, 4, Bc.JMP, 0, -5);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 5, maxStack: 8 }],
		globalNames: ['cart-slot'], systemGlobalNames: ['system-slot'] });
	const { cpu } = createTestSystemCpu(image, CpuExecutionBackend.JavaScript), gc = cpu.gc;
	const loopCycles = 2 * BASE_CYCLES[OpCode.SETGL] + BASE_CYCLES[OpCode.LOADNIL]
		+ BASE_CYCLES[OpCode.KSMI] + BASE_CYCLES[OpCode.JMP];
	cpu.runUntilDepth(0, 50 * loopCycles);
	const frame = cpu.rootThread.frameAtDepth(0), page = frame.code!;
	const pc = image.image.functions[0].codeAddress, offset = 0;
	const block = page.compiledBlocks!.entries[offset]!;
	const cart = cpu.createTable(1, 0), system = cpu.createTable(1, 0), descendant = cpu.createTable(1, 0);
	gc.tables.setInteger(descendant, 1, valueInteger(73));
	gc.tables.setInteger(cart, 1, valueTable(descendant));
	gc.tables.setInteger(system, 1, valueTable(descendant));
	do { gc.step(valueNil(), valueNil(), valueNil(), 0, false, 1); } while (gc.active() && gc.phase() !== phase);
	assert.equal(gc.phase(), phase);
	assert.equal(gc.isAlive(cart), false);
	assert.equal(gc.isAlive(system), false);
	assert.equal(gc.isAlive(descendant), false);
	frame.registers.setTable(0, cart); frame.registers.setTable(1, system);
	let generatedCalls = 0;
	const execute = block.region.execute;
	Object.defineProperty(block.region, 'execute', { value: (...args: Parameters<typeof execute>) => {
		++generatedCalls;
		return execute(...args);
	} });
	cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], pc);
	cpu.runUntilDepth(0, loopCycles);
	assert.ok(generatedCalls > 0, 'marking admits generated stores with their root barriers');
	assert.equal(frame.pc, pc);
	assert.equal(cpu.instructionBudgetRemaining, 0);
	assert.equal(frame.registers.getTag(0), ValueTag.Nil);
	assert.equal(frame.registers.getTag(1), ValueTag.Nil);
	assert.equal(frame.registers.get(2), valueInteger(1));
	gc.collect();
	const left = cpu.getGlobalByKey(cpu.stringPool.find('cart-slot')!), right = cpu.getSystemGlobalByKey(cpu.stringPool.find('system-slot')!);
	assert.notEqual(left, right);
	const kept = gc.tables.getInteger(valuePayload(left), 1);
	assert.equal(gc.tables.getInteger(valuePayload(right), 1), kept);
	assert.notEqual(gc.tableRecordAddress(valuePayload(kept)), 0);
	assert.equal(gc.tables.getInteger(valuePayload(kept), 1), valueInteger(73));
});

for (const alias of [false, true]) test(`compiled LOADNIL and LOADKR preserve kinds and raw register indexing (alias=${alias})`, () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE), destination = alias ? 2 : 0;
	writeAD(text, 0, Bc.KSMI, 8, 1);
	writeAD(text, 1, Bc.KSMI, 9, 1);
	writeAD(text, 2, Bc.LOADNIL, 8, 2);
	writeAD(text, 3, Bc.LOADNIL, 15, 0);
	writeAD(text, 4, Bc.LOADKR, destination, 2);
	writeAD(text, 5, Bc.MOV, 3, destination);
	writeAD(text, 6, Bc.HALT, 0, 0);
	writeAJ(text, 7, Bc.JMP, 0, -2);
	const constants = [null, false, true, 'literal', numberConstantFromHost(-0), numberConstantFromHost(NaN), numberConstantFromHost(Infinity), integerConstant(7)];
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 8, maxStack: 16 }], constants });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	for (const cpu of [js, ref]) for (let visit = 0; visit < 24; ++visit) {
		cpu.clearHaltUntilIrq();
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], image.image.functions[0].codeAddress);
		cpu.rootThread.frameAtDepth(0).registers.setInteger(2, 7);
		assert.equal(cpu.runUntilDepth(0, 100), RunResult.Halted);
	}
	const frame = js.rootThread.frameAtDepth(0), page = frame.code!;
	const entry = 0;
	assert.equal(page.compiledBlocks!.entries[entry]!.sourceWords, 7);
	const expected = [valueNil(), valueBool(false), valueBool(true), valueString(js.stringPool.find('literal')!),
		valueFloat(-0), valueFloat(NaN), valueFloat(Infinity), valueInteger(7)];
	for (const [input, index] of [
		[valueInteger(0), 0], [valueFloat(1.9), 1], [valueFloat(2.9), 2], [valueInteger(3), 3],
		[valueInteger(4), 4], [valueInteger(5), 5], [valueInteger(6), 6], [valueInteger(7), 7],
		[valueFloat(4294967296), 0], [valueFloat(-0), 0],
	] as const) {
		for (const cpu of [js, ref]) {
			cpu.clearHaltUntilIrq();
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], image.image.functions[0].codeAddress);
			cpu.rootThread.frameAtDepth(0).registers.set(2, input);
		}
		assert.equal(runFixedOffer(js, ref, 100), RunResult.Halted);
		assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
		for (const cpu of [js, ref]) {
			const active = cpu.rootThread.frameAtDepth(0);
			assert.equal(active.registers.get(3), expected[index]);
			assert.equal(active.registers.getTag(8), ValueTag.Nil);
			assert.equal(active.registers.getTag(9), ValueTag.Nil);
			assert.equal(active.top, 10, 'zero-count nil fill does not extend top');
		}
	}
});

test('a hot LOADKR fault publishes its prefix before trapping without writing the destination', () => {
	for (const bad of [valueInteger(8), valueInteger(-1), valueFloat(Infinity), valueFloat(-Infinity), valueFloatBits(0xffa12345), valueNil()]) {
		const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
		writeAD(text, 0, Bc.KSMI, 7, 1);
		writeAD(text, 1, Bc.LOADKR, 10, 11);
		writeAJ(text, 2, Bc.JMP, 0, -3);
		const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 12 }], constants: [integerConstant(11)] });
		const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
		for (const cpu of [js, ref]) { cpu.rootThread.frameAtDepth(0).registers.setInteger(11, 0); cpu.runUntilDepth(0, 300); }
		const frame = js.rootThread.frameAtDepth(0), page = frame.code!;
		const entry = 0;
		assert.ok(page.compiledBlocks!.entries[entry]);
		for (const cpu of [js, ref]) {
			cpu.rootThread.frameAtDepth(0).registers.setInteger(10, 73);
			cpu.rootThread.frameAtDepth(0).registers.set(11, bad);
			cpu.rootThread.frameAtDepth(0).top = 0;
		}
		runFixedOffer(js, ref, 3);
		assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
		assert.equal(js.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
		assert.equal(js.readEpcWord(), image.image.functions[0].codeAddress + INSTRUCTION_BYTES);
		assert.equal(frame.registers.get(10), valueInteger(73));
		assert.equal(frame.top, 8, 'the trapping load did not extend top');
	}
});

test('bad encoded operands trap at the issuing word without debiting a successor', () => {
	const cases = [
		instructionAD(Bc.LOADK, 0, 1),
		instructionAD(Bc.GETSGL, 0, 0),
		instructionABC(Bc.GETFIELD, 0, 1, 0),
		instructionABC(Bc.DIVKV, 0, 1, 1),
		instructionABC(Bc.LDF64, 3, 0, 0),
	];
	for (const word of cases) for (const observed of [false, true]) {
		const text = new Uint8Array(4 * INSTRUCTION_BYTES);
		writeInstructionWord(text, 0, word);
		writeAD(text, 1, Bc.RET, 0, 1);
		writeAD(text, 2, Bc.HALT, 0, 0);
		writeAJ(text, 3, Bc.JMP, 0, -2);
		const image = linkRawTestSystemBlua32({ text, constants: [integerConstant(11)], functions: [
			{ firstWord: 0, wordCount: 2, maxStack: 3 }, { firstWord: 2, wordCount: 2 },
		], exceptionFunctionIndex: 1 });
		const { cpu } = createTestSystemCpu(image);
		const frame = cpu.rootThread.frameAtDepth(0), pc = frame.pc;
		frame.registers.setInteger(0, 73);
		let visits = 0;
		if (observed) cpu.setInstructionObserver({
			points: [new Set([pc]), new Set(), new Set()],
			observe: () => { ++visits; },
		});
		assert.equal(cpu.runUntilDepth(0, 1), RunResult.Yielded);
		assert.equal(cpu.instructionBudgetRemaining, 1 - BC_CYCLES[instructionOp(word)]);
		assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_TRAP);
		assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
		assert.equal(cpu.readEpcWord(), pc);
		assert.equal(frame.registers.get(0), valueInteger(73));
		assert.equal(visits, observed ? 1 : 0);
	}
});

test('compiled comparison skips an invalid operand without executing it', () => {
	const text = new Uint8Array(5 * INSTRUCTION_BYTES);
	writeABC(text, 0, Bc.NEVV, 0, 0, 1);
	writeAD(text, 1, Bc.LOADK, 2, 1);
	writeAJ(text, 2, Bc.JMP, 0, -3);
	writeAD(text, 3, Bc.HALT, 0, 0);
	writeAJ(text, 4, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text, constants: [integerConstant(11)],
		functions: [{ firstWord: 0, wordCount: 3, maxStack: 3 }, { firstWord: 3, wordCount: 2 }], exceptionFunctionIndex: 1 });
	const pc = image.image.functions[0].codeAddress;
	const loopCycles = BC_CYCLES[Bc.NEVV] + BC_CYCLES[Bc.JMP];
	for (const backend of [CpuExecutionBackend.JavaScript, CpuExecutionBackend.Interpreter]) {
		const { cpu } = createTestSystemCpu(image, backend);
		const frame = cpu.rootThread.frameAtDepth(0);
		frame.registers.setInteger(0, 9);
		frame.registers.setInteger(1, 9);
		frame.registers.setInteger(2, 73);
		assert.equal(cpu.runUntilDepth(0, 50 * loopCycles), RunResult.Yielded);
		assert.equal(cpu.instructionBudgetRemaining, 0);
		assert.equal(cpu.readCauseWord(), 0);
		assert.equal(cpu.readFramePc(0), pc);
		if (backend === CpuExecutionBackend.JavaScript) assert.ok(compiledEntryInImage(frame.executionImage, pc));
		frame.registers.setInteger(1, 10);
		assert.equal(cpu.runUntilDepth(0, BC_CYCLES[Bc.NEVV] + BC_CYCLES[Bc.LOADK]), RunResult.Yielded);
		assert.equal(cpu.readEpcWord(), pc + INSTRUCTION_BYTES);
		assert.equal(cpu.readLuaFaultReasonWord(), LUA_FAULT_REASON_INVALID_ARGUMENT);
		assert.equal(frame.registers.get(2), valueInteger(73));
	}
});

test('two descriptors for one local share assignments after the defining frame returns', () => {
	const text = new Uint8Array(8 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.CLOSURE, 2, 0);
	writeAJ(text, 1, Bc.JMP, 1, 0);
	writeAD(text, 2, Bc.RET, 2, 2);
	writeAD(text, 3, Bc.GETUP, 0, 2);
	writeAD(text, 4, Bc.SETUP, 0, 0);
	writeAD(text, 5, Bc.GETUP, 0, 1);
	writeAD(text, 6, Bc.RET, 0, 2);
	const local = { inStack: true, index: 0, immutable: false };
	const image = linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 3, maxStack: 3 },
		{ firstWord: 3, wordCount: 4, maxStack: 1, upvalueDescs: [local, local, { ...local, index: 1 }] },
	], closureRelocations: [{ wordIndex: 0, functionIndex: 1 }] });
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) for (const pressure of [false, true]) {
		const { cpu } = createTestSystemCpu(image, backend);
		const frame = cpu.rootThread.currentFrame!;
		frame.registers.setInteger(0, 7); frame.registers.setInteger(1, 47); frame.top = 2;
		let garbage = 0;
		if (pressure) {
			cpu.luaHeap.setCollectionTarget(cpu.luaHeap.capacity());
			garbage = cpu.createTable(2048);
			const arena = cpu.heapAllocator, cellBytes = GC_OBJECT_PREFIX + Upvalue.UPVALUE_RECORD_BYTES;
			const fn = arena.allocate(GC_OBJECT_PREFIX + ClosureRecord.closureRecordBytes(3), false);
			const oneCell = arena.allocate(cellBytes, false);
			// Leave room for a closure and one cell without prescribing their addresses or chunk sizes.
			while (arena.allocate(4088, true)) {}
			while (arena.allocate(cellBytes, false)) {}
			arena.free(fn); arena.free(oneCell);
		}
		runGuestToHalt(cpu, BASE_CYCLES[OpCode.CLOSURE] + BASE_CYCLES[OpCode.JMP] + BASE_CYCLES[OpCode.RET]);
		if (pressure) assert.equal(cpu.gc.tableRecordAddress(garbage), 0);
		const [child] = materializeCpuCompletionValues(cpu);
		runCompletionClosure(cpu, asClosure(child, cpu.gc), []);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(47)]);
	}
});

test('a compiled callee sees writes to a captured slot overlapping its argument window', () => {
	const text = new Uint8Array(14 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.CLOSURE, 0, 0); // capture R1, the actual argument at CALL R0
	writeAD(text, 1, Bc.SETGL, 0, 0);
	writeAD(text, 2, Bc.KSMI, 1, 1);
	writeABC(text, 3, Bc.CALL, 0, 2, 2);
	writeASD(text, 4, Bc.KSMI, 1, 41);
	writeAJ(text, 5, Bc.JMP, 1, 0);
	writeAD(text, 6, Bc.RET, 0, 2);
	writeASD(text, 7, Bc.KSMI, 0, 9);
	writeAD(text, 8, Bc.GETUP, 1, 0);
	writeASD(text, 9, Bc.KSMI, 2, 13);
	writeAD(text, 10, Bc.SETUP, 2, 0);
	writeABC(text, 11, Bc.ADDVV, 0, 0, 1);
	writeAD(text, 12, Bc.RET, 0, 2);
	const image = linkRawTestSystemBlua32({ text, globalNames: ['borrowed'], functions: [
		{ firstWord: 0, wordCount: 7, maxStack: 2 },
		{ firstWord: 7, wordCount: 6, numParams: 1, maxStack: 3, upvalueDescs: [{ inStack: true, index: 1, immutable: false }] },
	], closureRelocations: [{ wordIndex: 0, functionIndex: 1 }] });
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const { cpu } = createTestSystemCpu(image, backend);
		const key = cpu.stringPool.intern('borrowed');
		const root = cpu.rootThread.currentFrame!, closure = root.closureAddress, owner = root.executionImage;
		for (let i = 0; i < 32; ++i) {
			if (i) cpu.beginCompletionCall(closure);
			runGuestToHalt(cpu, 1000);
			assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(22)]);
			const borrowed = asClosure(cpu.getGlobalByKey(key), cpu.gc);
			assert.equal(cpu.readClosureUpvalue(borrowed, 0), valueInteger(41), "returning the borrower does not close the caller's variable");
		}
		if (backend === CpuExecutionBackend.JavaScript) {
			const pc = image.image.functions[1].codeAddress;
			assert.ok(compiledEntryInImage(owner, pc),
				'the callee with the overlapping argument has a generated entry');
		}
	}
});

for (const [phaseName, phase] of [['Mark', GcPhase.Mark], ['MarkAgain', GcPhase.MarkAgain]] as const)
test(`a closed capture keeps its last assignment reachable across collection (${phaseName})`, () => {
	const image = linkTestSystemBlua32(compileLuaSource(`
local captured
function set_captured(first, last)
	captured = first
	captured = last
	return 1
end
function get_captured() return captured[1], captured end
`));
	for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
		const { cpu, memory } = createTestSystemCpu(image, backend), { gc } = cpu;
		runGuestToHalt(cpu, 1000);
		const setter = asClosure(cpu.getGlobalByKey(cpu.stringPool.find('set_captured')!), gc);
		for (let i = 0; i <= COMPILED_BLOCK_THRESHOLD; ++i)
			runCompletionClosure(cpu, setter, [valueNil(), valueNil()], 1000);

		const cell = ClosureRecord.captureAddress(memory, setter, 0), first = cpu.createTable(), child = cpu.createTable(1);
		gc.tables.setInteger(child, 1, valueInteger(73));
		do {
			gc.step(valueNil(), valueNil(), valueNil(), 0, false, 1);
		} while (gc.active() && (gc.phase() !== phase || memory.readRamRecordByte(cell + GC_COLOR_OFFSET) !== 3));
		assert.equal(gc.phase(), phase);
		assert.equal(gc.isAlive(child), false);
		runCompletionClosure(cpu, setter, [valueTable(first), valueTable(child)], 1000);
		gc.collect();
		const getter = asClosure(cpu.getGlobalByKey(cpu.stringPool.find('get_captured')!), gc);
		runCompletionClosure(cpu, getter, [], 1000);
		const [marker, kept] = materializeCpuCompletionValues(cpu);
		assert.equal(marker, valueInteger(73));
		assert.notEqual(gc.tableRecordAddress(valuePayload(kept)), 0);
	}
});

test('an empty compiled open VARARG changes top without touching or growing the destination range', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.VARARG, 31, 0);
	writeAJ(text, 1, Bc.JMP, 0, -2);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2, maxStack: 4 }] });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	for (const cpu of [js, ref]) {
		cpu.rootThread.frameAtDepth(0).registers.setInteger(0, 73); cpu.runUntilDepth(0, 600);
	}
	assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
	const frame = js.rootThread.frameAtDepth(0);
	assert.equal(frame.top, 31); assert.equal(frame.stackCapacity, 4); assert.equal(frame.registers.get(0), valueInteger(73));
	const entry = 0;
	const block = frame.code!.compiledBlocks!.entries[entry]!;
	assert.equal(block.sourceWords, 2);
	assert.equal(block.region.requiredSlots, 0, 'the dynamic range is not part of the fixed extent');
});

test('a fresh vararg frame places the arguments used by a warm loop', () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.VARARG, 12, 5);
	writeAD(text, 1, Bc.MOV, 0, 15);
	writeAJ(text, 2, Bc.JMP, 0, -3);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 3, maxStack: 16, isVararg: true }] });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu;
	const scalar = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	runFixedOffer(js, scalar, 1200);
	const root = js.rootThread.frameAtDepth(0), start = image.image.functions[0].codeAddress;
	assert.ok(compiledEntryInImage(root.executionImage, start), 'the loop has a compiled entry');
	for (const cpu of [js, scalar]) {
		cpu.beginCompletionCall(cpu.rootThread.frameAtDepth(0).closure, [11, 22, 33, 44].map(valueInteger));
	}
	const loop = BASE_CYCLES[OpCode.VARARG] + BASE_CYCLES[OpCode.MOV] + BASE_CYCLES[OpCode.JMP];
	runFixedOffer(js, scalar, 4 * loop, 1);

	assert.equal(js.readFrameRegister(1, 0), valueInteger(44));
	assertPublishedCpuState(js.captureRuntimeState(), scalar.captureRuntimeState());
});

for (const fixed of [0, 5]) test(`hot VARARG handles exact top resets, nil padding and stack relocation (B=${fixed})`, () => {
	const text = new Uint8Array(MAPPED_PAGE_BYTE_SIZE);
	writeAD(text, 0, Bc.CLOSURE, 20, 0);
	writeAD(text, 1, Bc.MOV, 0, 20);
	writeABC(text, 2, Bc.CALL, 0, 0, 2);
	writeAD(text, 3, Bc.HALT, 0, 0);
	writeAJ(text, 4, Bc.JMP, 0, -2);
	writeAD(text, 16, Bc.KSMI, 1, 1);
	writeAD(text, 17, Bc.KSMI, 7, 1);
	writeAD(text, 18, Bc.VARARG, 2, fixed === 0 ? 0 : fixed + 1);
	writeAD(text, 19, Bc.MOV, 0, 7);
	writeAD(text, 20, Bc.MOV, 1, 2);
	writeAD(text, 21, Bc.VARARG, 0, 0);
	writeAD(text, 22, Bc.HALT, 0, 0);
	writeAD(text, 24, Bc.RET, 0, 2);
	const image = linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 5, maxStack: 160 },
		{ firstWord: 16, wordCount: 9, maxStack: 16, isVararg: true }],
		closureRelocations: [{ wordIndex: 0, functionIndex: 1 }] });
	const js = createTestSystemCpu(image, CpuExecutionBackend.JavaScript).cpu, ref = createTestSystemCpu(image, CpuExecutionBackend.Interpreter).cpu;
	for (const cpu of [js, ref]) {
		cpu.runUntilDepth(0, 2);
		cpu.rootThread.frameAtDepth(0).top = 1;
		assert.equal(cpu.runUntilDepth(0, 1000), RunResult.Halted);
		for (let visit = 0; visit < 24; ++visit) {
			cpu.clearHaltUntilIrq();
			cpu.writeFrameExecution(1, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[1], image.image.functions[1].codeAddress);
			assert.equal(cpu.runUntilDepth(0, 1000), RunResult.Halted);
		}
	}
	const first = js.rootThread.frameAtDepth(1), page = first.code!;
	const entry = 0;
	const block = page.compiledBlocks!.entries[entry]!;
	assert.ok(block.sourceWords >= 7, 'varargs and their consumers stay in generated code');
	for (const count of [0, 2, 63]) {
		for (const cpu of [js, ref]) {
			cpu.clearHaltUntilIrq();
			const closure = cpu.rootThread.frameAtDepth(1).closure;
			cpu.writeFrameExecution(1, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[1], image.image.functions[1].codeAddress + 8 * INSTRUCTION_BYTES);
			assert.equal(cpu.runUntilDepth(1, 2), RunResult.Halted);
			const root = cpu.rootThread.frameAtDepth(0);
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, image.symbols.functionAddresses[0], image.image.functions[0].codeAddress + 2 * INSTRUCTION_BYTES);
			root.registers.setClosure(0, closure);
			for (let i = 0; i < count; ++i) root.registers.set(i + 1, i === 0 ? valueBool(false) : i === 1 ? valueNil() : valueInteger(i));
			root.top = count + 1;
			assert.equal(cpu.runUntilDepth(0, 2), RunResult.Yielded);
			assert.equal(cpu.rootThread.frameAtDepth(1).varargCount, count);
		}
		for (const cpu of [js, ref]) {
			assert.equal(runFixtureSchedule(cpu, [0, 1, 1, 2, 1, 1, 2, 1, 1000]).result, RunResult.Halted);
			const frame = cpu.rootThread.frameAtDepth(1);
			assert.equal(frame.pc, image.image.functions[1].codeAddress + 7 * INSTRUCTION_BYTES);
			assert.equal(frame.top, count, 'the second open VARARG replaces, rather than maximizes, top');
			for (let i = 0; i < count; ++i) assert.equal(frame.registers.get(i), i === 0 ? valueBool(false) : i === 1 ? valueNil() : valueInteger(i));
		}
		assertPublishedCpuState(js.captureRuntimeState(), ref.captureRuntimeState());
		if (count === 63) assert.ok(js.rootThread.frameAtDepth(1).stackCapacity > 16);
		assert.equal(js.rootThread.frameAtDepth(1).top, count, 'the second open VARARG replaces, rather than maximizes, top');
		assert.equal(page.compiledBlocks!.entries[entry]!.region.entries[0].sourceWords, 7,
			'the complete generated body survives frame relocation and added helper-resume entries');
	}
});
