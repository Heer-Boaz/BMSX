import assert from 'node:assert/strict';
import test from 'node:test';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { buildBlua32Image } from '../../toolchain/ts/rompack/blua32_image_builder';
import { parseLuaChunk } from '../helpers/cpu_test_harness';
import { createTestSystemCpu, writeTestBlua32Rom } from '../helpers/blua32';

for (const fromMemory of [true, false]) for (const optLevel of [0, 3] as const)
test(`hardware leaf preserves both raw words of a ${fromMemory ? 'typed field' : 'constructed pair'} at O${optLevel}`, () => {
	const address = 0x08200000;
	const reset = `
struct input_record
	prefix: word
	item: value
end
local record<const>: *input_record = ${address}
local output<const>: *word = ${address + 16}
local v = ${fromMemory ? 'record.item' : 'blua32.value_from_words(output[-2], output[-1])'}
output[0], output[1] = blua32.payload(v), blua32.tag(v)
if blua32.tag(v) == 2 then output[2] = blua32.payload(v) end
if blua32.tag(v) == 0 then output[2] = blua32.payload(v) end
halt_until_irq
`;
	const modules = [['entry', 'module<entry>\nreturn'], ['reset', reset], ['irq', 'halt_until_irq'], ['exception', 'halt_until_irq']];
	const { linked } = buildBlua32Image({
		domain: 'system', luaModules: modules.map(([path, source]) => ({ path, displayPath: path, source, chunk: parseLuaChunk(source, path) })),
		generatedLuaModules: [], loadAddress: 0x100, ramByteCount: PSX_MACHINE_SPEC.ramBytes, optLevel,
		traceStatements: 'erase', resetModule: 'reset', irqModule: 'irq', exceptionModule: 'exception', biosExports: [],
	});
	for (const tag of [0x12340004, 2, 0]) {
		const { cpu, memory } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(linked) });
		memory.writeRamRecordWord(address + 8, 0xffa12345);
		memory.writeRamRecordWord(address + 12, tag);
		cpu.run(4096);
		assert.deepEqual([memory.readMappedWord(address + 16), memory.readMappedWord(address + 20)], [0xffa12345, tag]);
		if (tag === 0 || tag === 2) assert.equal(memory.readMappedWord(address + 24), 0xffa12345);
	}
});

test('a direct call to a word firmware export packs operands from the caller frame', () => {
	const output = 0x08200000;
	const modules = [
		['probe', `module<const>
local exchange<const> = function(first, second)
	local observed<const>: *u32 = ${output}
	observed[0], observed[1] = first, second
	return second, first
end
return { exchange = exchange }`],
		['reset', `local firmware<const> = require('probe')
local observed<const>: *u32 = ${output}
local a, b = firmware.exchange(41, 97)
observed[2], observed[3] = a, b
local forward<const> = function(payload, tag)
	local pair = blua32.value_from_words(payload, tag)
	return firmware.exchange(blua32.payload(pair), blua32.tag(pair))
end
local c, d = forward(125, 7)
observed[4], observed[5] = c, d
observed[6], observed[7] = blua32.tag(c), blua32.tag(d)
local e, f = firmware.exchange(firmware.exchange(87, 29))
observed[8], observed[9] = e, f
halt_until_irq`],
		['entry', 'module<entry>\nreturn'], ['irq', 'halt_until_irq'], ['exception', 'halt_until_irq'],
	];
	const { linked } = buildBlua32Image({
		domain: 'system', luaModules: modules.map(([path, source]) => ({ path, displayPath: path, source, chunk: parseLuaChunk(source, path) })),
		generatedLuaModules: [], loadAddress: 0x100, ramByteCount: PSX_MACHINE_SPEC.ramBytes, optLevel: 0,
		traceStatements: 'erase', resetModule: 'reset', irqModule: 'irq', exceptionModule: 'exception',
		biosExports: [{ path: 'probe', exportPathKey: 'exchange', softwareResults: 2 }],
	});
	const { cpu, memory } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(linked) });
	cpu.run(4096);
	assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => memory.readMappedWord(output + 4 * i)), [29, 87, 97, 41, 7, 125, 3, 3, 87, 29]);
});

for (const result of ['local a, b = ...; return a, b', 'return ...']) test(`a bounded variadic activation retains incoming pairs across a nested call: ${result}`, () => {
	const output = 0x08200000;
	const library = `module<const>
local save<const> = function(v)
 local observed<const>: *u32 = ${output}
 observed[0] = blua32.payload(v)
end
local relay<const> = function(first, ...)
	save(first)
	${result}
end
return { relay = relay, save = save }`;
	const reset = `local relay<const> = require('probe').relay
local observed<const>: *u32 = ${output}
local pair = blua32.value_from_words(371, 7)
local a, b = relay(17, pair, 93)
observed[1], observed[2], observed[3] = blua32.payload(a), blua32.tag(a), b
local missing = relay(31)
observed[4] = blua32.tag(missing)
halt_until_irq`;
	const modules = [['probe', library], ['entry', 'module<entry>\nreturn'], ['reset', reset], ['irq', 'halt_until_irq'], ['exception', 'halt_until_irq']];
	const { linked } = buildBlua32Image({
		domain: 'system', luaModules: modules.map(([path, source]) => ({ path, displayPath: path, source, chunk: parseLuaChunk(source, path) })),
		generatedLuaModules: [], loadAddress: 0x100, ramByteCount: PSX_MACHINE_SPEC.ramBytes, optLevel: 0,
		traceStatements: 'erase', resetModule: 'reset', irqModule: 'irq', exceptionModule: 'exception', biosExports: [],
	});
	const { cpu, memory } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(linked) });
	memory.writeRamRecordWord(output + 16, 1);
	cpu.run(10000);
	assert.deepEqual([0, 1, 2, 3, 4].map(i => memory.readMappedWord(output + 4 * i)), [31, 371, 7, 93, 0]);
});

test('a private call receives a relocated BSS address as an Integer word, not its placeholder', () => {
	const output = 0x08200000;
	const modules = [
		['probe', `module<const>
local advance<const> = function(address, words)
	return address + 4 * words
end
return { advance = advance }`],
		['reset', `local advance<const> = require('probe').advance
bss cells: u32[3]
local used<const> = advance(&cells, 2)
local end_cell<const>: *u32 = used
*end_cell = 91
local out<const>: *u32 = ${output}
out[0], out[1], out[2] = cells[2], used - &cells, blua32.tag(used)
halt_until_irq`],
		['entry', 'module<entry>\nreturn'], ['irq', 'halt_until_irq'], ['exception', 'halt_until_irq'],
	];
	const { linked } = buildBlua32Image({
		domain: 'system', luaModules: modules.map(([path, source]) => ({ path, displayPath: path, source, chunk: parseLuaChunk(source, path) })),
		generatedLuaModules: [], loadAddress: 0x100, ramByteCount: PSX_MACHINE_SPEC.ramBytes, optLevel: 0,
		traceStatements: 'erase', resetModule: 'reset', irqModule: 'irq', exceptionModule: 'exception', biosExports: [],
	});
	const { cpu, memory } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(linked) });
	cpu.run(4096);
	assert.deepEqual([0, 4, 8].map(i => memory.readMappedWord(output + i)), [91, 8, 3]);
});

test('a private result can prove the argument wire of a different callee before numeric lowering', () => {
	const output = 0x08200000;
	const modules = [
		['probe', `module<const>
local identity<const> = function(word) return word end
local twice<const> = function(word) return word + word end
local apply<const> = function(word)
	local first<const> = identity(word)
	local second<const> = twice(first)
	return second
end
return { apply = apply, identity = identity, twice = twice }`],
		['reset', `local probe<const> = require('probe')
local out<const>: *word = ${output}
local result<const> = probe.apply(out[0])
out[1], out[2] = result, blua32.tag(result)
halt_until_irq`],
		['entry', 'module<entry>\nreturn'], ['irq', 'halt_until_irq'], ['exception', 'halt_until_irq'],
	];
	// No BIOS dynamic number routine is installed: the memory load's Integer
	// representation must reach twice through both an input and a return.
	const { linked } = buildBlua32Image({
		domain: 'system', luaModules: modules.map(([path, source]) => ({ path, displayPath: path, source, chunk: parseLuaChunk(source, path) })),
		generatedLuaModules: [], loadAddress: 0x100, ramByteCount: PSX_MACHINE_SPEC.ramBytes, optLevel: 0,
		traceStatements: 'erase', resetModule: 'reset', irqModule: 'irq', exceptionModule: 'exception', biosExports: [],
	});
	const { cpu, memory } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(linked) });
	memory.writeRamRecordWord(output, 47);
	cpu.run(4096);
	assert.deepEqual([4, 8].map(i => memory.readMappedWord(output + i)), [94, 3]);
});
