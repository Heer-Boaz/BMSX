import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { buildBlua32Image } from '../../toolchain/ts/rompack/blua32_image_builder';
import { createTestSystemCpu, writeTestBlua32Rom } from '../helpers/blua32';
import { runGuestToHalt } from '../helpers/cpu_execution';
import { BASE_FIRMWARE_MODULES } from '../helpers/firmware_modules';
import { linkManagedTestSystem } from '../helpers/managed_system';

const output = 0x08200000;
// Observable stores keep each helper above the inliner's size budget. The
// test must exercise a real call boundary and its argument/result wires.
const trace = `local trace<const>: *u32 = ${output + 1024}\n`
	+ Array.from({ length: 64 }, (_, i) => `trace[${i}] = ${i + 1}`).join('\n');

for (const optLevel of [0, 3] as const) test(`typed borrowed helpers preserve scalar tags through a raw firmware entry at O${optLevel}`, () => {
	const probe = `module<const>
local select<const> = function(flag, yes, no)
${trace}
	if flag then return yes end
	return no
end
local boolean<const> = function(flag)
${trace}
	return flag
end
local positive<const> = function()
${trace}
	return true
end
local negative<const> = function()
${trace}
	return false
end
local tail<const> = function(flag)
${trace}
	local result = boolean(flag)
	return result
end
local tuple<const> = function(flag, empty)
${trace}
	return flag, 1.5, 17, empty, -1
end
local run<const> = function(number)
	local observed<const>: *u32 = ${output}
	local mixed = number
	if number < 0 then mixed = true end
	observed[0] = blua32.tag(mixed)
	-- This formal owns an Integer home before it becomes Boolean. The
	-- mixed projection above also requires an activation for this entry.
	number = number > 0
	observed[1] = select(number, 17, 31)
	local result = tail(number)
	observed[2], observed[3] = blua32.tag(result), blua32.payload(result)
	local joined = (number and positive or negative)()
	observed[4], observed[5] = blua32.tag(joined), blua32.payload(joined)
	local a, b, c, d, e, missing = tuple(number, nil)
	observed[6], observed[7] = blua32.tag(a), blua32.payload(a)
	observed[8], observed[9] = blua32.tag(b), blua32.payload(b)
	observed[10] = blua32.tag(c)
	observed[11], observed[12] = blua32.tag(d), blua32.payload(d)
	observed[13], observed[14] = blua32.tag(e), blua32.payload(e)
	observed[15] = blua32.tag(missing)
	return blua32.tag(result)
end
local raw_boolean<const> = function(number)
${trace}
	return number > 0
end
local raw_boxed_boolean<const> = function(number)
${trace}
	number = number > 0
	return number
end
local raw_nil<const> = function()
${trace}
	return nil
end
return { run = run, raw_boolean = raw_boolean, raw_boxed_boolean = raw_boxed_boolean, raw_nil = raw_nil,
	internal = { select = select, boolean = boolean, positive = positive, negative = negative, tail = tail, tuple = tuple } }
`;
	const reset = `local probe<const> = require('probe')
local observed<const>: *u32 = ${output}
local input<const>: *i32 = ${output + 512}
local result = probe.run(*input)
observed[16], observed[17] = result, blua32.tag(result)
local raw_boolean = probe.raw_boolean(*input)
observed[18], observed[19] = raw_boolean, blua32.tag(raw_boolean)
local raw_boxed = probe.raw_boxed_boolean(*input)
observed[20], observed[21] = raw_boxed, blua32.tag(raw_boxed)
local raw_nil = probe.raw_nil()
observed[22], observed[23] = raw_nil, blua32.tag(raw_nil)
halt_until_irq`;
	const modules = [['probe', probe], ['reset', reset], ['main', 'module<entry>\nreturn'],
		['irq', 'halt_until_irq'], ['exception', 'halt_until_irq']];
	const { linked } = buildBlua32Image({ domain: 'system', luaModules: modules.map(([path, source]) => ({
		path, source, displayPath: path, chunk: parseLuaChunk(source, path).chunk,
	})), generatedLuaModules: [], loadAddress: 0x100, ramByteCount: PSX_MACHINE_SPEC.ramBytes, optLevel,
		traceStatements: 'erase', resetModule: 'reset', irqModule: 'irq', exceptionModule: 'exception',
		biosExports: ['run', 'raw_boolean', 'raw_boxed_boolean', 'raw_nil'].map(exportPathKey => ({ path: 'probe', exportPathKey, softwareResults: 1 })) });
	for (const number of [7, -7]) {
		const { cpu, memory } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(linked) });
		memory.writeMappedWord(output + 512, number >>> 0);
		runGuestToHalt(cpu, 100_000);
		const booleanTag = number > 0 ? 2 : 1;
		assert.deepEqual(Array.from({ length: 24 }, (_, i) => memory.readMappedWord(output + 4 * i)),
			[number > 0 ? 3 : 2, number > 0 ? 17 : 31, booleanTag, 0, booleanTag, 0,
				booleanTag, 0, 4, 0x3fc00000, 3, 0, 0, 3, 0xffffffff, 0, booleanTag, 3,
				0, 3, 0, 3, 0, 3]);
		assert.deepEqual([0, 63].map(i => memory.readMappedWord(output + 1024 + 4 * i)), [1, 64]);
	}
});

for (const optLevel of [0, 3] as const) test(`tag guards preserve raw Boolean and nil payloads through copies and calls at O${optLevel}`, () => {
	const helpers = `module<const>
${['true', 'false', 'nil'].map(kind => `local keep_${kind}<const> = function(value)
${trace}
	return value
end
local inspect_${kind}<const> = function(value)
${trace}
	return blua32.payload(value), blua32.tag(value)
end`).join('\n')}
return { keep_true = keep_true, keep_false = keep_false, keep_nil = keep_nil,
	inspect_true = inspect_true, inspect_false = inspect_false, inspect_nil = inspect_nil }
`;
	const branch = (kind: string) => `local payload, tag = helpers.inspect_${kind}(value)
		io[5], io[6] = payload, tag
		local copied = value
		for i = 1, 2 do
			if io[4] == 0 then copied = helpers.keep_${kind}(copied)
			else copied = helpers.keep_${kind}(value) end
		end
		io[2], io[3] = blua32.payload(copied), blua32.tag(copied)`;
	const reset = `local helpers<const> = require('raw_values')
local io<const>: *u32 = ${output}
local value = blua32.value_from_words(io[0], io[1])
if blua32.tag(value) == 2 then
	${branch('true')}
elseif blua32.tag(value) == 1 then
	${branch('false')}
elseif blua32.tag(value) == 0 then
	${branch('nil')}
end
halt_until_irq`;
	const modules = [['raw_values', helpers], ['reset', reset], ['main', 'module<entry>\nreturn'],
		['irq', 'halt_until_irq'], ['exception', 'halt_until_irq']];
	const { linked } = buildBlua32Image({ domain: 'system', luaModules: modules.map(([path, source]) => ({
		path, source, displayPath: path, chunk: parseLuaChunk(source, path).chunk,
	})), generatedLuaModules: [], loadAddress: 0x100, ramByteCount: PSX_MACHINE_SPEC.ramBytes, optLevel,
		traceStatements: 'erase', resetModule: 'reset', irqModule: 'irq', exceptionModule: 'exception', biosExports: [] });
	for (const tag of [2, 1, 0]) for (const selector of [0, 1]) {
		const { cpu, memory } = createTestSystemCpu({ romBytes: writeTestBlua32Rom(linked) });
		memory.writeMappedWord(output, 0xffa12345);
		memory.writeMappedWord(output + 4, tag);
		memory.writeMappedWord(output + 16, selector);
		runGuestToHalt(cpu, 100_000);
		assert.deepEqual([memory.readMappedWord(output + 8), memory.readMappedWord(output + 12)],
			[0xffa12345, tag], `raw tag ${tag}, branch ${selector}`);
		assert.deepEqual([memory.readMappedWord(output + 20), memory.readMappedWord(output + 24)],
			[0xffa12345, tag], `guarded argument tag ${tag}`);
	}
});

for (const optLevel of [0, 3] as const) test(`joined scalar callees preserve distinct result types and live references at O${optLevel}`, () => {
	const managedTrace = trace.replace(`${output + 1024}`, 'scalar_abi_trace');
	const helpers = `module<const>
bss scalar_abi_trace: u32[64]
local heap<const> = require('kernel/gc_full')
local boolean<const> = function()
${managedTrace}
	return true
end
local integer<const> = function()
${managedTrace}
	return 18
end
local keep_table<const> = function(value)
${managedTrace}
	heap.collect_full()
	return value
end
local keep_string<const> = function(value)
${managedTrace}
	heap.collect_full()
	return value
end
return { boolean = boolean, integer = integer, keep_table = keep_table, keep_string = keep_string }
`;
	const source = `
bss scalar_abi_result: u32
data scalar_abi_input: u32 = 17
require('base')
local helpers<const> = require('scalar_values')
for i = 0, 1 do
	local result = (i == 0 and helpers.integer or helpers.boolean)()
	if i == 0 then assert(result == 18 and blua32.tag(result) == 3)
	else assert(result == true and blua32.tag(result) == 2) end
end
local table_value = helpers.keep_table({marker = 71})
-- Reclaiming an object clears its kind byte even before its memory is
-- reused. This checks survival rather than merely reading stale contents.
local kind<const>: *u8 = blua32.payload(table_value)
assert(*kind == 6)
assert(table_value.marker == 71 and blua32.tag(table_value) == 6)
local input<const>: *u32 = scalar_abi_input
local string_value = helpers.keep_string('retained-' .. *input)
assert(string_value == 'retained-17' and blua32.tag(string_value) == 5)
*scalar_abi_result = 1
halt_until_irq
`;
	const linked = linkManagedTestSystem(source, optLevel,
		[...BASE_FIRMWARE_MODULES, { path: 'tty/console', source: 'return {}' }, { path: 'scalar_values', source: helpers }]);
	const runtime = new Runtime({ systemRomBytes: writeTestBlua32Rom(linked), cartridgeSlots: [null, null], machineModel: PSX_MACHINE_SPEC }, {
		sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
	});
	runtime.boot();
	const { cpu, memory } = runtime.machine;
	runGuestToHalt(cpu, 20_000_000);
	const result = linked.layout.header.bssAddress
		+ linked.object.sections.bss.symbols.find(row => row.name === 'module:main/bss:scalar_abi_result')!.offset;
	assert.equal(memory.readMappedWord(result), 1);
});
