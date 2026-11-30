import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { linkManagedTestSystem } from '../../helpers/managed_system';
import { writeTestBlua32Rom } from '../../helpers/blua32';
import { captureCpuCheckpoint, restoreCpuCheckpoint, runGuestToHalt } from '../../helpers/cpu_execution';
import { BASE_FIRMWARE_MODULES } from '../../helpers/firmware_modules';

// Mutable globals keep these receivers independent of each caller's fresh
// constructor. Their result is checked after the table has escaped as well.
const accessors = `
table_access_field = function(t) return t.x end
table_access_put_field = function(t, value) t.x = value end
table_access_index = function(t, key) return t[key] end
table_access_put_index = function(t, key, value) t[key] = value end
`;

const cases = [
	{
		name: 'preallocated private field stores remain visible after aliases and publication',
		body: `
local record<const> = {}
record.a = 11
record.b = false
record.c = 3.5
record.d = true
record.e = 'five'
record.f = 16
record.g = 17
record.h = 18
local alias<const> = record
alias.a = 21
alias.b = true
assert(record.a == 21 and record.b == true and record.c == 3.5 and record.d == true)
assert(record.e == 'five' and record.f == 16 and record.g == 17 and record.h == 18)
table_access_escaped = record
table_access_put_index(table_access_escaped, 'a', 31)
table_access_put_index(table_access_escaped, 'h', nil)
assert(alias.a == 31 and alias.h == nil)
setmetatable(record, {__index = function(_, key) return key == 'h' and 99 or nil end})
return alias.h == 99 and record.b == true and record.g == 17
`,
	},
	{
		name: 'fresh constructor writes are visible through escaped aliases',
		body: `
local t<const> = {7, x = 11}
local initial<const> = t.x
t.x = 42
t[1] = 43
table_access_escaped = t
local field<const> = table_access_field(table_access_escaped)
local indexed<const> = table_access_index(table_access_escaped, 1)
table_access_put_field(table_access_escaped, 44)
table_access_put_index(table_access_escaped, 1, 45)
return initial == 11 and field == 42 and indexed == 43
	and t.x == 44 and t[1] == 45 and table_access_escaped == t
`,
	},
	{
		name: 'unknown receivers keep their own hash storage and value tags',
		body: `
local first<const> = {11, x = 12}
local second<const> = {21, 22, x = false, a = 1, b = 2, c = 3, d = 4, e = 5, f = 6}
table_access_put_field(first, 31)
table_access_put_field(second, false)
local first_value<const>, second_value<const> = table_access_field(first), table_access_field(second)
table_access_put_index(first, 1, true)
table_access_put_index(second, 2, 3.5)
local first_array<const>, second_array<const> = table_access_index(first, 1), table_access_index(second, 2)
local reference<const> = {}
table_access_put_field(first, reference)
return first_value == 31 and second_value == false
	and first_array == true and second_array == 3.5
	and table_access_field(first) == reference and second.x == false and second.a == 1
`,
	},
	{
		name: 'array bounds and integral float keys retain the hash fallback',
		body: `
local t<const> = {10, 20, [0] = 30, [-1] = 40, [1000000] = 50, [1.5] = 60}
local keys<const> = {1, 2.0, 0, -1, 1000000, 1.5}
for i = 1, 6 do
	assert(table_access_index(t, keys[i]) == i * 10)
	table_access_put_index(t, keys[i], i * 100)
end
assert(t[1] == 100 and t[2] == 200 and t[0] == 300)
assert(t[-1] == 400 and t[1000000] == 500 and t[1.5] == 600)
assert(table_access_index(t, 3) == nil and table_access_index(t, -2) == nil)
local array<const> = {71, 72}
table_access_put_index(array, 2.0, nil)
assert(array[2] == nil and #array == 1)
table_access_put_index(array, 2, false)
return array[2] == false and #array == 2
`,
	},
	{
		name: 'own false entries bypass metamethods while deleted entries do not',
		body: `
local reads, writes = 0, 0
local last_receiver, last_key, last_value
local t<const> = {false, x = false}
setmetatable(t, {
	__index = function(receiver, key)
		reads = reads + 1
		last_receiver, last_key = receiver, key
		return 81
	end,
	__newindex = function(receiver, key, value)
		writes = writes + 1
		last_receiver, last_key, last_value = receiver, key, value
		rawset(receiver, key, value)
	end,
})
assert(table_access_field(t) == false and table_access_index(t, 1) == false)
table_access_put_field(t, 42)
table_access_put_index(t, 1, 43)
assert(reads == 0 and writes == 0 and t.x == 42 and t[1] == 43)
table_access_put_field(t, nil)
assert(writes == 0 and table_access_field(t) == 81)
assert(reads == 1 and last_receiver == t and last_key == 'x')
table_access_put_field(t, nil)
assert(writes == 1 and last_receiver == t and last_key == 'x' and last_value == nil)
table_access_put_field(t, false)
assert(writes == 2 and table_access_field(t) == false and reads == 1)
table_access_put_index(t, 1, nil)
assert(writes == 2 and table_access_index(t, 1) == 81 and reads == 2)
return last_receiver == t and last_key == 1
`,
	},
	{
		name: 'alias growth, deletion and a new metatable invalidate earlier accesses',
		body: `
local t<const> = {9, x = 11}
table_access_escaped = t
assert(t.x == 11 and table_access_field(t) == 11)
for i = 1, 32 do
	table_access_put_index(table_access_escaped, 'extra' .. i, i)
end
table_access_put_field(table_access_escaped, 27)
assert(t.x == 27)
table_access_put_field(table_access_escaped, nil)
local backing<const> = {x = 71}
setmetatable(table_access_escaped, {__index = backing, __newindex = backing})
assert(t.x == 71 and table_access_field(t) == 71)
t.x = 72
assert(rawget(t, 'x') == nil and backing.x == 72)
setmetatable(table_access_escaped, nil)
assert(t.x == nil and table_access_field(t) == nil)
t.x = 73
for i = 1, 32 do assert(table_access_index(t, 'extra' .. i) == i) end
return t.x == 73 and table_access_field(t) == 73 and t[1] == 9
`,
	},
	{
		name: 'non-table receivers preserve faults and String indexing',
		body: `
assert(table_access_index('abc', 'sub') == string.sub)
local field_ok = pcall(table_access_field, 12)
local index_ok = pcall(table_access_index, nil, 1)
local write_ok = pcall(table_access_put_field, false, 42)
local nil_key_ok = pcall(table_access_put_index, {}, nil, 42)
return not field_ok and not index_ok and not write_ok and not nil_key_ok
`,
	},
	{
		name: 'local aliases share scalar overwrites and later tag changes',
		body: `
local t<const> = {13, x = 17}
local alias = t
local before<const> = t.x
alias.x = 23
alias[1] = 29
local field<const>, element<const> = t.x, t[1]
alias.x = false
alias[1] = 3.5
local changed_field<const>, changed_element<const> = t.x, t[1]
alias.x = true
local true_field<const> = t.x
local true_tag<const>, true_payload<const> = blua32.tag(t.x), blua32.payload(t.x)
alias.x = false
alias = {x = 91}
alias.x = 92
table_access_escaped = t
return before == 17 and field == 23 and element == 29
	and changed_field == false and changed_element == 3.5
	and true_field == true and true_tag == 2 and true_payload == 0
	and table_access_escaped.x == false and alias.x == 92
`,
	},
	{
		name: 'direct growth and deletion discard fixed hash-slot knowledge',
		body: `
local t<const> = {x = 11}
local initial<const> = t.x
t.y = 21
t.z = 31
local after_growth<const> = t.x
t.x = nil
local deleted<const> = t.x
t.x = false
local restored<const> = t.x
table_access_escaped = t
return initial == 11 and after_growth == 11 and deleted == nil
	and restored == false and table_access_escaped.x == false
	and t.y == 21 and t.z == 31
`,
	},
	{
		name: 'overwriting a present array entry advances the length frontier',
		body: `
local t<const> = {11, 22, [2] = nil, [1] = nil, [2] = 20, [1] = 10}
t[2] = 21
local hint<const>: *u32 = blua32.payload(t) + 24
local length_hint<const> = *hint
table_access_escaped = t
return length_hint == 2 and #t == 2 and t[1] == 10 and t[2] == 21
`,
	},
	{
		name: 'fixed array payloads and tags cross the displaced-address limit',
		body: `
local t<const> = {}
${Array.from({ length: 258 }, (_, index) => `t[${index + 1}] = ${index + 1}`).join('\n')}
local first<const>, boundary<const>, beyond<const> = t[1], t[256], t[257]
t[258] = false
local last<const> = t[258]
table_access_escaped = t
return first == 1 and boundary == 256 and beyond == 257 and last == false
	and #table_access_escaped == 258 and table_access_escaped[258] == false
`,
	},
	{
		name: 'direct metatable changes use inherited reads and assignments',
		body: `
local t<const> = {x = 11}
local before<const> = t.x
t.x = nil
local backing<const> = {x = 41}
setmetatable(t, {__index = backing, __newindex = backing})
local inherited<const> = t.x
t.x = 43
local changed<const> = t.x
setmetatable(t, nil)
local removed<const> = t.x
t.x = 47
table_access_escaped = t
return before == 11 and inherited == 41 and changed == 43
	and removed == nil and backing.x == 43 and t.x == 47
`,
	},
	{
		name: 'captures created before and after construction invalidate slot facts',
		body: `
local first
table_access_captured_before = function()
	first.x = false
	first[1] = 3.5
end
first = {13, x = 17}
local first_before<const> = first.x
table_access_captured_before()
local first_field<const>, first_element<const> = first.x, first[1]
local second<const> = {x = 19}
local second_before<const> = second.x
table_access_captured_after = function()
	second.x = false
	second.y = 23
end
table_access_captured_after()
local second_field<const> = second.x
table_access_escaped = second
return first_before == 17 and first_field == false and first_element == 3.5
	and second_before == 19 and second_field == false and second.y == 23
`,
	},
	{
		name: 'a single newindex constructor field clears the absent-method cache',
		body: `
local writes = 0
local meta<const> = {
	__newindex = function(receiver, key, value)
		writes = writes + 1
		rawset(receiver, key, value)
	end,
}
local t<const> = setmetatable({}, meta)
t.x = 17
t.x = 19
t.y = 23
return writes == 2 and t.x == 19 and t.y == 23
`,
	},
	{
		name: 'branch merges and loop iterations retain each current value tag',
		body: `
local t<const> = {13, x = 17}
for i = 1, 4 do
	local expected
	if i % 2 == 0 then
		t.x = false
		t[1] = false
		expected = false
	else
		t.x = i
		t[1] = i
		expected = i
	end
	local field<const>, element<const> = t.x, t[1]
	assert(field == expected and element == expected)
end
table_access_escaped = t
return t.x == false and t[1] == false
`,
	},
	{
		name: 'an exposed payload allows raw memory to replace a field tag',
		body: `
local t<const> = {x = 11}
local before<const> = t.x
local header<const>: *u32 = blua32.payload(t)
local values<const>: *u32 = header[3]
values[1] = 0
local value_tag<const>: *u8 = header[3] + 9
*value_tag = 1
local after<const> = t.x
table_access_escaped = t
return before == 11 and after == false and table_access_escaped.x == false
`,
	},
	{
		name: 'raw writes through the published heap head invalidate table tags',
		body: `
local object_head<const>: *u32 = 0x083fc3b0
local t<const> = {x = 11}
local header<const>: *u32 = *object_head
local values<const>: *u32 = header[3]
values[1] = 0
local value_tag<const>: *u8 = header[3] + 9
*value_tag = 1
local after<const> = t.x
local same_record<const> = header == blua32.payload(t)
table_access_escaped = t
return same_record and after == false and table_access_escaped.x == false
`,
	},
	{
		name: 'a table reconstructed from a raw heap address aliases its record',
		body: `
local object_head<const>: *u32 = 0x083fc3b0
local t<const> = {x = 11}
local alias<const> = blua32.value_from_words(*object_head, 6)
alias.x = false
local after<const> = t.x
table_access_escaped = t
return alias == t and after == false and table_access_escaped.x == false
`,
	},
	{
		name: 'a pair copied from static storage can overwrite a heap array slot',
		body: `
local source_words<const>: *u32 = table_test_pair_source
source_words[0], source_words[1] = 0, 1
local source<const>: *pair = table_test_pair_source
local object_head<const>: *u32 = 0x083fc3b0
local t<const> = {11}
local header<const>: *u32 = *object_head
local target<const>: *pair = header[8]
target[0] = source[0]
local after<const> = t[1]
local same_record<const> = header == blua32.payload(t)
table_access_escaped = t
return same_record and after == false and table_access_escaped[1] == false
`,
	},
] as const;

// These cases need the actual firmware and base/String functions, but no
// cartlib world, guest compiler or Studio modules. Each case starts from the
// same initialized guest checkpoint, with ordinary source table operations.
function createTableCaseRom(optLevel: 0 | 3) {
	const modules = ['table', 'string/base', 'string/char'].map(path => ({
		path, source: readFileSync(`machine/bios/${path}.lua`, 'utf8'),
	}));
	const linked = linkManagedTestSystem(`
bss table_test_selector: u32
bss table_test_result: u32
bss table_test_pair_source: pair
require('base')
string = require('string/base')
local layout<const> = require('kernel/gc_runtime_layout')
local root<const>: *root_head_input = layout.ram_base + layout.management_offset + layout.remark_head_offset
root.string_index_word = blua32.payload(string)
root.string_index_tag = require('kernel/value_type').table_tag
cop0.string_index_table = root.string_index_word
${accessors}
local test_cases<const> = {
${cases.map(scenario => `function()\n${scenario.body}\nend,`).join('\n')}
}
halt_until_irq
*table_test_result = test_cases[*table_test_selector]() and 1 or 0
halt_until_irq
`, optLevel, [...BASE_FIRMWARE_MODULES, ...modules, { path: 'tty/console', source: 'return {}' }]);
	const runtime = new Runtime({
		systemRomBytes: writeTestBlua32Rom(linked), cartridgeSlots: [null, null], machineModel: PSX_MACHINE_SPEC,
	}, {
		sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
	});
	runtime.boot();
	const { cpu, memory } = runtime.machine;
	runGuestToHalt(cpu, 20_000_000);
	assert.equal(cpu.isHaltedUntilIrq(), true, 'the case ROM reaches its initialized checkpoint');
	const address = (name: string) => linked.layout.header.bssAddress +
		linked.object.sections.bss.symbols.find(symbol => symbol.name === `module:main/bss:${name}`)!.offset;
	const selector = address('table_test_selector'), result = address('table_test_result');
	const checkpoint = captureCpuCheckpoint(cpu);
	return (index: number) => {
		restoreCpuCheckpoint(cpu, checkpoint);
		memory.writeRamRecordWord(selector, index);
		cpu.clearHaltUntilIrq();
		runGuestToHalt(cpu, 20_000_000);
		assert.equal(cpu.isHaltedUntilIrq(), true, 'the case returns to its guest runner');
		assert.equal(memory.readRamRecordWord(result), 1);
	};
}

for (const optLevel of [0, 3] as const) {
	let run: ReturnType<typeof createTableCaseRom> | undefined;
	for (const [index, { name }] of cases.entries()) {
		test(`compiled table accesses: ${name} at O${optLevel}`, () => {
			run ??= createTableCaseRom(optLevel);
			run(index + 1);
		});
	}
}
