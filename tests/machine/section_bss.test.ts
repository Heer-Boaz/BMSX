import { type Value } from '../../machine/ts/spec/blua32/value';
import { numberToHost, valueBool, valueInteger } from '../../machine/ts/machine/cpu/values/value';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { cartridgeCard } from '../helpers/cartridge';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LuaLexer } from '../../toolchain/ts/lua/syntax/lexer';
import { LuaParser } from '../../toolchain/ts/lua/syntax/parser';
import { CPU } from '../../machine/ts/machine/cpu/cpu';
import { RunResult } from '../../machine/ts/machine/cpu/run_result';
import { ExecutionAddressSpace } from '../../machine/ts/machine/execution_address_space';
import { IrqController } from '../../machine/ts/machine/devices/irq/controller';
import { Memory } from '../../machine/ts/machine/memory/memory';
import { CART_ROM_BASE, RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET } from '../../machine/ts/spec/bmsx/rom_header';
import { compileLuaChunkToProgram, encodeCompiledProgramObject, type CompiledSystemProgram } from '../../toolchain/ts/lua/compiler';
import { readLE32 } from '../../machine/ts/common/endian';
import {
	disassembleTestBlua32Functions,
	linkTestBlua32Pair,
	linkTestSystemBlua32,
} from '../helpers/blua32';
import { compileLuaSource, materializeCpuCompletionValues } from '../helpers/cpu_test_harness';

function parseSource(source: string, path: string) {
	const lexer = new LuaLexer(source, path);
	const parser = new LuaParser(lexer.scanTokens(), path, source);
	return parser.parseChunk();
}

function compileSource(source: string, path = 'section_bss.lua') {
	return compileLuaChunkToProgram(parseSource(source, path), [], {
		entrySource: source,
		programDomain: 'system',
	});
}

function constModule(path: string, source: string) {
	const declaredSource = `module<const>\n${source}`;
	return { path, chunk: parseSource(declaredSource, `${path}.lua`), source: declaredSource };
}

function compileWithConstModule(entrySource: string, modulePath: string, moduleSource: string): CompiledSystemProgram {
	return compileLuaChunkToProgram(
		parseSource(entrySource, 'entry.lua'),
		[constModule(modulePath, moduleSource)],
		{ entrySource, programDomain: 'system' },
	);
}


function disassembleEntryFunction(compiled: CompiledSystemProgram): string {
	const image = linkTestSystemBlua32(compiled);
	return disassembleTestBlua32Functions(image, [image.vectors.entryFunctionAddress]);
}

function runColdCompiled(compiled: CompiledSystemProgram, memory = new Memory({ systemRom: new Uint8Array(0), cartridge: null }, PSX_MACHINE_SPEC.ramBytes)): { memory: Memory; values: Value[]; image: ReturnType<typeof linkTestSystemBlua32>['image'] } {
	const finalized = linkTestSystemBlua32(compiled);
	memory.installSystemRom(finalized.romBytes);
	const executionAddressSpace = new ExecutionAddressSpace(memory);
	const cpu = new CPU(memory, new IrqController(memory), executionAddressSpace);
	cpu.reset();
	assert.equal(cpu.run(100000), RunResult.Halted);
	return { memory, values: materializeCpuCompletionValues(cpu), image: finalized.image };
}

function runCold(source: string, memory = new Memory({ systemRom: new Uint8Array(0), cartridge: null }, PSX_MACHINE_SPEC.ramBytes)): { memory: Memory; values: Value[] } {
	return runColdCompiled(compileSource(source), memory);
}

test('BLua .bss declarations emit RAM section symbols and cold startup zeroes them as code', () => {
	const source = `
bss counter: word
return *counter, &counter
`;
	const compiled = compileSource(source);
	const image = encodeCompiledProgramObject(compiled);
	assert.equal(image.sections.bss.byteCount, 4);
	assert.deepEqual(image.sections.bss.symbols, [{
		name: 'module:section_bss.lua/bss:counter',
		offset: 0,
		byteCount: 4,
		alignment: 4,
	}]);
	assert.equal(image.link.constValueRelocs.every(reloc => reloc.kind === 'bss_addr'), true);

	const memory = new Memory({ systemRom: new Uint8Array(0), cartridge: null }, PSX_MACHINE_SPEC.ramBytes);
	memory.writeMappedU32LE(RAM_BASE, 0x11223344);
	const result = runCold(source, memory);
	assert.equal(result.memory.readMappedU32LE(RAM_BASE), 0);
	assert.deepEqual(result.values, [0, RAM_BASE].map(valueInteger));
});

for (const optLevel of [3] as const) for (const words of [1, 7, 8, 9, 17, 33, 4133]) test(`section initialization clears ${words} BSS words without touching neighbors (O${optLevel})`, () => {
	const source = `data prefix: word = 305419896\nbss scratch: word[${words}]\nreturn *prefix`;
	const compiled = compileLuaChunkToProgram(parseSource(source, 'bulk_bss.lua'), [], {
		entrySource: source, programDomain: 'system', optLevel,
	});
	const memory = new Memory({ systemRom: new Uint8Array(0), cartridge: null }, PSX_MACHINE_SPEC.ramBytes);
	for (let i = 0; i <= words + 1; i++) memory.writeMappedU32LE(RAM_BASE + 4 * i, 0xfeedface);
	const result = runColdCompiled(compiled, memory);
	assert.deepEqual(result.values, [305419896].map(valueInteger));
	for (let i = 0; i < words; i++) assert.equal(memory.readMappedU32LE(RAM_BASE + 4 + 4 * i), 0, `word ${i}`);
	assert.equal(memory.readMappedU32LE(RAM_BASE + 4 + 4 * words), 0xfeedface);
});

for (const optLevel of [3] as const) for (const byteCount of [1, 3, 31, 32, 33]) test(`section initialization clears aligned byte BSS of ${byteCount} bytes (O${optLevel})`, () => {
	const source = `bss bytes: u8[${byteCount}]\nreturn &bytes`;
	const compiled = compileLuaChunkToProgram(parseSource(source, 'byte_bss.lua'), [], {
		entrySource: source, programDomain: 'system', optLevel,
	});
	const words = (byteCount + 3) >>> 2;
	const memory = new Memory({ systemRom: new Uint8Array(0), cartridge: null }, PSX_MACHINE_SPEC.ramBytes);
	for (let i = 0; i <= words; i++) memory.writeMappedU32LE(RAM_BASE + 4 * i, 0xfeedface);
	const result = runColdCompiled(compiled, memory);
	assert.deepEqual(result.values, [RAM_BASE].map(valueInteger));
	for (let i = 0; i < words; i++) assert.equal(memory.readMappedU32LE(RAM_BASE + 4 * i), 0, `word ${i}`);
	assert.equal(memory.readMappedU32LE(RAM_BASE + 4 * words), 0xfeedface);
});

for (const optLevel of [3] as const) test(`system and cartridge each initialize only their own BSS (O${optLevel})`, () => {
	const launcher = `bss system_scratch: word[9]\ncop0.exec = mem[${CART_ROM_BASE + BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET}]`;
	const cartridge = `data prefix: word = 305419896\nbss scratch: word[17]\nreturn *prefix`;
	const system = compileLuaChunkToProgram(parseSource(launcher, 'system_bss.lua'), [], { entrySource: launcher, programDomain: 'system', optLevel });
	const cart = compileLuaChunkToProgram(parseSource(cartridge, 'cart_bss.lua'), [], { entrySource: cartridge, programDomain: 'cart', optLevel });
	const images = linkTestBlua32Pair(system, cart);
	const memory = new Memory({ systemRom: images.systemRomBytes, cartridge: cartridgeCard(images.cartRomBytes) }, PSX_MACHINE_SPEC.ramBytes);
	const cartBss = images.cartImage.header.bssAddress;
	for (let address = RAM_BASE; address <= cartBss + 17 * 4; address += 4) memory.writeMappedU32LE(address, 0xfeedface);
	const cpu = new CPU(memory, new IrqController(memory), new ExecutionAddressSpace(memory));
	cpu.reset();
	let result = RunResult.Yielded;
	for (let i = 0; i < 10 && result === RunResult.Yielded; i++) result = cpu.run(100000);
	assert.equal(result, RunResult.Halted);
	assert.equal(cpu.captureRuntimeState().hardHalted, false);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(305419896)]);
	for (let i = 0; i < 9; i++) assert.equal(memory.readMappedU32LE(images.systemImage.header.bssAddress + 4 * i), 0);
	assert.equal(memory.readMappedU32LE(images.cartImage.header.dataAddress), 305419896);
	for (let i = 0; i < 17; i++) assert.equal(memory.readMappedU32LE(cartBss + 4 * i), 0);
	assert.equal(memory.readMappedU32LE(cartBss + 17 * 4), 0xfeedface);
});

test('BLua .bss storage is consumed through typed pointers and struct fields', () => {
	const result = runCold(`
struct actor
	hp: word
	xy: word[2]
end
bss actors: actor[2]
actors[1].hp = 99
actors[1].xy[0] = 12
return actors[1].hp, actors[1].xy[0], &actors[1], sizeof(actor)
`);

	assert.deepEqual(result.values, [99, 12, RAM_BASE + 12, 12].map(valueInteger));
});

test('const modules export .bss storage symbols without runtime module state', () => {
	const moduleSource = `
bss counter: word
return { counter = counter }
`;
	const entrySource = `
local state<const> = require("state")
local counter<const>: *word = state.counter
*counter = 77
return *counter, state.counter
`;
	const compiled = compileWithConstModule(entrySource, 'state', moduleSource);
	const image = encodeCompiledProgramObject(compiled);
	assert.equal(compiled.moduleProtoMap.has('state'), false);
	assert.equal(compiled.staticModulePaths.includes('state'), false);
	assert.deepEqual(image.sections.bss.symbols, [{
		name: 'module:state/bss:counter',
		offset: 0,
		byteCount: 4,
		alignment: 4,
	}]);
	assert.equal(image.link.constValueRelocs.some(reloc => reloc.kind === 'bss_addr' && reloc.symbolIndex === 0), true);
	const disasm = disassembleEntryFunction(compiled);
	assert.doesNotMatch(disasm, /\bCALLM?T?\b/);
	assert.doesNotMatch(disasm, /\b(?:TNEW|TDUP)\b/);

	const memory = new Memory({ systemRom: new Uint8Array(0), cartridge: null }, PSX_MACHINE_SPEC.ramBytes);
	memory.writeMappedU32LE(RAM_BASE, 0x11223344);
	const result = runColdCompiled(compiled, memory);
	assert.deepEqual(result.values, [77, RAM_BASE].map(valueInteger));
	assert.equal(result.memory.readMappedU32LE(RAM_BASE), 77);
});

test('const module functions read their module storage without runtime module state', () => {
	const moduleSource = `
bss counter: word
local function read()
	return *counter
end
return { counter = counter, read = read }
`;
	const entrySource = `
local state<const> = require("state")
local counter<const>: *word = state.counter
*counter = 41
return state.read()
`;
	const compiled = compileWithConstModule(entrySource, 'state', moduleSource);
	const disasm = disassembleEntryFunction(compiled);
	assert.doesNotMatch(disasm, /\b(?:TNEW|TDUP)\b/);

	const result = runColdCompiled(compiled);
	assert.deepEqual(result.values, [41].map(valueInteger));
	assert.equal(result.memory.readMappedU32LE(RAM_BASE), 41);
});

test('const module functions are values and run any code that captures nothing', () => {
	const moduleSource = `
local select<const>, next<const> = __bmsx_select, __bmsx_next
local tile_size<const> = 8
local function read()
	return 1
end
local function make(...)
	local made = { label = "enemy", count = select('#', ...) }
	local function inner() return made.count end
	return made, inner()
end
local function count(record)
	local entries = 0
	for _ in next, record do entries = entries + 1 end
	return entries, #record.items
end
local function invoke(fn, value)
	return fn(value) .. "_x"
end
local function tiles_per_row()
	return 256 // tile_size
end
return { read = read, make = make, count = count, invoke = invoke, tiles_per_row = tiles_per_row }
`;
	const entrySource = `
local state<const> = require("state")
local read<const> = state.read
local alias = state.read
local made, made_count = state.make(1, 2, 3)
local entries, items = state.count({ a = 1, b = 2, items = { 1, 2 } })
return read(), alias(), alias == read, made.label == "enemy", made_count, entries, items,
	state.invoke(function(value) return value end, "4") == "4_x", state.tiles_per_row()
`;
	const compiled = compileWithConstModule(entrySource, 'state', moduleSource);
	assert.deepEqual(runColdCompiled(compiled).values, [
		valueInteger(1), valueInteger(1), valueBool(true), valueBool(true), valueInteger(3),
		valueInteger(3), valueInteger(2), valueBool(true), valueInteger(32),
	]);
});

test('a const module binds static locals but cannot run top-level code', () => {
	const compiled = compileWithConstModule(
		'local state<const> = require("state")\nreturn state.read()',
		'state',
		'local value = 7\nlocal function read() return value end\nreturn { read = read }',
	);
	assert.deepEqual(runColdCompiled(compiled).values, [valueInteger(7)]);
	for (const moduleSource of [
		'local function read() return 7 end\nlocal value = read()\nreturn { value = value }',
		'counter_calls = 0\nreturn {}',
		'local function read() return 1 end\nread()\nreturn { read = read }',
	]) {
		assert.throws(
			() => compileWithConstModule('local state<const> = require("state")\nreturn state', 'state', moduleSource),
			/Const module 'state'/,
			moduleSource,
		);
	}
});

test('multiple const modules reserve distinct .bss storage symbols in one program', () => {
	const entrySource = `
local a<const> = require("state_a")
local b<const> = require("state_b")
local ap<const>: *word = a.counter
local bp<const>: *word = b.counter
*ap = 11
*bp = 22
return *ap, *bp, a.counter, b.counter
`;
	const compiled = compileLuaChunkToProgram(
		parseSource(entrySource, 'entry.lua'),
		[
			constModule('state_a', 'bss counter: word\nreturn { counter = counter }'),
			constModule('state_b', 'bss counter: word\nreturn { counter = counter }'),
		],
		{ entrySource, programDomain: 'system' },
	);
	const image = encodeCompiledProgramObject(compiled);
	assert.deepEqual(image.sections.bss.symbols, [
		{ name: 'module:state_a/bss:counter', offset: 0, byteCount: 4, alignment: 4 },
		{ name: 'module:state_b/bss:counter', offset: 4, byteCount: 4, alignment: 4 },
	]);
	const result = runColdCompiled(compiled);
	assert.deepEqual(result.values, [11, 22, RAM_BASE, RAM_BASE + 4].map(valueInteger));
});

test('raw storage references point at linked module records and live RAM, not tagged constants', () => {
	const compiled = compileWithConstModule(`
local assets<const> = require("assets")
rodata frames: word[] = { assets.first, assets.second, assets.first }
bss page: word
data live: word[] = { page, frames }
local destination<const>: *word = live[0]
*destination = 17
local selected<const>: *word = frames[1]
return *page, *selected, frames[0] - frames[2], live[1] - frames
`, 'assets', `
rodata first: word[1] = { 7 }
rodata second: word[1] = { 13 }
return { first = first, second = second }
`);
	assert.deepEqual(runColdCompiled(compiled).values, [valueInteger(17), valueInteger(13), valueInteger(0), valueInteger(0)]);
});

test('linked system and cart const-module .bss symbols resolve against their own VMA bases', () => {
	const systemSource = 'local s<const> = require("sys_state")\nreturn s.counter';
	const systemCompiled = compileLuaChunkToProgram(
		parseSource(systemSource, 'system.lua'),
		[constModule('sys_state', 'bss counter: word\nreturn { counter = counter }')],
		{ entrySource: systemSource, programDomain: 'system' },
	);
	const cartSource = 'local s<const> = require("cart_state")\nreturn s.counter';
	const cartCompiled = compileLuaChunkToProgram(
		parseSource(cartSource, 'cart.lua'),
		[constModule('cart_state', 'bss counter: word\nreturn { counter = counter }')],
		{ entrySource: cartSource },
	);
	const finalized = linkTestBlua32Pair(systemCompiled, cartCompiled);
	assert.equal(finalized.systemImage.header.bssAddress, RAM_BASE);
	assert.equal(finalized.cartImage.header.bssAddress, RAM_BASE + 4);
	assert.equal(finalized.systemImage.header.bssByteCount, 4);
	assert.equal(finalized.cartImage.header.bssByteCount, 4);
	assert.deepEqual(encodeCompiledProgramObject(systemCompiled).sections.bss.symbols, [
		{ name: 'module:sys_state/bss:counter', offset: 0, byteCount: 4, alignment: 4 },
	]);
	assert.deepEqual(encodeCompiledProgramObject(cartCompiled).sections.bss.symbols, [
		{ name: 'module:cart_state/bss:counter', offset: 0, byteCount: 4, alignment: 4 },
	]);
	assert.equal(finalized.systemImage.functions.flatMap(fn => fn.kn).some(
		constant => constant !== null && typeof constant === 'object' && constant.kind === 'integer' && constant.word === RAM_BASE,
	), true);
	assert.equal(finalized.cartImage.functions.flatMap(fn => fn.kn).some(
		constant => constant !== null && typeof constant === 'object' && constant.kind === 'integer' && constant.word === RAM_BASE + 4,
	), true);
});

test('BLua .data declarations emit initialized RAM symbols and cold startup copies them as code', () => {
	const source = `
data counter: word = 17
return *counter, &counter
`;
	const compiled = compileSource(source, 'section_data.lua');
	const image = encodeCompiledProgramObject(compiled);
	assert.deepEqual(Array.from(image.sections.data.bytes), [17, 0, 0, 0]);
	assert.deepEqual(image.sections.data.symbols, [{
		name: 'module:section_data.lua/data:counter',
		offset: 0,
		byteCount: 4,
		alignment: 4,
	}]);
	assert.equal(image.link.constValueRelocs.some(reloc => reloc.kind === 'data_addr' && reloc.symbolIndex === 0), true);
	assert.equal(image.link.constValueRelocs.some(reloc => reloc.kind === 'data_lma_addr' && reloc.symbolIndex === 0), true);

	const memory = new Memory({ systemRom: new Uint8Array(0), cartridge: null }, PSX_MACHINE_SPEC.ramBytes);
	memory.writeMappedU32LE(RAM_BASE, 0x11223344);
	const result = runColdCompiled(compiled, memory);
	assert.deepEqual(result.values, [17, RAM_BASE].map(valueInteger));
	assert.equal(result.memory.readMappedU32LE(RAM_BASE), 17);
});

test('BLua static declaration words remain identifiers outside declaration shape', () => {
	const result = runCold(`
local struct = { [0] = 1 }
local bss = { [0] = 2 }
local data = { [0] = 1 }
local rodata = { [0] = 4 }
struct[0] = struct[0] + 1
bss[0] = bss[0] + 1
data[0] = data[0] + 1
rodata[0] = rodata[0] + 1
return struct[0], bss[0], data[0], rodata[0]
`, new Memory({ systemRom: new Uint8Array(0), cartridge: null }, PSX_MACHINE_SPEC.ramBytes));
	assert.deepEqual(result.values, [2, 3, 2, 5].map(valueInteger));
});

test('BLua .data storage is mutable through typed pointers and shifts .bss after initialized RAM', () => {
	const result = runCold(`
data value: word = 9
bss scratch: word
*scratch = *value + 5
*value = 21
return *value, *scratch, value, scratch
`);
	assert.deepEqual(result.values, [21, 14, RAM_BASE, RAM_BASE + 4].map(valueInteger));
	assert.equal(result.memory.readMappedU32LE(RAM_BASE), 21);
	assert.equal(result.memory.readMappedU32LE(RAM_BASE + 4), 14);
});

test('const modules export .data storage symbols without runtime module state', () => {
	const moduleSource = `
data counter: word = 12
return { counter = counter }
`;
	const entrySource = `
local state<const> = require("state")
local counter<const>: *word = state.counter
local before = *counter
*counter = 88
return before, *counter, state.counter
`;
	const compiled = compileWithConstModule(entrySource, 'state', moduleSource);
	const image = encodeCompiledProgramObject(compiled);
	assert.equal(compiled.moduleProtoMap.has('state'), false);
	assert.equal(compiled.staticModulePaths.includes('state'), false);
	assert.deepEqual(image.sections.data.symbols, [{
		name: 'module:state/data:counter',
		offset: 0,
		byteCount: 4,
		alignment: 4,
	}]);
	assert.equal(image.link.constValueRelocs.some(reloc => reloc.kind === 'data_addr' && reloc.symbolIndex === 0), true);
	const disasm = disassembleEntryFunction(compiled);
	assert.doesNotMatch(disasm, /\bCALLM?T?\b/);
	assert.doesNotMatch(disasm, /\b(?:TNEW|TDUP)\b/);
	assert.deepEqual(runColdCompiled(compiled).values, [12, 88, RAM_BASE].map(valueInteger));
});

test('linked system and cart const-module .data symbols resolve VMA and LMA ranges', () => {
	const systemSource = 'local s<const> = require("sys_data")\nreturn s.value';
	const systemCompiled = compileLuaChunkToProgram(
		parseSource(systemSource, 'system.lua'),
		[constModule('sys_data', 'data value: word = 10\nreturn { value = value }')],
		{ entrySource: systemSource, programDomain: 'system' },
	);
	const cartSource = 'local s<const> = require("cart_data")\nreturn s.value';
	const cartCompiled = compileLuaChunkToProgram(
		parseSource(cartSource, 'cart.lua'),
		[constModule('cart_data', 'data value: word = 20\nreturn { value = value }')],
		{ entrySource: cartSource },
	);
	const finalized = linkTestBlua32Pair(systemCompiled, cartCompiled);
	const systemDataLma = finalized.systemImage.header.dataLoadAddress;
	const cartDataLma = finalized.cartImage.header.dataLoadAddress;
	assert.equal(finalized.systemImage.header.dataAddress, RAM_BASE);
	assert.equal(finalized.cartImage.header.dataAddress, RAM_BASE + 4);
	assert.equal(finalized.cartImage.header.bssAddress, RAM_BASE + 8);
	assert.deepEqual(Array.from(finalized.systemImage.dataLoadBytes), [10, 0, 0, 0]);
	assert.deepEqual(Array.from(finalized.cartImage.dataLoadBytes), [20, 0, 0, 0]);
	assert.deepEqual(encodeCompiledProgramObject(systemCompiled).sections.data.symbols, [
		{ name: 'module:sys_data/data:value', offset: 0, byteCount: 4, alignment: 4 },
	]);
	assert.deepEqual(encodeCompiledProgramObject(cartCompiled).sections.data.symbols, [
		{ name: 'module:cart_data/data:value', offset: 0, byteCount: 4, alignment: 4 },
	]);
	assert.equal(finalized.systemImage.functions.flatMap(fn => fn.kn).some(
		constant => constant !== null && typeof constant === 'object' && constant.kind === 'integer' && constant.word === RAM_BASE,
	), true);
	assert.equal(finalized.cartImage.functions.flatMap(fn => fn.kn).some(
		constant => constant !== null && typeof constant === 'object' && constant.kind === 'integer' && constant.word === RAM_BASE + 4,
	), true);
	assert.equal(finalized.systemImage.functions.flatMap(fn => fn.kn).some(
		constant => constant !== null && typeof constant === 'object' && constant.kind === 'integer' && constant.word === systemDataLma,
	), true);
	assert.equal(finalized.cartImage.functions.flatMap(fn => fn.kn).some(
		constant => constant !== null && typeof constant === 'object' && constant.kind === 'integer' && constant.word === cartDataLma,
	), true);
});

test('BLua .rodata declarations emit CPU-readable ROM section symbols', () => {
	const source = `
rodata values: word[3] = { 11, 22, 33 }
return values[0], values[1], values[2], values
`;
	const compiled = compileSource(source, 'section_rodata.lua');
	const image = encodeCompiledProgramObject(compiled);
	assert.deepEqual(image.sections.rodata.symbols, [{
		name: 'module:section_rodata.lua/rodata:values',
		offset: 0,
		byteCount: 12,
		alignment: 4,
	}]);
	assert.deepEqual(Array.from(image.sections.rodata.bytes), [11, 0, 0, 0, 22, 0, 0, 0, 33, 0, 0, 0]);
	assert.equal(image.link.constValueRelocs.some(reloc => reloc.kind === 'rodata_addr' && reloc.symbolIndex === 0), true);
	const result = runColdCompiled(compiled);
	assert.deepEqual(result.values, [11, 22, 33, result.image.header.rodataAddress].map(valueInteger));
});

test('BLua .rodata typed storage preserves byte and halfword layout', () => {
	const source = `
rodata bytes: u8[3] = { 1, 2, 3 }
rodata halves: u16[2] = { 258, 772 }
return bytes[0], bytes[1], bytes[2], halves[0], halves[1], bytes, halves
`;
	const compiled = compileSource(source, 'section_rodata_widths.lua');
	const image = encodeCompiledProgramObject(compiled);
	assert.deepEqual(Array.from(image.sections.rodata.bytes), [1, 2, 3, 0, 2, 1, 4, 3]);
	assert.deepEqual(image.sections.rodata.symbols, [
		{ name: 'module:section_rodata_widths.lua/rodata:bytes', offset: 0, byteCount: 3, alignment: 1 },
		{ name: 'module:section_rodata_widths.lua/rodata:halves', offset: 4, byteCount: 4, alignment: 2 },
	]);
	const result = runColdCompiled(compiled);
	const bytesAddress = result.image.header.rodataAddress;
	assert.deepEqual(result.values, [1, 2, 3, 258, 772, bytesAddress, bytesAddress + 4].map(valueInteger));
});

for (const section of ['data', 'rodata'] as const) {
	for (const optLevel of [3] as const) {
		test(`O${optLevel}: .${section} floating initializers preserve scalar, array and struct layouts`, () => {
			const source = `
struct floating_record
	tag: u8
	single: f32
	double: f64
end
${section} scalar: f64 = -0.0
${section} singles: f32[3] = { 1 / 3, -0.0, 1 }
${section} doubles: f64[3] = { 1 / 3, -0.0, 1 }
${section} record: floating_record = { tag = 7, single = -1.5, double = 2.25 }
return *scalar, singles[0], singles[1], singles[2],
	doubles[0], doubles[1], doubles[2], record.tag, record.single, record.double
`;
			const compiled = compileLuaSource(source, 'floating_storage.lua', optLevel);
			const bytes = encodeCompiledProgramObject(compiled).sections[section].bytes;
			assert.deepEqual(Array.from({ length: bytes.length / 4 }, (_, index) => readLE32(bytes, index * 4)), [
				0, 0x80000000,
				0x3eaaaaab, 0x80000000, 0x3f800000,
				0x60000000, 0x3fd55555, 0, 0x80000000, 0, 0x3ff00000,
				7, 0xbfc00000, 0, 0x40020000,
			]);
			assert.deepEqual(runColdCompiled(compiled).values.map(numberToHost),
				[-0, Math.fround(1 / 3), -0, 1, Math.fround(1 / 3), -0, 1, 7, -1.5, 2.25]);
		});
	}
}

test('integer storage initializers still reject fractional numbers', () => {
	for (const section of ['data', 'rodata']) {
		assert.throws(() => compileSource(`${section} value: word = 1.5`), /must be a compile-time integer/);
	}
});

test('BLua static storage derives dimensions and initializer values from local constants', () => {
	const result = runCold(`
local count<const> = 3
rodata values: word[count] = { count, count + 1, count + 2 }
return #values, values[0], values[1], values[2]
`);
	assert.deepEqual(result.values, [3, 3, 4, 5].map(valueInteger));
});

test('BLua static storage derives dimensions from const-module fields', () => {
	const compiled = compileWithConstModule(`
local layout<const> = require('layout')
local cell_count<const> = layout.columns * layout.rows
bss cells: word[cell_count]
return #cells
`, 'layout', `
local columns<const> = 4
local rows<const> = 3
return { columns = columns, rows = rows }
`);
	assert.deepEqual(runColdCompiled(compiled).values, [12].map(valueInteger));
});

test('BLua static storage exposes exported array dimensions to const-module consumers', () => {
	const entrySource = `return require('consumer')`;
	const consumerSource = `
local storage<const> = require('storage')
return #storage.scratch + #storage.values + #storage.labels
`;
	const compiled = compileLuaChunkToProgram(
		parseSource(entrySource, 'entry.lua'),
		[
			constModule('storage', `
bss scratch: word[2]
data values: word[3] = { 1, 2, 3 }
rodata labels: string[] = { 'ONE', 'TWO', 'THREE', 'FOUR' }
return {
	scratch = scratch,
	values = values,
	labels = labels,
}
`),
			{ path: 'consumer', chunk: parseSource(consumerSource, 'consumer.lua'), source: consumerSource },
		],
		{ entrySource, programDomain: 'system' },
	);
	assert.deepEqual(runColdCompiled(compiled).values, [9].map(valueInteger));
});

test('BLua .rodata records infer array length and load immutable string fields without tables', () => {
	const source = `
struct monitor_command
	name: string
	usage: string
	kind: u8
end
rodata commands: monitor_command[] = {
	{ name = 'CLS', usage = 'CLS', kind = 1 },
	{ name = 'MEM', usage = 'MEM <HEX ADDRESS> [WORDS]', kind = 2 },
}
return #commands, commands[0].name == 'CLS', #commands[1].usage, commands[1].kind, sizeof(monitor_command)
`;
	const compiled = compileSource(source, 'rodata_records.lua');
	const image = encodeCompiledProgramObject(compiled);
	assert.deepEqual(image.link.storageRelocs, [
		{ kind: 'string', byteOffset: 0, constIndex: readLE32(image.sections.rodata.bytes, 0) },
		{ kind: 'string', byteOffset: 4, constIndex: readLE32(image.sections.rodata.bytes, 4) },
		{ kind: 'string', byteOffset: 12, constIndex: readLE32(image.sections.rodata.bytes, 12) },
		{ kind: 'string', byteOffset: 16, constIndex: readLE32(image.sections.rodata.bytes, 16) },
	]);
	const disassembly = disassembleEntryFunction(compiled);
	assert.match(disassembly, /MOVIS/);
	assert.doesNotMatch(disassembly, /\b(?:TNEW|TDUP)\b/);
	assert.deepEqual(runColdCompiled(compiled).values, [valueInteger(2), valueBool(true), valueInteger(25), valueInteger(2), valueInteger(12)]);
});

test('cart linking remaps const references stored in physical cart .rodata', () => {
	const recordSource = (text: string) => `
struct label
	text: string
end
rodata labels: label[] = { { text = '${text}' } }
return labels[0].text
`;
	const systemSource = recordSource('SYSTEM');
	const system = compileLuaChunkToProgram(
		parseSource(systemSource, 'system_rodata_record.lua'),
		[],
		{ entrySource: systemSource, programDomain: 'system' },
	);
	const cartSource = recordSource('CART');
	const cart = compileLuaChunkToProgram(
		parseSource(cartSource, 'cart_rodata_record.lua'),
		[],
		{ entrySource: cartSource, programDomain: 'cart' },
	);
	const finalized = linkTestBlua32Pair(system, cart);
	assert.equal(finalized.systemImage.strings.get(readLE32(finalized.systemImage.rodataBytes, 0)), 'SYSTEM');
	assert.equal(finalized.cartImage.strings.get(readLE32(finalized.cartImage.rodataBytes, 0)), 'CART');
});

test('const modules export .rodata storage symbols without runtime module state', () => {
	const moduleSource = `
rodata values: word[2] = { 5, 6 }
return { values = values }
`;
	const entrySource = `
local data<const> = require("data")
local values<const>: *word = data.values
return values[0], values[1], data.values
`;
	const compiled = compileWithConstModule(entrySource, 'data', moduleSource);
	const image = encodeCompiledProgramObject(compiled);
	assert.equal(compiled.moduleProtoMap.has('data'), false);
	assert.equal(compiled.staticModulePaths.includes('data'), false);
	assert.deepEqual(image.sections.rodata.symbols, [{
		name: 'module:data/rodata:values',
		offset: 0,
		byteCount: 8,
		alignment: 4,
	}]);
	assert.equal(image.link.constValueRelocs.some(reloc => reloc.kind === 'rodata_addr' && reloc.symbolIndex === 0), true);
	const disasm = disassembleEntryFunction(compiled);
	assert.doesNotMatch(disasm, /\bCALLM?T?\b/);
	assert.doesNotMatch(disasm, /\b(?:TNEW|TDUP)\b/);
	const result = runColdCompiled(compiled);
	assert.deepEqual(result.values, [5, 6, result.image.header.rodataAddress].map(valueInteger));
});

test('linked system and cart const-module .rodata symbols resolve against their ROM ranges', () => {
	const systemSource = 'local s<const> = require("sys_data")\nreturn s.values';
	const systemCompiled = compileLuaChunkToProgram(
		parseSource(systemSource, 'system.lua'),
		[constModule('sys_data', 'rodata values: word[1] = { 10 }\nreturn { values = values }')],
		{ entrySource: systemSource, programDomain: 'system' },
	);
	const cartSource = 'local s<const> = require("cart_data")\nreturn s.values';
	const cartCompiled = compileLuaChunkToProgram(
		parseSource(cartSource, 'cart.lua'),
		[constModule('cart_data', 'rodata values: word[1] = { 20 }\nreturn { values = values }')],
		{ entrySource: cartSource },
	);
	const finalized = linkTestBlua32Pair(systemCompiled, cartCompiled);
	const systemRodataAddr = finalized.systemImage.header.rodataAddress;
	const cartRodataAddr = finalized.cartImage.header.rodataAddress;
	assert.deepEqual(Array.from(finalized.systemImage.rodataBytes), [10, 0, 0, 0]);
	assert.deepEqual(Array.from(finalized.cartImage.rodataBytes), [20, 0, 0, 0]);
	assert.deepEqual(encodeCompiledProgramObject(systemCompiled).sections.rodata.symbols, [
		{ name: 'module:sys_data/rodata:values', offset: 0, byteCount: 4, alignment: 4 },
	]);
	assert.deepEqual(encodeCompiledProgramObject(cartCompiled).sections.rodata.symbols, [
		{ name: 'module:cart_data/rodata:values', offset: 0, byteCount: 4, alignment: 4 },
	]);
	assert.equal(finalized.systemImage.functions.flatMap(fn => fn.kn).some(
		constant => constant !== null && typeof constant === 'object' && constant.kind === 'integer' && constant.word === systemRodataAddr,
	), true);
	assert.equal(finalized.cartImage.functions.flatMap(fn => fn.kn).some(
		constant => constant !== null && typeof constant === 'object' && constant.kind === 'integer' && constant.word === cartRodataAddr,
	), true);
});

test('BLua .rodata storage rejects writes at compile time', () => {
	assert.throws(
		() => compileSource('rodata values: word[1] = { 1 }\nvalues[0] = 2\nreturn values[0]', 'rodata_write.lua'),
		/Cannot assign to \.rodata storage/,
	);
});
