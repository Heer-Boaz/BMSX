import test from 'node:test';
import assert from 'node:assert/strict';
import { cartOutcome, compileProgram, outcome, sameOnNativeMachine } from '../helpers/machine_program';
import type { ProgramValue } from '../../toolchain/corpus';

// A const module's value is known before the program runs: its tables are ROM
// tables and its functions capture nothing. A ROM table reads like any table, in
// place; a write to it is an error. A case is a program and the values it
// returns; every case runs at O0 and O3 on the
// TypeScript and on the C++ machine, and must agree.

type Case = readonly [name: string, source: string, values: readonly ProgramValue[]];

const MODULES = {
	api: `module<const>
local function clamp(value, low, high)
	if value < low then return low end
	if value > high then return high end
	return value
end
local function make(count)
	local made = {}
	for index = 1, count do made[index] = function() return index end end
	return made
end
return { math = { clamp = clamp }, sizes = { 8, 16, 32 }, [true] = 'yes', name = 'api', make = make, answer = 7 }`,
	increment: 'module<const> return function(n) return n + 1 end',
	dyn: 'return { make = function() return {} end }',
};

const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, source, values] of cases) await t.test(name, () => assert.deepEqual(outcome(name, source, MODULES), { values }));
});

check('const module values', [
	['a const module function is a value with one identity', `local required = require('increment')
local increment<const> = require('increment')
local aliased = increment
local api<const> = { next = increment }
return required(0), aliased(1), api.next(2), required == increment, type(aliased)`,
	[1, 2, 3, true, 'function']],
	['a function of a const module may allocate tables and closures', `local made = require('api').make(3)
return #made, made[2]()`, [3, 2]],
	['a module whose body runs keeps a mutable table', `local dyn<const> = require('dyn')
dyn.added = 5
dyn.make = function() return dyn.added end
return require('dyn').make()`, [5]],
]);

check('ROM table reads', [
	['known keys and dynamic reads give the same entries', `local api<const> = require('api')
local dynamic = api
return api.math.clamp(12, 0, 10), dynamic.math.clamp(-1, 0, 10), #api.sizes, #dynamic.sizes, dynamic.sizes[2],
	dynamic[true], api.name, type(dynamic), rawget(dynamic, 'answer'), rawequal(dynamic, require('api'))`,
	[10, 0, 3, 3, 16, 'yes', 'api', 'table', 7, true]],
	['next walks every entry', `local dynamic = require('api')
local keys, sum = 0, 0
for _ in next, dynamic do keys = keys + 1 end
local key, count = nil, 0
repeat
	key = next(dynamic, key)
	if key ~= nil then count = count + 1 end
until key == nil
for index = 1, #dynamic.sizes do sum = sum + rawget(dynamic.sizes, index) end
return keys, count, sum`, [6, 6, 56]],
	['an absent field reads as nil, and calling or indexing it is an error', `local api<const> = require('api')
local dynamic = api
return api.missing, dynamic.missing, api.math.missing, (pcall(function() return api.missing.child end)),
	(pcall(function() return api.missing() end)), (pcall(function() return api.answer() end))`,
	[null, null, null, false, false, false]],
	['a ROM table is a key, an element and an __index like any table', `local api = require('api')
local keyed = { [api] = 1 }
local holder = { api }
local object = setmetatable({}, { __index = api })
return keyed[require('api')], holder[1].answer, object.answer, object.math.clamp(3, 0, 2)`, [1, 7, 7, 2]],
	['mixed hash keys keep their identity on overwrite, deletion and forwarding', `local api = require('api')
local holder, object = {}, {}
local function capture() return object end
local keys = { object, capture, api, api.make, next, false, true, 0, -7, 251, 1000000, 1.5, 2147483648.0 }
local proxy = setmetatable({}, { __index = holder, __newindex = holder })
local total = 0
for i = 1, #keys do proxy[keys[i]] = i end
for i = 1, #keys do
	local key = keys[i]
	rawset(holder, key, proxy[key] + 1)
	total = total + rawget(holder, key)
	holder[key] = nil
	if proxy[key] ~= nil then return false end
	holder[key] = i
end
local key, count = nil, 0
repeat
	key = next(holder, key)
	if key ~= nil then count = count + 1 end
until key == nil
return total, count, holder[-0.0], holder[-7.0], holder[251], holder[1000000.0], holder[1.5]`,
		[104, 13, 8, 9, 10, 11, 12]],
]);

check('const local tables', [
	['a table whose entries are only read reads the same', `local names<const> = { [0] = 'zero', 'one', 'two', three = 3 }
local function name(index) return names[index] end
return names[1], name(0), name(2), #names, names.three, names.missing`, ['one', 'zero', 'two', 2, 3, null]],
	['a table that is written, aliased or passed stays a table of its own', `local written<const> = { 1 }
written[1] = 5
local aliased<const> = { 1 }
local alias = aliased
alias[1] = 9
local passed<const> = { 1 }
rawset(passed, 1, 7)
return written[1], aliased[1], passed[1]`, [5, 9, 7]],
]);

check('ROM table writes', [
	['assignment, rawset and setmetatable are errors; there is no metatable', `local api = require('api')
return (pcall(function() api.answer = 8 end)), (pcall(function() api.sizes[4] = 64 end)), (pcall(rawset, api, 'x', 1)),
	(pcall(setmetatable, api, {})), getmetatable(api), api.answer`, [false, false, false, false, null, 7]],
]);

test('static factory calls create distinct ROM records; runtime calls stay mutable', () => {
	const modules = {
		factory: `module<const>
local symbol<const> = lua_compiler.syntax_factory.generated_symbol
return function(name)
	return { key = symbol(name), fields = { name } }
end`,
		definitions: `module<const>
local make<const> = require('factory')
local first = make('value')
first.alias = first.key
return { first, make('value') }`,
	};
	const source = `local records = require('definitions')
local a, b = records[1], records[2]
local lookup = { [a.key] = 11, [b.key] = 22 }
local dynamic = require('factory')('value')
dynamic.key.name = 'changed'
return lookup[a.alias], lookup[b.key], a.key.name, a.fields[1], a.fields == b.fields,
	(pcall(rawset, a.key, 'name', 'changed')), (pcall(rawset, a.fields, 1, 'changed')), dynamic.key.name`;
	assert.deepEqual(cartOutcome('static record identity', source, modules),
		{ values: [11, 22, 'value', 'value', false, false, false, 'changed'] });
});

test('a const module cannot run a side effect or a recursive constructor', () => {
	for (const body of ['counter = counter + 1; return {}', 'return { nested = make() }']) {
		assert.throws(() => compileProgram("return require('records')", 3, {
			records: `module<const>
local counter = 0
local function make() ${body} end
return make()`,
		}));
	}
});

test('const module storage addresses carry byte offsets through loads, tables and initializers', () => {
	const modules = {
		memory: `module<const>
rodata rom: u16[] = { 0x1234, 0x5678 }
return { rom = rom }`,
		geometry: `module<const>
local m<const> = require('memory')
local octants<const>: *u8 = m.rom + 0x73d4
local bytes<const>: *u8 = 1 + (octants - 0x73d2)
local function read() return octants, bytes[0] end
return { read = read, start = octants }`,
	};
	assert.deepEqual(outcome('storage address offsets', `local m<const> = require('memory')
local g<const> = require('geometry')
rodata ptr: word[1] = { g.start }
local address, byte = g.read()
local key = 'start'
return address - m.rom, byte, g[key] - m.rom, ptr[0] - m.rom`, modules),
		{ values: [0x73d4, 0x56, 0x73d4, 0x73d4] });
});

sameOnNativeMachine();
