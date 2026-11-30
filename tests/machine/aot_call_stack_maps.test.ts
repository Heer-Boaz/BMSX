import { PROGRAM_STACK_ROOT_TAG_SHIFT } from '../../toolchain/ts/lua/compiler/program';
import assert from 'node:assert/strict';
import test from 'node:test';
import { BLUA32_FUNCTION_CODE, BLUA32_STACK_MAP_PAIR_BIT } from '../../machine/ts/spec/blua32/image_format';
import { INSTRUCTION_BYTES, instructionOpcode, readInstructionWord } from '../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { WordCallRegister } from '../../toolchain/ts/lua/compiler/call_abi';
import { TableHeader, TableRecords } from '../../toolchain/ts/firmware/stock_tables';
import { decodeBlua32InstructionAtPc } from '../../toolchain/ts/rompack/blua32_instruction_decode';
import { readBlua32StackMap } from '../../toolchain/ts/rompack/blua32_stack_maps';
import { StringPool } from '../../machine/ts/machine/cpu/string_pool';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { ValueTag } from '../../machine/ts/spec/blua32/value_tag';
import { executionDomainBit, SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { compileCartlibProgram, createCartlibProgramHarness } from '../helpers/cartlib_cpu';

test('linked indirect-call continuation retains the second parameter pair, not the discarded first argument', () => {
	const { images: { cartImage, cartRomBytes } } = compileCartlibProgram(
		'probe = function(f, retained) f(); return retained end', { optLevel: 3 });
	const fn = cartImage.functions.find(f => f.numParams === 2)!;
	assert.notEqual(fn.stackMapAddress, 0);
	const calls: number[] = [];
	for (let offset = 0; offset < fn.codeByteCount; offset += INSTRUCTION_BYTES) {
		const word = readInstructionWord(cartRomBytes, (fn.codeAddress - CART_ROM_BASE + offset) / INSTRUCTION_BYTES);
		if (instructionOpcode(word) === OpCode.JAL) calls.push(offset + INSTRUCTION_BYTES);
	}
	assert.equal(calls.length, 1);
	const map = readBlua32StackMap(cartRomBytes, fn.stackMapAddress - CART_ROM_BASE, calls[0]);
	assert.deepEqual(map?.roots, Uint32Array.of(
		BLUA32_STACK_MAP_PAIR_BIT | WordCallRegister.Callable,
		BLUA32_STACK_MAP_PAIR_BIT | (WordCallRegister.FirstLocal + 2),
	));
});

test('the close_scope continuation describes an open return vector, not just its static register prefix', () => {
	const { images: { cartImage, cartRomBytes } } = compileCartlibProgram(
		'probe = function(f, x) local function reader() return x end; return f(reader) end', { optLevel: 3 });
	const fn = cartImage.functions.find(f => f.numParams === 2)!;
	const continuations = [];
	for (let offset = 0; offset < fn.codeByteCount; offset += INSTRUCTION_BYTES) {
		const word = readInstructionWord(cartRomBytes, (fn.codeAddress - CART_ROM_BASE + offset) / INSTRUCTION_BYTES);
		if (instructionOpcode(word) === OpCode.JAL || instructionOpcode(word) === OpCode.JREG) {
			const map = readBlua32StackMap(cartRomBytes, fn.stackMapAddress - CART_ROM_BASE, offset + INSTRUCTION_BYTES);
			if (map) continuations.push(map);
		}
	}
	assert.deepEqual(continuations.at(-1)?.tuples, [{ first: WordCallRegister.Destination, count: WordCallRegister.Remaining }]);
});

test('borrowed concatenation words retain their source pairs at the firmware continuation', () => {
	const { cpu, images } = createCartlibProgramHarness(
		'probe = function(a, b) return a .. b end', { optLevel: 3 });
	const { cartImage, cartRomBytes } = images;
	const fn = cartImage.functions.find(f => f.numParams === 2)!;
	const sites = [];
	for (let offset = 0; offset < fn.codeByteCount; offset += INSTRUCTION_BYTES) {
		const word = readInstructionWord(cartRomBytes, (fn.codeAddress - CART_ROM_BASE + offset) / INSTRUCTION_BYTES);
		if (instructionOpcode(word) === OpCode.JREG || instructionOpcode(word) === OpCode.JAL) {
			const map = readBlua32StackMap(cartRomBytes, fn.stackMapAddress - CART_ROM_BASE, offset + INSTRUCTION_BYTES);
			if (map) sites.push(map);
		}
	}
	assert.equal(sites.length, 1);
	assert.equal(sites[0].roots.length, 3);
	assert.ok(sites[0].roots.every(root => (root & BLUA32_STACK_MAP_PAIR_BIT) !== 0));

	const entry = images.systemBiosImports.functions.find(symbol => symbol.path === 'kernel/bios_concat')!;
	const state = cpu.captureRuntimeState();
	cpu.restoreRuntimeState({ ...state, pc: fn.codeAddress, executionCartridgeSlot: 0,
		executionResidencyMask: state.executionResidencyMask | 2 });
	const read = (lane: number) => cpu.memory.readRamRecordWord(state.registerBacking + 4 * (state.registerBase + lane));
	const put = (lane: number, word: number) => cpu.memory.writeRamRecordWord(state.registerBacking + 4 * (state.registerBase + lane), word);
	put(WordCallRegister.Count, 2);
	put(WordCallRegister.Link, fn.codeAddress);
	const pairs = [1234, ValueTag.Integer, 0, ValueTag.False];
	for (let i = 0; i < pairs.length; ++i) put(WordCallRegister.FirstLocal + i, pairs[i]);
	cpu.setExecutionHook((_domain, pc) => pc === entry.codeAddress, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	assert.equal(cpu.run(4096), RunResult.ExecutionStopped);
	const base = cpu.captureRuntimeState().registerBase - state.registerBase;
	assert.equal(read(base + 1), 2);
	assert.deepEqual(pairs.map((_, i) => read(base - pairs.length + i)), pairs);
	const rooted = [];
	for (const root of sites[0].roots) {
		const lane = root & ~BLUA32_STACK_MAP_PAIR_BIT;
		if (lane !== WordCallRegister.Callable) rooted.push(read(lane), read(lane + 1));
	}
	assert.deepEqual(rooted, pairs);
	cpu.setExecutionHook((_domain, pc) => pc === fn.codeAddress, executionDomainBit(0), 0);
	assert.equal(cpu.run(100000), RunResult.ExecutionStopped);
	assert.equal(read(WordCallRegister.FirstLocal + 1), ValueTag.String);
	assert.equal(new StringPool(cpu.memory).bytes(read(WordCallRegister.FirstLocal)), '1234false');
});

test('a known Lua callee receives dynamic formals as pairs even when its arity is fixed', () => {
	const { cpu, images } = createCartlibProgramHarness(`
local choose<const> = require('pair_choice').choose
probe = function(a, b, ...) return choose(17, a, b) end`, {
		optLevel: 3,
		modules: [{ path: 'pair_choice', source: `module<const>
local choose<const> = function(x, y, z)
	if blua32.argument_count() == 3 then return y end
	return z
end
return { choose = choose }` }],
	});
	const caller = images.cartImage.functions.find(f => f.numParams === 2)!;
	const callee = images.cartImage.functions.find(f => f.numParams === 3)!;
	const state = cpu.captureRuntimeState();
	cpu.restoreRuntimeState({ ...state, pc: caller.codeAddress, executionCartridgeSlot: 0,
		executionResidencyMask: state.executionResidencyMask | 2 });
	const args = [0xffa12345, ValueTag.Float, 0, ValueTag.False, 0x3355, ValueTag.Integer];
	const put = (slot: number, word: number) => cpu.memory.writeRamRecordWord(state.registerBacking + 4 * (state.registerBase + slot), word);
	put(WordCallRegister.Link, caller.codeAddress);
	put(WordCallRegister.Count, 3);
	args.forEach((word, i) => put(WordCallRegister.FirstLocal + i, word));
	cpu.setExecutionHook((_domain, pc) => pc === callee.codeAddress, executionDomainBit(0), 0);
	assert.equal(cpu.run(20000), RunResult.ExecutionStopped);
	const base = cpu.captureRuntimeState().registerBase;
	const read = (slot: number) => cpu.memory.readRamRecordWord(state.registerBacking + 4 * (base + slot));
	const continuation = read(WordCallRegister.Link);
	const jump = decodeBlua32InstructionAtPc(images.cartRomBytes, CART_ROM_BASE, continuation - INSTRUCTION_BYTES);
	assert.equal(jump.op, OpCode.JAL);
	assert.equal(continuation + INSTRUCTION_BYTES * jump.sbx, callee.codeAddress);
	assert.equal(read(WordCallRegister.Count), 3);
	assert.deepEqual(Array.from({ length: 6 }, (_, i) => read(WordCallRegister.FirstLocal + i)), [17, ValueTag.Integer, ...args.slice(0, 4)]);
	cpu.setExecutionHook((_domain, pc) => pc === caller.codeAddress, executionDomainBit(0), 0);
	assert.equal(cpu.run(20000), RunResult.ExecutionStopped);
	assert.equal(cpu.captureRuntimeState().registerBase, state.registerBase);
	const result = state.registerBacking + 4 * (state.registerBase + WordCallRegister.FirstLocal);
	assert.deepEqual([cpu.memory.readRamRecordWord(result), cpu.memory.readRamRecordWord(result + 4)], args.slice(0, 2));
});

test('a fixed float result crosses the BIOS boundary in one lane and returns to Lua as a pair', () => {
	const { cpu, images } = createCartlibProgramHarness(`
bss field: u32[2]
probe = function(x)
	local parts<const>: *u32 = field
	parts[0], parts[1] = 0, x
	local value<const>: *f64 = field
	return *value
end`, { optLevel: 3 });
	const caller = images.cartImage.functions.find(f => f.numParams === 1)!;
	const decoder = images.systemBiosImports.functions.find(symbol => symbol.path === 'number/binary_decode')!;
	const state = cpu.captureRuntimeState();
	cpu.restoreRuntimeState({ ...state, pc: caller.codeAddress, executionCartridgeSlot: 0,
		executionResidencyMask: state.executionResidencyMask | executionDomainBit(0) });
	const store = (slot: number, word: number) => cpu.memory.writeRamRecordWord(state.registerBacking + 4 * (state.registerBase + slot), word);
	store(WordCallRegister.Link, caller.codeAddress);
	store(WordCallRegister.Count, 1);
	store(WordCallRegister.FirstLocal, 0x80000000);
	store(WordCallRegister.FirstLocal + 1, ValueTag.Integer);
	cpu.setExecutionHook((_domain, pc) => pc === decoder.codeAddress, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	assert.equal(cpu.run(4096), RunResult.ExecutionStopped);
	cpu.setExecutionHook((_domain, pc) => pc === caller.codeAddress, executionDomainBit(0), 0);
	assert.equal(cpu.run(4096), RunResult.ExecutionStopped);
	const result = state.registerBacking + 4 * (state.registerBase + WordCallRegister.FirstLocal);
	assert.deepEqual([cpu.memory.readRamRecordWord(result), cpu.memory.readRamRecordWord(result + 4)], [0x80000000, ValueTag.Float]);
});

test('the caller retains a concatenation id across a subsequent call', () => {
	const { cpu, images: { cartImage, cartRomBytes } } = createCartlibProgramHarness(
		'probe = function(a, b, f) local joined = a .. b; f(); return joined end', { optLevel: 3 });
	const fn = cartImage.functions.find(f => f.numParams === 3)!;
	const maps = [];
	for (let offset = 0; offset < fn.codeByteCount; offset += INSTRUCTION_BYTES) {
		const word = readInstructionWord(cartRomBytes, (fn.codeAddress - CART_ROM_BASE + offset) / INSTRUCTION_BYTES);
		if (instructionOpcode(word) !== OpCode.JAL && instructionOpcode(word) !== OpCode.JREG) continue;
		const map = readBlua32StackMap(cartRomBytes, fn.stackMapAddress - CART_ROM_BASE, offset + INSTRUCTION_BYTES);
		if (map) maps.push({ map, callPc: fn.codeAddress + offset });
	}
	assert.equal(maps.length, 2);
	const { map, callPc } = maps[1];
	const state = cpu.captureRuntimeState();
	cpu.restoreRuntimeState({ ...state, pc: fn.codeAddress, executionCartridgeSlot: 0,
		executionResidencyMask: state.executionResidencyMask | executionDomainBit(0) });
	const frame = state.registerBacking + 4 * state.registerBase;
	cpu.memory.writeRamRecordWord(frame + 4 * WordCallRegister.Count, 3);
	[42, ValueTag.Integer, 0, ValueTag.False, 0, ValueTag.Nil].forEach((word, i) =>
		cpu.memory.writeRamRecordWord(frame + 4 * (WordCallRegister.FirstLocal + i), word));
	cpu.setExecutionHook((_domain, pc) => pc === callPc, executionDomainBit(0), 0);
	assert.equal(cpu.run(100000), RunResult.ExecutionStopped);
	const strings = [];
	for (const root of map.roots) {
		const pair = (root & BLUA32_STACK_MAP_PAIR_BIT) !== 0;
		const lane = root & (BLUA32_STACK_MAP_PAIR_BIT - 1);
		const tag = pair ? cpu.memory.readRamRecordWord(frame + 4 * (lane + 1)) : root >>> PROGRAM_STACK_ROOT_TAG_SHIFT;
		if (tag === ValueTag.String) strings.push(new StringPool(cpu.memory).bytes(cpu.memory.readRamRecordWord(frame + 4 * lane)));
	}
	assert.deepEqual(strings, ['42false']);
});

test('table access transfers ownership of dead operands to the callee', () => {
	for (const [source, arity] of [
		['function(t, k) return t[k] end', 2],
		['function(t, k, v) t[k] = v end', 3],
	] as const) {
		const { images: { cartImage, cartRomBytes } } = compileCartlibProgram('probe = ' + source, { optLevel: 3 });
		const fn = cartImage.functions.find(f => f.numParams === arity)!;
		const sites = [];
		for (let offset = 0; offset < fn.codeByteCount; offset += INSTRUCTION_BYTES) {
			const word = readInstructionWord(cartRomBytes, (fn.codeAddress - CART_ROM_BASE + offset) / INSTRUCTION_BYTES);
			if (instructionOpcode(word) !== OpCode.JAL && instructionOpcode(word) !== OpCode.JREG) continue;
			const map = readBlua32StackMap(cartRomBytes, fn.stackMapAddress - CART_ROM_BASE, offset + INSTRUCTION_BYTES);
			if (map) sites.push(map.roots);
		}
		assert.deepEqual(sites, [Uint32Array.of(BLUA32_STACK_MAP_PAIR_BIT | WordCallRegister.Callable)]);
	}
});

test('string.char returns the interned id and its string tag directly to the caller', () => {
	const { cpu, images } = createCartlibProgramHarness('probe = function() return string.char(65, 66) end', { optLevel: 3 });
	const meta = images.systemSymbols.metadata;
	const index = meta.functionDefinitions.findIndex((definition, i) =>
		definition?.path === 'string/char' && images.systemImage.functions[i].isVararg);
	assert.notEqual(index, -1);
	const entry = images.systemImage.functions[index];
	const state = cpu.captureRuntimeState();
	const frame = state.registerBacking + 4 * state.registerBase;
	const continuation = images.cartImage.functions[0].codeAddress;
	cpu.restoreRuntimeState({ ...state, pc: entry.codeAddress, executionCartridgeSlot: 0,
		executionResidencyMask: state.executionResidencyMask | executionDomainBit(0) });
	cpu.memory.writeRamRecordWord(frame + 4 * WordCallRegister.Link, continuation);
	cpu.memory.writeRamRecordWord(frame + 4 * WordCallRegister.Count, 2);
	[65, ValueTag.Integer, 66, ValueTag.Integer].forEach((word, i) =>
		cpu.memory.writeRamRecordWord(frame + 4 * (WordCallRegister.FirstLocal + i), word));
	cpu.setExecutionHook((_domain, pc) => pc === continuation, executionDomainBit(0), 0);
	assert.equal(cpu.run(100000), RunResult.ExecutionStopped);
	const result = frame + 4 * WordCallRegister.FirstLocal;
	assert.equal(cpu.memory.readRamRecordWord(result + 4), ValueTag.String);
	assert.equal(new StringPool(cpu.memory).bytes(cpu.memory.readRamRecordWord(result)), 'AB');
});

for (const operation of ['rawget', 'indexed lookup', 'store and lookup']) test(operation + ' returns the stored pair without interpreting float payload bits', () => {
	const raw = operation === 'rawget', store = operation === 'store and lookup';
	const arity = store ? 2 : 1;
	const source = store ? 'function(t, v) t[1] = v; return t[1] end' : 'function(t) return t[1] end';
	const { cpu, images } = createCartlibProgramHarness('bss fixture: u32[16]\nprobe = ' + source, { optLevel: 3 });
	const index = images.systemSymbols.metadata.functionDefinitions.findIndex((definition, i) =>
		definition?.path === 'kernel/rawget' && images.systemImage.functions[i].numParams === 2);
	assert.notEqual(index, -1);
	const table = images.cartImage.header.bssAddress, storage = table + TableRecords.HEADER_BYTES;
	cpu.memory.writeRamRecordWord(table + TableHeader.Array, 1);
	cpu.memory.writeRamRecordWord(table + TableHeader.ArrayStorage, storage);
	cpu.memory.writeRamRecordWord(storage, store ? 99 : 0xffa12345);
	cpu.memory.writeRamRecordByte(storage + 4, store ? ValueTag.Integer : ValueTag.Float);
	const state = cpu.captureRuntimeState();
	const frame = state.registerBacking + 4 * state.registerBase;
	const continuation = images.cartImage.functions.find(f => f.numParams !== arity)!.codeAddress;
	const pc = raw ? images.systemImage.functions[index].codeAddress : images.cartImage.functions.find(f => f.numParams === arity)!.codeAddress;
	cpu.restoreRuntimeState({ ...state, pc, executionCartridgeSlot: 0,
		executionResidencyMask: state.executionResidencyMask | executionDomainBit(0) });
	cpu.memory.writeRamRecordWord(frame + 4 * WordCallRegister.Link, continuation);
	cpu.memory.writeRamRecordWord(frame + 4 * WordCallRegister.Count, raw ? 2 : arity);
	[table, ValueTag.Table, store ? 0xffa12345 : 1, store ? ValueTag.Float : ValueTag.Integer].forEach((word, i) =>
		cpu.memory.writeRamRecordWord(frame + 4 * (WordCallRegister.FirstLocal + i), word));
	cpu.setExecutionHook((_domain, pc) => pc === continuation, executionDomainBit(0), 0);
	assert.equal(cpu.run(100000), RunResult.ExecutionStopped);
	const result = frame + 4 * WordCallRegister.FirstLocal;
	assert.deepEqual([cpu.memory.readRamRecordWord(result), cpu.memory.readRamRecordWord(result + 4)], [0xffa12345, ValueTag.Float]);
});

test('binding a ROM code function receives the issuer basis and returns the function pair', () => {
	const { cpu, images } = createCartlibProgramHarness('probe = function(ptr) return blua32.closure(ptr) end', { optLevel: 3 });
	const probe = images.cartImage.functions.find(f => f.numParams === 1)!;
	const target = images.systemImage.functions.find(f => (f.flags & BLUA32_FUNCTION_CODE) !== 0)!;
	const binder = images.systemBiosImports.functions.find(f => f.path === 'kernel/function_binding' && f.exportPathKey === 'construct')!;
	const state = cpu.captureRuntimeState(), frame = state.registerBacking + 4 * state.registerBase;
	const continuation = images.cartImage.functions.find(f => f !== probe)!.codeAddress;
	cpu.restoreRuntimeState({ ...state, pc: probe.codeAddress, executionCartridgeSlot: 0,
		executionResidencyMask: state.executionResidencyMask | executionDomainBit(0) });
	cpu.memory.writeRamRecordWord(frame + 4 * WordCallRegister.Link, continuation);
	cpu.memory.writeRamRecordWord(frame + 4 * WordCallRegister.Count, 1);
	cpu.memory.writeRamRecordWord(frame + 4 * WordCallRegister.FirstLocal, target.address);
	cpu.memory.writeRamRecordWord(frame + 4 * (WordCallRegister.FirstLocal + 1), ValueTag.Integer);
	const entry = images.systemImage.functions.find(f => f.address === binder.functionAddress)!;
	cpu.setExecutionHook((_domain, pc) => pc === entry.codeAddress, SYSTEM_EXECUTION_DOMAIN_MASK, 0);
	assert.equal(cpu.run(100000), RunResult.ExecutionStopped);
	const child = state.registerBacking + 4 * (cpu.captureRuntimeState().registerBase + WordCallRegister.FirstLocal);
	assert.deepEqual(Array.from({ length: 4 }, (_, i) => cpu.memory.readRamRecordWord(child + 4 * i)),
		[target.address, ValueTag.Integer, state.registerBase, ValueTag.Integer]);
	cpu.setExecutionHook((_domain, pc) => pc === continuation, executionDomainBit(0), 0);
	assert.equal(cpu.run(100000), RunResult.ExecutionStopped);
	const result = frame + 4 * WordCallRegister.FirstLocal;
	assert.deepEqual([cpu.memory.readRamRecordWord(result), cpu.memory.readRamRecordWord(result + 4)], [target.address, ValueTag.CodeFunction]);
});
