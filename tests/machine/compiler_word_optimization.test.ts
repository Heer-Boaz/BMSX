import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { CPU_CAUSE_CODE_INTEGER_DIVIDE_BY_ZERO } from '../../machine/ts/spec/blua32/cop0';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { buildBlua32Image } from '../../toolchain/ts/rompack/blua32_image_builder';
import { createTestSystemCpu, disassembleTestBlua32Functions, writeTestBlua32Rom } from '../helpers/blua32';
import { runCpuWithinBudget, runGuestToHalt } from '../helpers/cpu_execution';
import { BASE_FIRMWARE_MODULES } from '../helpers/firmware_modules';
import { linkManagedTestSystem } from '../helpers/managed_system';

function wordImage(source: string, optLevel: 0 | 3) {
	const modules = [['main', 'module<entry>\nhalt_until_irq'], ['words', source],
		['irq', 'halt_until_irq'], ['exception', 'halt_until_irq']];
	return buildBlua32Image({ domain: 'system', luaModules: modules.map(([path, source]) => ({
		path, source, displayPath: path + '.lua', chunk: parseLuaChunk(source, path).chunk,
	})), generatedLuaModules: [], loadAddress: 0x100, ramByteCount: PSX_MACHINE_SPEC.ramBytes, optLevel,
		traceStatements: 'erase', resetModule: 'words', irqModule: 'irq', exceptionModule: 'exception', biosExports: [] });
}

for (const optLevel of [0, 3] as const) test(`constant flow joins diamonds and revisits loop backedges at O${optLevel}`, () => {
	const built = wordImage(`
bss input: word[2]
bss observed: word[4]
local selected, shared
if input[0] == 0 then selected, shared = 11, 17
else selected, shared = 13, 17 end
observed[0] = selected + shared
local counter = input[1]
local total = 0
repeat
	total = total + selected + 5
	if (counter & 1) == 0 then selected = 3 else selected = 7 end
	if counter == 0 then break end
	counter = counter - 1
until false
observed[1], observed[2], observed[3] = total, selected, shared + 1
halt_until_irq
`, optLevel);
	const address = (name: string) => built.linked.layout.header.bssAddress
		+ built.object.sections.bss.symbols.find(row => row.name === `module:words/bss:${name}`)!.offset;
	for (const [counter, total] of [[0, 16], [1, 28], [4, 56]]) for (const branch of [0, 1]) {
		const { cpu, memory } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(built.linked) });
		memory.writeMappedWord(address('input'), branch);
		memory.writeMappedWord(address('input') + 4, counter);
		runGuestToHalt(cpu, 100_000);
		assert.deepEqual(Array.from({ length: 4 }, (_, index) => memory.readMappedWord(address('observed') + index * 4)),
			[28 + branch * 2, total + branch * 2, 3, 18]);
	}
});

for (const optLevel of [0, 3] as const) test(`available expressions preserve sibling paths and loop-carried words at O${optLevel}`, () => {
	const built = wordImage(`
bss input: word[3]
bss observed: word[5]
local value = input[0]
local other = input[1]
local prior = value + other
local selected
if input[2] == 0 then
	value = value + 7
	selected = value + other
else
	selected = value + other
end
observed[0], observed[1], observed[2] = prior, selected, value + other
local total = 0
for i = 1, 4 do
	local repeated = value + other
	total = total + repeated
	if i == 2 then value = value + 3 end
end
observed[3], observed[4] = total, value + other
halt_until_irq
`, optLevel);
	const address = (name: string) => built.linked.layout.header.bssAddress
		+ built.object.sections.bss.symbols.find(row => row.name === `module:words/bss:${name}`)!.offset;
	for (const branch of [0, 1]) {
		const { cpu, memory } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(built.linked) });
		[13, 5, branch].forEach((word, i) => memory.writeMappedWord(address('input') + i * 4, word));
		runGuestToHalt(cpu, 100_000);
		const selected = branch === 0 ? 25 : 18;
		assert.deepEqual(Array.from({ length: 5 }, (_, i) => memory.readMappedWord(address('observed') + i * 4)),
			[18, selected, selected, selected * 4 + 6, selected + 3]);
	}
});

for (const optLevel of [0, 3] as const) test(`word lowering preserves overflow, float bits and raw pair copies at O${optLevel}`, () => {
	const built = wordImage(`
struct raw_record
	item: value
end
bss input: word[4]
bss observed: word[20]
local first_word = input[0]
local second_word = first_word
local value = second_word * 8
observed[0], observed[1] = value, blua32.tag(value)
value = 0x80000000 * input[0]
observed[2], observed[3] = value, blua32.tag(value)
local number = blua32.float_from_bits(input[1])
number = number * 8
observed[4], observed[5] = blua32.payload(number), blua32.tag(number)
local pair = blua32.value_from_words(input[2], input[3])
local first = pair
local second = first
observed[6], observed[7] = blua32.payload(second), blua32.tag(second)
observed[8], observed[9] = blua32.payload(second), blua32.tag(second)
local source<const>: *pair = &observed + 24
local destination<const>: *pair = &observed + 32
destination[0] = source[0]
local target<const>: *raw_record = &observed + 32
local loaded = target.item
observed[10], observed[11] = blua32.payload(loaded), blua32.tag(loaded)
local sum_bits = blua32.fadd_bits(input[1], input[1])
observed[12], observed[13] = sum_bits, blua32.tag(sum_bits)
local quotient, residue = blua32.idiv(first_word, 8), blua32.imod(first_word, 8)
observed[14], observed[15] = quotient, blua32.tag(quotient)
observed[16], observed[17] = residue, blua32.tag(residue)
local converted = blua32.itof_bits(first_word)
observed[18], observed[19] = converted, blua32.tag(converted)
halt_until_irq
`, optLevel);
	if (optLevel === 3) {
		const listing = disassembleTestBlua32Functions({ image: built.linked.layout, symbols: built.linked.symbols }, built.linked.symbols.functionAddresses);
		assert.doesNotMatch(listing, /\bMUL\b/, 'proven integer power-of-two products use the word shift datapath');
		assert.match(listing, /\bSHL\b/);
		assert.match(listing, /\bFMUL\b/, 'binary32 multiplication keeps its numeric semantics');
	}
	const address = (name: string) => built.linked.layout.header.bssAddress
		+ built.object.sections.bss.symbols.find(row => row.name === `module:words/bss:${name}`)!.offset;
	for (const input of [0x40000001, 0xffffffff, 0x80000000]) {
		const { cpu, memory } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(built.linked) });
		[ input, 0x3fc00000, 0xffa12345, 0x12340004 ].forEach((word, i) => memory.writeMappedWord(address('input') + i * 4, word));
		runGuestToHalt(cpu, 100_000);
		assert.equal(cpu.isHaltedUntilIrq(), true);
		const integer = input | 0, quotient = Math.floor(integer / 8);
		const floatBits = new Uint32Array(new Float32Array([integer]).buffer)[0];
		assert.deepEqual(Array.from({ length: 20 }, (_, i) => memory.readMappedWord(address('observed') + i * 4)),
			[Math.imul(input, 8) >>> 0, 3, Math.imul(input, 0x80000000) >>> 0, 3, 0x41400000, 4,
				0xffa12345, 0x12340004, 0xffa12345, 0x12340004, 0xffa12345, 0x12340004,
				0x40400000, 3, quotient >>> 0, 3, integer - quotient * 8, 3, floatBits, 3]);
	}
});

for (const optLevel of [0, 3] as const) test(`discarded integer division still enters the exception vector at O${optLevel}`, () => {
	for (const expression of ['17 // 0', 'blua32.idiv(17, 0)']) {
		const built = wordImage(`local unused = ${expression}\nhalt_until_irq`, optLevel);
		const { cpu } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(built.linked) });
		assert.equal(runCpuWithinBudget(cpu, 100_000), RunResult.Halted);
		const state = cpu.captureRuntimeState();
		assert.equal(state.exceptionActive, true);
		assert.equal(state.causeWord, CPU_CAUSE_CODE_INTEGER_DIVIDE_BY_ZERO);
	}
});

for (const optLevel of [0, 3] as const) test(`ordinary Lua word optimization retains faults, tuples, captured cells and GC roots at O${optLevel}`, () => {
	const linked = linkManagedTestSystem(`
bss word_test_result: u32
bss word_test_progress: u32
bss word_test_values: word[6]
require('base')
*word_test_progress = 1
word_identity = function(...) return ... end
word_collect = function() collectgarbage('collect') end
local function scaled(value)
	local a = value
	local b = a
	return b * 8
end
local first, second = scaled(0x40000001), scaled(-1)
word_test_values[0], word_test_values[1] = blua32.payload(first), blua32.tag(first)
word_test_values[2], word_test_values[3] = blua32.payload(second), blua32.tag(second)
*word_test_progress = 10
assert(first == 8 and second == -8)
local fractional = scaled(word_identity(1.5))
word_test_values[4], word_test_values[5] = blua32.payload(fractional), blua32.tag(fractional)
*word_test_progress = 11
assert(fractional == 12 and blua32.tag(fractional) == 4)
*word_test_progress = 2
local ok = pcall(function(value) local unused = value * 8; return 17 end, {})
assert(not ok)
*word_test_progress = 3
ok = pcall(function(value) local unused = value // 2; return 19 end, {})
assert(not ok)
*word_test_progress = 4
local function branch(choice)
	local value
	if choice == 1 then value = true
	elseif choice == 2 then value = false
	elseif choice == 3 then value = 2.5
	elseif choice == 4 then value = {marker = 41}
	else value = nil end
	local copied = value
	word_collect()
	return word_identity(copied, 37, nil)
end
for i = 1, 5 do
	local value, integer, missing = branch(i)
	assert(integer == 37 and missing == nil)
	if i == 1 then assert(value == true and blua32.tag(value) == 2)
	elseif i == 2 then assert(value == false and blua32.tag(value) == 1)
	elseif i == 3 then assert(value == 2.5 and blua32.tag(value) == 4)
	elseif i == 4 then assert(value.marker == 41 and blua32.tag(value) == 6)
	else assert(value == nil and blua32.tag(value) == 0) end
end
*word_test_progress = 5
local value = 13
local function read() return value end
local function replace(next_value) value = next_value end
local escaped = word_identity(read)
replace(false)
word_collect()
assert(escaped() == false)
*word_test_progress = 6
replace({marker = 53})
word_collect()
assert(escaped().marker == 53)
*word_test_progress = 7
for i = 1, 8 do
	if i % 2 == 0 then value = true else value = i * 8 end
	local copied = value
	word_collect()
	assert(escaped() == copied)
end
*word_test_result = 1
halt_until_irq
`, optLevel, [...BASE_FIRMWARE_MODULES, { path: 'tty/console', source: 'return {}' }]);
	const runtime = new Runtime({ systemRomBytes: writeTestBlua32Rom(linked), cartridgeSlots: [null, null], machineModel: PSX_MACHINE_SPEC }, {
		sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
	});
	runtime.boot();
	const { cpu, memory } = runtime.machine;
	const address = (name: string) => linked.layout.header.bssAddress
		+ linked.object.sections.bss.symbols.find(row => row.name === `module:main/bss:${name}`)!.offset;
	try { runGuestToHalt(cpu, 20_000_000); }
	catch (error) {
		const state = cpu.captureRuntimeState();
		const values = Array.from({ length: 6 }, (_, i) => memory.readMappedWord(address('word_test_values') + 4 * i));
		throw new Error(`word scenario stopped at stage ${memory.readMappedWord(address('word_test_progress'))}, PC ${cpu.pc}, cause ${state.causeWord}, EPC ${state.epcWord}, values ${values.join(',')}`, { cause: error });
	}
	assert.equal(cpu.isHaltedUntilIrq(), true);
	assert.equal(memory.readMappedWord(address('word_test_result')), 1);
});
