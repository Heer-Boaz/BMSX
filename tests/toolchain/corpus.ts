import { readFileSync } from 'node:fs';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import type { Build, ProgramOutcome, ProgramValue } from '../helpers/machine_program';
import type { LuaDiagnosticCode } from '../../toolchain/ts/lua/errors';
import type { RomAsset } from '../../toolchain/ts/rompack/assets';
import { buildRomAssetSymbolModuleSource } from '../../toolchain/ts/rompack/asset_symbols';
import { parseRomDocument } from '../../toolchain/ts/rompack/rom_data';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';

// The program corpus of the compiler and language help (tests/CONTRACTS.md, 8 to 10): each
// program with the outcome it has at every optimisation level. The programs are system
// programs without the BIOS; `modules` are the modules they require, by module path. `build` states
// the options of a scenario test build, or 'cart' for a cart the BIOS library starts.

/** The workspace file of a module path, for the Studio: the file `toLuaModulePath` turns into that path. */
export const corpusFile = (module: string): string => toLuaModulePath(`${module}.lua`) === module ? `${module}.lua` : `res/${module}.lua`;

export type CorpusProgram = readonly [name: string, source: string, outcome: ProgramOutcome, modules?: Readonly<Record<string, string>>,
	build?: Build | 'cart'];

const values = (...list: ProgramValue[]): ProgramOutcome => ({ values: list });
const float = (value: number) => ({ float: Math.fround(value) });

/** Applies one function to the same list of inputs and returns the float bits of every result. */
const IDENTITIES = `local bits<const> = blua32.float_bits
local function identities(x) return x + 0, 0 + x, x - 0, 0 - x, x * 1, 1 * x, x / 1, x ^ 1 end
local function all_bits(a, b, c, d, e, f, g, h) return bits(a), bits(b), bits(c), bits(d), bits(e), bits(f), bits(g), bits(h) end
`;

/** A function of a count, called at several counts, with what JavaScript computes for each. */
const COUNTS = [0, 1, 2, 19, 128];
const kernel = (name: string, body: string, expected: (count: number) => number): CorpusProgram =>
	[name, `local f<const> = function(count)\n${body}\nend\nreturn ${COUNTS.map(count => `f(${count})`).join(', ')}`, values(...COUNTS.map(expected))];

/** Allocation enough for a complete collection: about 2 MiB in tables of 60 slots. */
const CHURN = `local function churn() for i = 1, 4000 do local t = { ${Array<string>(60).fill('i').join(', ')} } end end\n`;

/** Struct layouts follow lexical scope: each case returns sizes and offsets. */
const STRUCT_SCOPES: readonly { name: string; source: string; expected: number[] }[] = [
	{
		name: 'nested type does not replace its outer layout',
		source: `struct shape
	value: word
end
local before<const> = sizeof(shape)
local nested = function(...)
	struct shape
		value: word[3]
	end
	return sizeof(shape)
end
return before, nested(), sizeof(shape)`,
		expected: [4, 12, 4],
	},
	{
		name: 'first nested use resolves fields in their declaration context',
		source: `local n<const> = 2
struct item
	values: word[n]
end
struct shape
	item: item
	last: word
end
local nested = function(...)
	local n<const> = 7
	struct item
		values: word[5]
	end
	return sizeof(shape), offsetof(shape.last), sizeof(item)
end
return nested()`,
		expected: [12, 8, 20],
	},
	{
		name: 'disjoint block types retain distinct fields and restore outer lookup',
		source: `struct item
	x: word
end
local a, b
do
	struct item
		x: word[2]
		last: word
	end
	a = sizeof(item) + offsetof(item.last)
end
do
	struct item
		x: word[4]
	end
	b = sizeof(item)
end
return a, b, sizeof(item)`,
		expected: [20, 16, 4],
	},
	{
		name: 'nested block forward types use that block rather than the outer declaration',
		source: `struct child
	x: word[7]
end
local size
do
	struct parent
		child: child
	end
	struct child
		x: word[2]
	end
	size = sizeof(parent)
end
return size, sizeof(child)`,
		expected: [8, 28],
	},
	{
		name: 'forward layout dependencies retain the defining constants',
		source: `struct parent
	child: child
end
local n<const> = 3
struct child
	x: word[n]
end
local nested = function(...)
	local n<const> = 9
	return sizeof(parent)
end
return nested(), sizeof(parent)`,
		expected: [12, 12],
	},
	{
		name: 'loop and branch type scopes do not leak into siblings',
		source: `local a, b, c = 0, 0, 0
for i = 1, 2 do
	struct record
		x: word[2]
	end
	a += sizeof(record)
end
if a == 16 then
	struct record
		x: word[3]
	end
	b = sizeof(record)
else
	struct record
		x: word[4]
	end
	b = sizeof(record)
end
repeat
	struct record
		x: word[5]
	end
	c = sizeof(record)
until c == sizeof(record)
return a, b, c`,
		expected: [16, 12, 20],
	},
	{
		name: 'array dimensions share static source constants without runtime captures',
		source: `local n<const> = (2 < 3 and 2 or 7) + 1
local label<const> = 'abc'
struct record
	x: word[n]
	y: word[#label]
end
local nested = function(...)
	local n<const> = 9
	return sizeof(record), offsetof(record.y)
end
return nested()`,
		expected: [24, 12],
	},
	{
		name: 'dimension sizeof and offsetof resolve at the type declaration',
		source: `struct item
	x: word
	y: word[2]
end
local stride<const> = sizeof(item) / 4
struct record
	x: word[stride]
	y: word[offsetof(item.y)]
end
local nested = function(...)
	struct item
		x: word[9]
		y: word
	end
	return sizeof(record), offsetof(record.y)
end
return nested()`,
		expected: [28, 12],
	},
	{
		name: 'later constant shadows cannot change an earlier field dimension',
		source: `local n<const> = 2
struct record
	x: word[n]
end
local n<const> = 7
local nested = function(...) return sizeof(record) end
return nested(), sizeof(word[n])`,
		expected: [8, 28],
	},
	{
		name: 'static array dimensions read declared outer lengths and inferred initializer counts',
		source: `bss counted: word[2][3]
data initialized: word[] = { 11, 12, 13 }
rodata frozen: word[] = { 21, 22, 23, 24 }
local n<const> = #counted + #initialized + #frozen
struct record
	x: word[n]
end
local nested = function(...)
	bss counted: word[8]
	return sizeof(record), #counted
end
return nested()`,
		expected: [36, 8],
	},
	{
		name: 'explicit nil and false constant lanes preserve short circuit values',
		source: `local absent<const> = nil
local first<const>, missing<const> = false, nil
local n<const> = (absent or 2) + (missing or 3) + (first and 99 or 4)
struct record
	x: word[n]
end
return sizeof(record)`,
		expected: [36],
	},
	{
		name: 'literal operations retain tagged constant semantics in dimensions',
		source: `local label<const> = 'é' .. 7
local n<const> = #label + ((not nil and 2 >= 2 and 'a' < 'b') and 1 or 9)
local bits<const> = ((~0 & 7) ~ 2) | 2
return sizeof(word[n]), sizeof(word[bits]), sizeof(word[(false ~= nil and 3 == 3) and 2 or 7])`,
		expected: [16, 28, 8],
	},
];

/** Modules that record the order in which they start. */
const ORDERED_MODULES = {
	common: 'return { order = 0 }',
	first: "local common<const> = require('common')\ncommon.order = common.order * 10 + 1\nreturn common",
	second: "local common<const> = require('common')\ncommon.order = common.order * 10 + 2\nreturn common",
	game: "local common<const> = require('common')\ncommon.order = common.order * 10 + 3\nreturn common",
	constants: 'module<const>\nreturn { value = 7 }',
};

const WAVE = { sampleRate: 44100, frames: 1024, channels: 1, planeBytes: 512, format: 'badp',
	loopStartFrame: 0, loopEndFrame: 0, loopLeft: 0, loopRight: 0 } as const;
/** Data documents that refer to each other and to packed assets, as the build lays them out. */
const ROM_ASSETS: RomAsset[] = [
	{ type: 'data', resid: 'first', document: parseRomDocument('first.cards.yaml',
		'code: 11\nspan: { $asset: bin:letters }\ntext: "audio:bell"\nitem: { $asset: "data:other#item" }\nvalues: [0, false, "café"]') },
	{ type: 'data', resid: 'other', document: parseRomDocument('other.cards.json',
		'{"code":22,"item":{"sounds":[{"$asset":"audio:bell"},{"$asset":"audio:bell"}]}}') },
	{ type: 'bin', resid: 'letters', start: 768, end: 821 },
	{ type: 'audio', resid: 'bell', start: 256, end: 768, audiometa: { ...WAVE, priority: 19, audiotype: 'ui' } },
];

export const CORPUS: readonly (readonly [topic: string, programs: readonly CorpusProgram[]])[] = [
	['numbers', [
		['the spelling of a literal, not its value, chooses Integer or Float', `return 2, 2.0, -0, -0.0, 0x80000000, 2147483648, 0xffffffff + 1,
	16777217 + 0.0, 0xffffffff >> 31, 1 << 32, 1 << -1, 1.0 // 0, 100000000, 100000000.0, 2147483647 + 1, 0x80000000 // -1, -7 % 3, 7 % -3`,
		values(2, float(2), 0, float(-0), -2147483648, float(2147483648), 0, float(16777216), 1, 0, 0, float(Infinity), 100000000,
			float(100000000), -2147483648, -2147483648, 2, -2)],
		['comparisons, powers and bitwise operations on words', `return 2 == 2.0, 16777217 == 16777216.0, 16777217 > 16777216.0, 2 ^ 0,
	0x7fffffff * 0x7fffffff, 0x12345678 ~ 0xffffffff, ~0, (-1 & 0xff) | 0x100, 1.0 // 1, -7.0 % 3, -0.0 * 1.0, (1.0 + 2.0) .. '/' .. (1 + 2)`,
			values(true, false, true, float(1), 1, 0xedcba987 | 0, -1, 511, float(1), float(2), float(-0), '3.0/3')],
		['NaN keeps its sign through negation', `local bits<const> = blua32.float_bits
return bits(0 / 0), bits(-(0 / 0))`, values(0x7fc00000, 0xffc00000 | 0)],
		['decimal and hexadecimal literals round to the nearest binary32', `local bits<const> = blua32.float_bits
return bits(1.00000005960464477539062500000001), bits(1.00000005960464477539062499999999), bits(1.000000178813934326171875),
	bits(0x1.000001000000000000001p0), bits(0x1.000001p0), bits(0x1p-150), bits(0x1.000000000000001p-150), bits(0x1.ffffffp127),
	bits(1e-10000), bits(1e39), bits(.5)`, values(0x3f800001, 0x3f800000, 0x3f800002, 0x3f800001, 0x3f800000, 0, 1, 0x7f800000, 0, 0x7f800000, 0x3f000000)],
		['identities keep the subtype and the sign of zero', IDENTITIES + 'return all_bits(identities(-0.0))',
			values(0, 0, 0x80000000 | 0, 0, 0x80000000 | 0, 0x80000000 | 0, 0x80000000 | 0, 0x80000000 | 0)],
		['identities on an Integer stay Integer, but / and ^ give a Float', `local function identities(x) return x + 0, 0 + x, x - 0, 0 - x, x * 1, 1 * x, x / 1, x ^ 1 end
return identities(16777217)`, values(16777217, 16777217, 16777217, -16777217, 16777217, 16777217, float(16777216), float(16777216))],
		['identities turn every NaN into the quiet NaN', IDENTITIES + 'return all_bits(identities(blua32.float_from_bits(0xffa00001)))',
			values(...Array<number>(8).fill(0x7fc00000))],
		['identities on a non-Number still raise an error', `local function call(f, x) return (pcall(f, x)) end
local results = 0
for _, f in next, { function(x) return x + 0 end, function(x) return 0 + x end, function(x) return x - 0 end,
	function(x) return 0 - x end, function(x) return x * 1 end, function(x) return 1 * x end,
	function(x) return x / 1 end, function(x) return x ^ 1 end } do
	if not call(f, nil) and not call(f, false) and not call(f, true) then results = results + 1 end
end
return results`, values(8)],
		['constant operations that fault are not folded away', `local function try(f) return (pcall(f)) end
return try(function() return 1 // 0 end), try(function() return 1 % 0 end), try(function() return 2.5 & 1 end),
	try(function() return 1 << 0x80000000.0 end)`, values(false, false, false, false)],
		['a numeric for chooses its subtype at entry; only an Integer loop stops at overflow', `local a, b = 0, 0
for i = 0x7ffffffe, 0x7fffffff do a = a + 1; if a == 4 then break end end
for i = 16777216.0, 16777218.0, 1.0 do b = b + 1; if b == 4 then break end end
local function first(start, stop, step) for i = start, stop, step do return i end end
return a, b, first(1, 3, 1), first(1, 3, 1.0)`, values(2, 4, 1, float(1))],
	]],
	['functions and values', [
		['calls, captures, tables and loops', `local function work(seed, step)
	local object = { x = seed, y = 2.0 }
	local list = { 3, 5, 7 }
	local function captured(value)
		object.x = object.x + value
		return object.x
	end
	local sum = 0
	for i = 1, 17 do sum = sum + list[(i % 3) + 1] end
	return captured(step), object.y + 1, object.y / list[1], sum, list[1.0]
end
return work(7, 4)`, values(11, float(3), float(2 / 3), 87, 3)],
		['constructor and assignment lists take the adjusted result list', readFileSync('tests/fixtures/lua_list_results.lua', 'utf8'), values(true)],
		['empty returns, fall-through and discarded calls give no values', `local function empty() return end
local function implicit() end
local function nilvalue() return nil end
local function pack(...) return ... end
empty()
implicit()
local uninitialized
return uninitialized, pack(empty()), pack(implicit()), pack(nilvalue())`, values(null, null, null, null)],
		['short-circuit operators keep values and effects', `local effects = 0
local function hit(digit, value) effects = effects * 10 + digit; return value end
local function conditions(a, b, c)
	local selected = (a < b and b < c) and hit(1, 37) or hit(2, 41)
	local first_effects = effects
	effects = 0
	local value = (hit(1, false) and hit(2, 9)) or (hit(3, 0) and hit(4, 53))
	local second_effects = effects
	effects = 0
	local false_value = (a < b or hit(5, false)) and hit(6, nil)
	local third_effects = effects
	effects = 0
	local floating = (hit(7, 37) or hit(8, 41)) and 1.5
	return selected, first_effects, value, second_effects, false_value, third_effects,
		floating, effects, not (a < b and b < c), (a < b and b < c) or 0
end
local results = { conditions(1, 2, 3) }
local others = { conditions(3, 2, 1) }
return results[1], results[2], results[3], results[4], results[5], results[6], results[7], results[8], results[9], results[10],
	others[1], others[2], others[5], others[6], others[9], others[10]`,
			values(37, 1, 53, 134, null, 6, float(1.5), 7, false, true, 41, 72, false, 5, true, 0)],
		['sibling branches keep their own assignments', `local function choose(p, input)
	local a, b = input, input + 1
	if p then
		a = a + 3
		if input < 10 then b = a + 4 else b = a + 5 end
	else
		b = a + 7
		a = b + 8
	end
	return a, b
end
local a, b = choose(true, 4)
local c, d = choose(false, 4)
local e, f = choose(true, 14)
return a, b, c, d, e, f`, values(7, 11, 19, 11, 17, 22)],
		['a call sees what a nested closure wrote to an outer local', `local current = 1
local function increment() current = current + 1 end
local function observe()
	local first = current + 10
	increment()
	local second = current + 10
	return first, second
end
local a, b = observe()
local c, d = observe()
return a, b, c, d, current`, values(11, 12, 12, 13, 3)],
		['a loop at the function entry starts from the argument', `local function settle(n, flag)
	local rounds = 0
	while n > 0 do
		if flag then n = 0 else n = 0 end
		rounds = rounds + 1
	end
	return rounds
end
local function narrow(first, last)
	while first < last do
		local left = first
		local right = last
		left = left + 1
		right = right - 1
		if (first + last) % 2 == 0 then first = left else last = right end
	end
	return first, last
end
local a, b = narrow(1, 10)
return settle(0, true), settle(5, false), a, b`, values(0, 1, 5, 5)],
		['a copy outlives the overwrite of its source', `local function shift(x, y)
	local a = x
	local b = y
	x = y
	y = a + 1
	return a, b, x, y, (a == b)
end
return shift(3, 7)`, values(3, 7, 7, 4, false)],
		['tables from one constructor are independent, and a nil field is no field', `local function id(value) return value end
local function make(i) return { kind = 1, hole = nil, count = i, flag = true, 10, 20, 30 } end
local first<const>, second<const> = make(4), make(5)
first.kind = 7
first[2] = 99
local fields, key = 0, next(second)
while key ~= nil do fields = fields + 1; key = next(second, key) end
local log, backing = {}, {}
local guarded<const> = setmetatable({ present = 1, hole = nil, late = id(3) }, {
	__newindex = function(_, k, v) log[#log + 1] = k; backing[k] = v end,
})
guarded.hole = 5
guarded.present = 2
return second.kind, second[2], #second, second.count, first.count, second.hole == nil, fields,
	#log, log[1] == "hole", backing.hole, guarded.hole == nil, guarded.present, guarded.late`,
			values(1, 20, 3, 5, 4, true, 6, 1, true, 5, true, 2, 3)],
		['stores reach the table a factory actually returned', `local factory<const> = {}
factory.make = function() return { original = 3 } end
local function build()
	local instance<const>, aux<const> = factory.make()
	instance.one = 11
	instance["two"] = 12
	instance.one = 13
	instance.three = 14
	instance.skip = nil
	instance.four = 15
	return instance, aux
end
local function alternate() return { original = 7 }, 20 end
factory.make = alternate
local result<const>, status<const> = build()
return result.original, result.one, result.two, result.three, result.four, status`, values(7, 13, 12, 14, 15, 20)],
	]],
	['tables', [
		kernel('branch values and loop-local tables', `	local total = 0
	for index = 1, count do
		local point = { base = index, value = index + 1 }
		local alias = point
		if index % 2 == 0 then alias.value = point.base * 3; point.extra = index
		else point.value = point.base - 2 end
		for step = 1, index % 3 + 1 do
			if step % 2 == 0 then point.value = point.value + point.base
			else point.value = point.value + 1 end
		end
		total = total + alias.value + (point.extra or 0)
	end
	return total`, count => {
			let total = 0;
			for (let index = 1; index <= count; ++index) {
				let value = index % 2 === 0 ? index * 3 : index - 2;
				for (let step = 1; step <= index % 3 + 1; ++step) value += step % 2 === 0 ? index : 1;
				total += value + (index % 2 === 0 ? index : 0);
			}
			return total;
		}),
		kernel('one table carried around a loop', `	local state = { value = 3, previous = 1 }
	for index = 1, count do
		state.previous = state.value
		if index % 3 == 0 then state.value = state.previous - index
		else state.value = state.previous + index end
	end
	return state.value * 2 + state.previous`, count => {
			let value = 3, previous = 1;
			for (let index = 1; index <= count; ++index) { previous = value; value += index % 3 === 0 ? -index : index; }
			return value * 2 + previous;
		}),
		kernel('a table passed to a function that branches on it', `	local function select_sum(point, positive)
		if positive then return point.left + point.right end
		return point.left - point.right
	end
	local total = 0
	for index = 1, count do
		local point = { left = index, right = index * 2 }
		total = total + select_sum(point, index % 2 == 0)
	end
	return total`, count => {
			let total = 0;
			for (let index = 1; index <= count; ++index) total += index % 2 === 0 ? index * 3 : -index;
			return total;
		}),
		kernel('lengths and array slots through branches', `	local total = 0
	for index = 1, count do
		local values = { 1, 2, 3 }
		local before
		if index % 2 == 0 then values[2] = 7; before = #values; values[3] = nil
		else values[3] = 9; before = #values; values[3] = nil end
		total = total + before * 10 + #values + values[2]
	end
	return total`, count => count * 34 + Math.floor(count / 2) * 5),
		kernel('a field keeps the value its source had when it was stored', `	local total = 0
	for index = 1, count do
		local value = index
		local point = { value = value }
		if index % 2 == 0 then value = value + 9 else value = value - 4 end
		total = total + point.value * 3 + value
	end
	return total`, count => {
			let total = 0;
			for (let index = 1; index <= count; ++index) total += index * 4 + (index % 2 === 0 ? 9 : -4);
			return total;
		}),
		['aliases, loop generations and captured tables', `local function generations(count)
	local previous, total = nil, 0
	for index = 1, count do
		local current = { value = index }
		if previous ~= nil then total = total + previous.value end
		previous = current
	end
	return total + previous.value
end
local function choose(flag, external)
	local private = { value = 7 }
	local alias = external
	if flag then alias = private end
	alias.value = 11
	return private.value, external.value
end
local function capture(value)
	local record = { value = value }
	return function() record.value = record.value + 1; return record.value end
end
local external = { value = 3 }
local a, b = choose(false, external)
local c, d = choose(true, external)
local first, second = capture(20), capture(40)
return generations(19), a, b, c, d, first(), second(), first()`, values(190, 7, 11, 11, 11, 21, 41, 22)],
		['a local table keeps its effects, its escapes and the old value of a parameter', `local function dense(churn)
	local t = { 1, 2, 3 }
	local length = #t
	churn()
	return length
end
local function forward(make)
	local t = { field = make() }
	local alias = t
	alias.other = 4
	return alias.field, t.other
end
local function point_sum(x, y)
	local p = { x = x, y = y }
	return p.x + p.y
end
function use(t) t[3] = 8 end
local function escaped()
	local t = { 1, 2 }
	use(t)
	return #t
end
local function reused_parameter(p)
	local t = { p }
	p = p + 1
	return t[1], p
end
local function reads_from_capture()
	local data
	local function read() return data.value end
	data = { value = 13 }
	return read()
end
local function fault(x)
	local t = { x + 1 }
	return 73
end
local calls = 0
local function make() calls = calls + 1; return 7 end
local length = dense(make)
local forwarded, other = forward(make)
local before, after = reused_parameter(8)
local ok = pcall(fault, false)
return length, forwarded, other, escaped(), before, after, reads_from_capture(), calls, ok, point_sum(4, 20)`,
			values(3, 7, 4, 3, 8, 9, 13, 2, false, 24)],
		['a constructor runs its effects even when a later field faults', `local calls = 0
local function effect() calls = calls + 1; return 5 end
local function fault(value)
	local record = { first = effect(), second = value + 1 }
	if value then record.first = 40 end
	return 73
end
local ok = pcall(fault, false)
return calls, ok`, values(1, false)],
		['a table only a local table holds stays alive through collections', CHURN + `local weak = setmetatable({}, { __mode = 'v' })
local function drop() weak[2] = { answer = 1 } end
local function keep()
	local held = { answer = 37 }
	weak[1] = held
	drop()
	local private = { held = held, count = 1 }
	held = nil
	churn()
	return weak[1] ~= nil, weak[2] == nil, #private, private.held.answer
end
return keep()`, values(true, true, 0, 37)],
		['record constructors make independent tables', `local function record(input)
	return { left = input.x, right = input.y, source = input, enabled = false, item_id = input.id }
end
local input = { x = 7, y = 13 }
local a, b = record(input), record(input)
a.left = 90
return a ~= b, b.source == input, a.left, b.left, b.right, b.enabled, b.item_id == nil`, values(true, true, 90, 7, 13, false, true)],
		['a long expression chain', `local function calc(t, x) return -t.a.b${' + x'.repeat(80)} end
return calc({ a = { b = 10 } }, 2)`, values(150)],
		['operands are read before a call in the same expression changes them', `local function calc(x, t)
	local function change()
		x = x + 7
		t = { [1] = 100 }
		return 1
	end
	local a = x + change()
	local b = x < change()
	t = { [1] = 40 }
	local c = t[change()]
	local old = t
	t[1], x = change(), x
	return a, b, c, old[1], x
end
return calc(0, {})`, values(1, false, 40, 1, 28)],
	]],
	['captures', [
		['closures keep separate values after their scopes end', `local first, second
do
	local value = 10
	first = function() value = value + 1; return value end
end
do
	local value = 20
	second = function() value = value + 1; return value end
end
return first(), second(), first()`, values(11, 21, 12)],
		['nested readers and writers share one value', `local state = 3
local function outer()
	local function write(value) state = value end
	local function read() return state end
	return write, read
end
local write, read = outer()
write(42)
return read()`, values(42)],
		['a redeclared local is a new variable', `local value = 1
local first = function() return value end
local value = 2
local second = function() return value end
return first(), second()`, values(1, 2)],
		['each method has its own self', `local first = { value = 11 }
function first:read() return function() return self.value end end
local second = { value = 22 }
function second:read() return function() return self.value end end
return first:read()(), second:read()()`, values(11, 22)],
		['a closure reads an outer parameter, local and constant', `local fixed<const> = 17
local make = function(parameter, ...)
	local mutable = parameter
	local read = function(value, ...) return mutable + value + fixed end
	return read
end
return make(20)(5)`, values(42)],
		['a const binding does not freeze the fields of its table', `local fixed<const> = { answer = 10 }
local mutable = { answer = 20 }
local function outer(parameter)
	return function()
		fixed.answer = fixed.answer + 1
		return fixed, mutable, parameter
	end
end
local read = outer(5)
local first, second, parameter = read()
return first.answer, second.answer, parameter`, values(11, 20, 5)],
		['a capture sees writes to its variable, not to a field or a namesake', `local function factory(arg)
	local read = function() return arg end
	do local arg = 2; arg = arg + 1 end
	return read
end
local x = 1
local y = 2
local read = function() return x, y, factory(9)() end
local later = function() return function(v) x = v end end
y = y + 3
later()(8)
return read()`, values(8, 5, 9)],
		['functions assigned to declared locals call each other', `local is_even, is_odd
is_even = function(n) if n == 0 then return true end return is_odd(n - 1) end
function is_odd(n) if n == 0 then return false end return is_even(n - 1) end
local fact
fact = function(n) if n <= 1 then return 1 end return n * fact(n - 1) end
local count = 0
local tick, tock
tick = function(n) count = count + 1 if n > 0 then return tock(n - 1) end return count end
tock = function(n) return tick(n) end
return is_even(10), is_odd(7), fact(5), tick(3)`, values(true, true, 120, 4)],
		['a captured slot that branches and returns leave open keeps its value', `local run<const> = (function()
${readFileSync('tests/benchmarks/luajit_compare/fixtures/open_slot.lua', 'utf8')}
end)()
return run()`, values(21201)],
	]],
	['inlining', [
		['nested constant functions in a loop', `local mix<const> = function(left, right)
	local shifted<const> = right << 3
	local combined<const> = left ~ shifted
	local biased<const> = combined + 17
	local rotated<const> = (biased << 5) ~ (biased >> 2)
	return rotated & 0x7fffffff
end
local run_round<const> = function(value)
	return mix(mix(mix(value, 3), 5), 7)
end
local value = 11
for round = 1, 4 do
	value = run_round(value)
	value = run_round(value)
	value = run_round(value)
	value = run_round(value)
	value = run_round(value)
end
return value`, values(580529468)],
		['a branch that inlining makes unreachable', `local run = function(count)
	repeat
		local choose<const> = function() return true end
		if choose() then count = count - 1 else count = count + 100 end
	until count == 0
	return count
end
return run(3)`, values(0)],
		['modules initialise in the order they are first required', `local caller<const> = require('inline/alpha')
local x, y = caller.run(11, 6)
return x, y, init_order`, values(352, 6, 12), {
			'inline/alpha': `module<const>
local dependency<const> = require('inline/zeta')
local run<const> = function(a, b)
	require('inline/alpha-init')
	local x, y = dependency.pair(a, b)
	return x * y, x - y
end
return { run = run }`,
			'inline/zeta': `module<const>
local pair<const> = function(a, b)
	require('inline/zeta-init')
	return (a ~ b) + 9, (a << 1) - b
end
return { pair = pair }`,
			'inline/alpha-init': 'init_order = (init_order or 0) * 10 + 1',
			'inline/zeta-init': 'init_order = (init_order or 0) * 10 + 2',
		}],
		['tail calls through wrappers', `local leaf<const> = function(value) return value + 1 end
local wrapper<const> = function(value) return leaf(value) end
local run<const> = function(value) return wrapper(value) end
local pair<const> = function() return 3, 4 end
local forward<const> = function() return pair() end
local a, b = forward()
return run(6), a, b`, values(7, 3, 4)],
		['live operands survive nested calls', `local leaf = function(value)
	local a, b, c, d, e, f = value, value + 1, value + 2, value + 3, value + 4, value + 5
	return a + b + c + d + e + f
end
local receiver = { value = 13 }
function receiver:mix(first, second) return self.value + first * 10 + second end
local held = { value = 17 }
held.value = held.value + receiver:mix(leaf(2), leaf(3))
return held.value, leaf(1) + leaf(4), receiver:mix(leaf(5), (leaf(6)))`, values(333, 60, 514)],
		['captured locals survive inlined calls', `local captured = 41
local reader = function() return captured end
local callee<const> = function(value)
	local a, b, c, d = value, value + 1, value + 2, value + 3
	return a + b + c + d
end
local first = callee(reader())
captured = captured + 1
return reader(), first, callee(reader()), captured`, values(42, 170, 174, 42)],
		['an inlined call before a closure captures the result', `local first<const> = function(x) local y = x + 1 return y * x end
local function input(...) return ... end
local result = first((input(4)))
local captured = result + 2
local read = function() return captured end
captured = captured + 1
return read(), result`, values(23, 20)],
		['extra arguments are evaluated once, missing ones are nil', `local sequence = 0
local next_value<const> = function() sequence = sequence + 1 return sequence end
local pair<const> = function(first, second)
	local copy_first<const> = first
	local copy_second<const> = second
	return copy_first, copy_second
end
local first, second = pair(next_value(), next_value(), next_value())
local only, missing = pair(7)
return first, second, sequence, only, missing`, values(1, 2, 3, 7, null)],
		['an inlined function reads and writes its upvalues', `local total = 4
local accumulate<const> = function(value) total = total + value return total end
local result<const> = accumulate(3)
local captured
local outer<const> = function(value) return captured + value end
local caller<const> = function() return outer(3) end
captured = 4
return result, total, caller()`, values(7, 7, 7)],
		['a closure made in an inlined function keeps its captures', `local identity<const> = function(value) return value end
local retained = 19
local outer<const> = function()
	local value<const> = identity(2)
	return function() return retained + value end
end
local nested<const> = outer()
retained = 20
return nested()`, values(22)],
		['a call target a closure may replace is called as it is now', `local current = function() return 1 end
local replace<const> = function() current = function() return 2 end end
replace()
local other = function() return 1 end
local swap = function() other = function() return 2 end end
return current(), other(), swap ~= nil`, values(2, 1, true)],
		['calling a local set to nil after it held a function is an error', `local original<const> = function() return 1 end
local target = original
target = nil
return (pcall(function() return target() end))`, values(false)],
		['a function inlined at one call is still a value', `local increment<const> = function(value) return value + 1 end
local escaped<const> = increment
local direct<const> = increment(4)
local first<const> = function(...) return ... end
local a, b = first(9, 10)
return escaped == increment, escaped(5), direct, a, b`, values(true, 6, 5, 9, 10)],
		['many locals around an inlined closure', `local run = function(seed, ...)
	local outer<const> = function(value)
		${Array.from({ length: 32 }, (_, index) => `local dead_${index} = ${index}`).join('\n\t\t')}
		local captured = value
		local inner<const> = function() return captured end
		return inner()
	end
	return outer(seed)
end
return run(42)`, values(42)],
		['parameters keep the arguments as they were at the call', `local x = 4
local function change() x = 9 return 2 end
local mix<const> = function(a, b, c)
	local shifted = a + b
	c = c + 10
	if shifted == 6 then return c, shifted end
end
local v = 11
local before, first, after = v, mix(x, change(), v), v
local a, b = mix(4, 2, v)
local missing = mix(0, 0, v)
return before, first, after, a, b, missing, v, x`, values(11, 21, 11, 21, 6, null, 11, 9)],
	]],
	['modules', [
		...([['return { value = 73 }', false], ['return { value = 73 }, { ignored = true }', false], ['return', true]] as const).map(([tail, absent], index): CorpusProgram =>
			[`a module that returns a call takes its first result (${index + 1})`, `local first = require('factory')
local second = require('factory')
return first == nil, first == second, factory_calls`, values(absent, true, 1), {
				factory: `factory_calls = 0
local function make()
	factory_calls += 1
	${tail}
end
return make()`,
			}]),
		['a module made by a function of another module', `local definition = require('definition')
return definition.value, factory_calls`, values(73, 1), {
			definition: `factory_calls = 0
local create<const> = require('create')
return create.make(73)`,
			create: `local api = {}
function api.make(value)
	factory_calls += 1
	return { value = value }, 99
end
return api`,
		}],
		...([['do return { early = true } end', true, false], ['return { early = true }; local later = 1', true, false], ['return {}, {}', true, false],
			['if true then return { early = true } end; return { canonical = true }', false, true],
			['local function unrelated() return {} end; return nil', false, true]] as const).map(([body, isTrue, isNil], index): CorpusProgram =>
			[`the value of a module is its first return value (${index + 1})`, 'local value = require("library"); return value == true, value == nil',
				values(isTrue, isNil), { library: body }]),
		['replaced module fields are called as they are now', `local api<const> = require("foo")
api.read = function() return 9 end
api.method = function(self) return self.value + 1 end
return api.read(), api:method()`, values(9, 11), {
			foo: 'local api = { value = 10 }\nfunction api.read() return 7 end\nfunction api:method() return self.value end\nreturn api',
		}],
		['constant module functions call each other, and a module may be one function', `return require("foo").twice(3), require("increment")(6), require("probe").read(41)`, values(6, 7, 42), {
			foo: 'module<const>\nlocal linear<const> = function(value) return value end\nlocal twice<const> = function(value) return linear(value) * 2 end\nreturn { linear = linear, twice = twice }',
			increment: 'module<const>\nreturn function(value) return value + 1 end',
			probe: 'module<const>\nlocal unused<const> = 17\nlocal read<const> = function(value) return value + 1 end\nlocal later<const> = 99\nreturn { read = read }',
		}],
		['a module that is a function keeps its captures and is loaded once', `local callback<const> = require('callback')
local handlers = { update = callback }
local owner = { value = 10 }
local value, count, marker = handlers.update(owner, 3, 'first')
local next_value, next_count, next_marker = require('callback')(owner, 4, 'next')
return value, count, marker == 'first', next_value, next_count, next_marker == 'next', callback == require('callback'), module_loads, require('foo')(4)`,
			values(13, 1, true, 17, 2, true, true, 1, 5), {
				callback: `module_loads = (module_loads or 0) + 1
local count = 0
return function(owner, delta, ...)
	count = count + 1
	owner.value = owner.value + delta
	return owner.value, count, ...
end`,
				foo: 'local inc<const> = function(value) return value + 1 end\nreturn inc',
			}],
		['a constant import is a snapshot, not a live binding', `local api<const> = require('api')
local snapshot<const> = api.value
local mutable = api
local function read() return snapshot, mutable.value, api.value, api == api.early end
api.value = 20
mutable = { value = 30 }
return read()`, values(10, 30, 20, true), {
			api: `local api = { value = 10 }
function api.before_publication()
	local snapshot<const> = api
	return function() return snapshot end
end
api.early = api.before_publication()()
return api`,
		}],
		['module tables are read as they are now', `local api<const> = require("foo")
local read = api.read
local a, b = api.bump()
return a, b, read(), require('bar').apply(41)`, values(1, 1, 7, 41, null), {
			foo: 'local api<const> = { value = 0 }\nfunction api.bump()\n\tapi.value = api.value + 1\n\tlocal alias<const> = api\n\treturn api.value, alias.value\nend\nfunction api.read() return 7 end\nreturn api',
			bar: 'local value\nlocal clear<const> = function() value = nil end\nlocal api = {}\nfunction api.apply(input)\n\tvalue = input\n\tclear()\n\treturn input, value\nend\nreturn api',
		}],
		['a constant module exports constants, nested namespaces and direct reads', `local assets<const> = require("assets")
local flags<const> = assets.flags
return assets.addr, assets.len, assets.neg, assets.name, assets.enabled, assets.none, require("assets").addr, flags.sample | flags.initial`,
			values(4096, 32, -4096, 'asset', true, null, 4096, 20), {
				assets: 'module<const>\nlocal addr<const> = 4096\nlocal len<const> = 32\nlocal neg<const> = -addr\nreturn { addr = addr, len = len, neg = neg, name = "asset", enabled = true, none = nil, flags = { sample = 4, initial = 16 } }',
			}],
		['an ordinary module reads absent fields as nil and takes new fields', `local api<const> = require("api")
local absent = api.missing
api.added = 23
return absent, api["missing"], api.added, require('names')(0, 4)`, values(null, null, 23, 'zero', 11), {
			api: 'return { known = 17 }',
			names: `local names<const> = { [0] = 'zero', 'one', 'two' }
local scale<const> = { x = 2, y = 3 }
return function(index, value) return names[index], value * scale.x + scale.y end`,
		}],
		['assigning the global require does not change require', `local called = false
require = function(name) called = true; return { value = 99 } end
local imported = require("fixture")
return imported.value, called`, values(17, false), { fixture: 'return { value = 17 }' }],
	]],
	['sections', [
		['bss storage through a struct array', `struct actor
	hp: word
	xy: word[2]
end
bss actors: actor[2]
actors[1].hp = 99
actors[1].xy[0] = 12
return actors[1].hp, actors[1].xy[0], &actors[1] - actors, sizeof(actor)`, values(99, 12, 12, 12)],
		['data is writable through a pointer and bss is separate from it', `data value: word = 9
bss scratch: word
*scratch = *value + 5
*value = 21
return *value, *scratch, scratch ~= value`, values(21, 14, true)],
		['rodata keeps the width of each element', `rodata values: word[3] = { 11, 22, 33 }
rodata bytes: u8[3] = { 1, 2, 3 }
rodata halves: u16[2] = { 258, 772 }
return values[0], values[1], values[2], bytes[0], bytes[1], bytes[2], halves[0], halves[1], mem8[halves], mem8[halves + 1]`,
			values(11, 22, 33, 1, 2, 3, 258, 772, 2, 1)],
		...(['data', 'rodata'] as const).map((section): CorpusProgram => [`${section} Float initializers keep scalars, arrays and struct fields`, `struct floating_record
	tag: u8
	single: f32
	double: f64
end
${section} scalar: f64 = -0.0
${section} singles: f32[3] = { 1 / 3, -0.0, 1 }
${section} doubles: f64[3] = { 1 / 3, -0.0, 1 }
${section} record: floating_record = { tag = 7, single = -1.5, double = 2.25 }
return *scalar, singles[0], singles[1], singles[2], doubles[0], doubles[1], doubles[2], record.tag, record.single, record.double`,
			values(float(-0), float(1 / 3), float(-0), float(1), float(1 / 3), float(-0), float(1), 7, float(-1.5), float(2.25))]),
		['the section words are names anywhere else', `local struct = { [0] = 1 }
local bss = { [0] = 2 }
local data = { [0] = 1 }
local rodata = { [0] = 4 }
struct[0] = struct[0] + 1
bss[0] = bss[0] + 1
data[0] = data[0] + 1
rodata[0] = rodata[0] + 1
return struct[0], bss[0], data[0], rodata[0]`, values(2, 3, 2, 5)],
		['dimensions and initializers from local constants', `local count<const> = 3
rodata values: word[count] = { count, count + 1, count + 2 }
return #values, values[0], values[1], values[2]`, values(3, 3, 4, 5)],
		['dimensions from the fields of a constant module', `local layout<const> = require('layout')
local cell_count<const> = layout.columns * layout.rows
bss cells: word[cell_count]
return #cells`, values(12), { layout: 'module<const>\nlocal columns<const> = 4\nlocal rows<const> = 3\nreturn { columns = columns, rows = rows }' }],
		['a constant module exports the dimensions of its storage', `return require('consumer')`, values(9), {
			storage: `module<const>
bss scratch: word[2]
data values: word[3] = { 1, 2, 3 }
rodata labels: string[] = { 'ONE', 'TWO', 'THREE', 'FOUR' }
return { scratch = scratch, values = values, labels = labels }`,
			consumer: `local storage<const> = require('storage')
return #storage.scratch + #storage.values + #storage.labels`,
		}],
		['rodata records infer their count and hold strings', `struct monitor_command
	name: string
	usage: string
	kind: u8
end
rodata commands: monitor_command[] = {
	{ name = 'CLS', usage = 'CLS', kind = 1 },
	{ name = 'MEM', usage = 'MEM <HEX ADDRESS> [WORDS]', kind = 2 },
}
return #commands, commands[0].name == 'CLS', #commands[1].usage, commands[1].kind, sizeof(monitor_command)`, values(2, true, 25, 2, 12)],
		['a constant module exports its bss, data and rodata', `local state<const> = require('state')
local counter<const>: *word = state.counter
*counter = 41
local initialised<const>: *word = state.initialised
local before = *initialised
*initialised = 88
local table<const>: *word = state.values
return state.read(), before, *initialised, table[0], table[1]`, values(41, 12, 88, 5, 6), {
			state: `module<const>
bss counter: word
data initialised: word = 12
rodata values: word[2] = { 5, 6 }
local function read() return *counter end
return { counter = counter, initialised = initialised, values = values, read = read }`,
		}],
		['constant module functions are values and may run any code that captures nothing', `local state<const> = require('state')
local read<const> = state.read
local alias = state.read
local made, made_count = state.make(1, 2, 3)
local entries, items = state.count({ a = 1, b = 2, items = { 1, 2 } })
return read(), alias(), alias == read, made.label == "enemy", made_count, entries, items,
	state.invoke(function(value) return value end, "4") == "4_x", state.tiles_per_row()`, values(1, 1, true, true, 3, 3, 2, true, 32), {
			state: `module<const>
local select<const>, next<const> = __bmsx_select, __bmsx_next
local tile_size<const> = 8
local function read() return 1 end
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
local function invoke(fn, value) return fn(value) .. "_x" end
local function tiles_per_row() return 256 // tile_size end
return { read = read, make = make, count = count, invoke = invoke, tiles_per_row = tiles_per_row }`,
		}],
		['a constant module binds a static local', `local state<const> = require('state')
return state.read()`, values(7), { state: 'module<const>\nlocal value = 7\nlocal function read() return value end\nreturn { read = read }' }],
		['constant modules have separate storage', `local a<const> = require('state_a')
local b<const> = require('state_b')
local ap<const>: *word = a.counter
local bp<const>: *word = b.counter
*ap = 11
*bp = 22
return *ap, *bp, a.counter ~= b.counter`, values(11, 22, true), {
			state_a: 'module<const>\nbss counter: word\nreturn { counter = counter }',
			state_b: 'module<const>\nbss counter: word\nreturn { counter = counter }',
		}],
		['storage initialised with addresses points at the linked storage', `local assets<const> = require('assets')
rodata frames: word[] = { assets.first, assets.second, assets.first }
bss page: word
data live: word[] = { page, frames }
local destination<const>: *word = live[0]
*destination = 17
local selected<const>: *word = frames[1]
return *page, *selected, frames[0] - frames[2], live[1] - frames`, values(17, 13, 0, 0), {
			assets: 'module<const>\nrodata first: word[1] = { 7 }\nrodata second: word[1] = { 13 }\nreturn { first = first, second = second }',
		}],
	]],
	['struct types', [
		...STRUCT_SCOPES.map(({ name, source, expected }): CorpusProgram => [name, source, values(...expected)]),
		...(['bss', 'data', 'rodata'] as const).map((section): CorpusProgram => [`${section} cells use the layout of their own scope`, `struct shape
	first: word
	last: word
end
${section} outer: shape${section === 'bss' ? '' : ' = { first = 11, last = 12 }'}
local nested = function(...)
	struct shape
		padding: word[3]
		last: word
	end
	${section} inner: shape${section === 'bss' ? '' : ' = { padding = { 21, 22, 23 }, last = 24 }'}
	${section === 'bss' ? 'inner.last = 24' : ''}
	return inner.last, &inner.last - inner
end
${section === 'bss' ? 'outer.first = 11; outer.last = 12' : ''}
local pointer: *shape = outer
local x, offset = nested()
return pointer.first, pointer.last, x, offset, sizeof(shape), offsetof(shape.last)`, values(11, 12, 24, 12, 8, 4)]),
		['module types do not depend on the order modules are compiled in', `local first<const> = require('a_first')
local second<const> = require('z_second')
return first.size(), second.size(), sizeof(published)`, values(8, 12, 16), {
			a_first: `module<const>
local n<const> = 2
struct record
	x: word[n]
end
local size<const> = function() return sizeof(record), sizeof(published) end
return { size = size }`,
			z_second: `module<const>
local n<const> = 3
struct record
	x: word[n]
end
struct published
	x: word[n + 1]
end
local size<const> = function() return sizeof(record) end
return { size = size }`,
		}],
		['field dimensions use the imports and static exports of the declaring file', `local types<const> = require('types')
local limits<const> = require('other_limits')
return types.size(), sizeof(published), limits.count`, values(28, 28, 9), {
			types: `module<const>
local limits<const> = require('limits')
local nested<const> = limits.nested
struct published
	x: word[nested['count']]
	y: word[#limits.cells]
end
local size<const> = function(...) return sizeof(published) end
return { size = size }`,
			limits: `module<const>
rodata cells: word[] = { 11, 12, 13, 14 }
return { nested = { count = 3 }, cells = cells }`,
			other_limits: 'module<const>\nreturn { count = 9 }',
		}],
		...[["local exact<const> = require('res/foo')", "local prefixed<const> = require('res/res/foo')"],
			["local prefixed<const> = require('res/res/foo')", "local exact<const> = require('res/foo')"]].map((imports, index): CorpusProgram =>
			[`require paths bind the exact module, in either order (${index + 1})`, [...imports, "local ordinary<const> = require('foo.lua')",
				'struct record', '\tfirst: word[exact.count]', '\tsecond: word[prefixed.count]', '\tthird: word[ordinary.count]',
				'end', 'return sizeof(record), exact.count, prefixed.count, ordinary.count'].join('\n'), values(32, 3, 3, 2), {
				foo: 'module<const>\nreturn { count = 2 }',
				'res/foo': 'module<const>\nreturn { count = 3 }',
			}]),
	]],
	['limits', [
		['a long run of branch joins', `local function count(input)
	local value = 0
	${Array.from({ length: 512 }, () => 'if input then value = value + 1 else value = value + 2 end').join('\n\t')}
	return value
end
return count(false)`, values(1024)],
		['a call past instruction word 16384 returns to the next instruction', 'local function f(n) return n + 1 end\nlocal t = { n = 0 }\n'
			+ 't.n = f(t.n)\n'.repeat(4097) + 'return t.n', values(4097)],
	]],
	['static storage', [
		['nested static declarations shadow each other', `bss buffer: word
local make = function(...)
	data buffer: word = 17
	local run = function(...)
		rodata buffer: word = 23
		return *buffer
	end
	return run, *buffer
end
local run, outer = make()
return run(), outer, *buffer`, values(23, 17, 0)],
		['a constant module function reads its rodata table', `local sin<const> = require('math/sin')
return sin(0), sin(0x40000000), sin(0x80000000), sin(0xc0000000), sin(0xffffffff + 1), sin(0x20000000), sin(-0x20000000)`,
			values(0, 65536, 0, -65536, 0, 46340, -46340), { 'math/sin': readFileSync('machine/bios/math/sin.lua', 'utf8') }],
		...(['bss', 'data', 'rodata'] as const).map((section): CorpusProgram => [`a ${section} declaration in a function has its own storage`, `${section} value: word${section === 'bss' ? '' : ' = 11'}
local read = function(...)
	${section} value: word${section === 'bss' ? '' : ' = 22'}
	${section === 'bss' ? '*value = 22' : ''}
	return value
end
${section === 'bss' ? '*value = 11' : ''}
local inner = read()
return *value, mem[inner], value == inner`, values(11, 22, false)]),
		['function-local storage keeps its value between calls', `local first = function(...)
	bss counter: word
	*counter = *counter + 1
	return *counter
end
local second = function(...)
	bss counter: word
	*counter = *counter + 10
	return *counter
end
return first(), second(), first(), second()`, values(1, 10, 2, 20)],
		['a struct pointer reads records packed in rodata', `rodata packed: word[6] = { 10, 256, 20, 512, 30, 768 }
struct tile
	id: word
	flags: word
end
local tiles<const>: *tile[3] = packed
return tiles[0].id, tiles[0].flags, tiles[1].id, tiles[2].flags, sizeof(tile)`, values(10, 256, 20, 768, 8)],
		['a struct with an array field reads its rows at the right offsets', `rodata packed: word[4] = { 0x11, 100, 200, 300 }
struct row
	header: word
	cells: word[3]
end
local rows<const>: *row[1] = packed
return rows[0].header, rows[0].cells[0], rows[0].cells[2], sizeof(row), offsetof(row.cells)`, values(0x11, 100, 300, 16, 4)],
		['a Float address is added as a Float, then converted', `-- Binary32 is 16 apart here: base + 4.0 and base - 4.0 round to base.
bss words: word[8]
local base<const> = (words + 15) & ~15
local function write(at) mem[at + 4] = 17 end
local function read(at) return mem[4 + at], mem[at - 4 + 4] end
local float_base<const> = base + 0.0
write(float_base)
local a, b = read(float_base)
mem[float_base] = 33
mem[float_base + 4] += 2
mem[base + 4.0] += 4
return a, b, mem[base], mem[base + 4]`, values(17, 17, 39, 0)],
		['a scaled pointer index wraps as an Integer and promotes as a Float', `local pointer<const>: *u16 = 0
local function address(index) return &pointer[index * 2], &pointer[2 * index], &pointer[index * 3], &pointer[index * 0.5], &pointer[index * 2.0], &pointer[1073741824 * index] end
local function arithmetic(index) return 0 + (index * 2) * 2, 0 + (2 * index) * 2, 0 + (index * 3) * 2, 0 + (index * 0.5) * 2, 0 + (index * 2.0) * 2, 0 + (1073741824 * index) * 2 end
local function text(a, b, c, d, e, f) return a .. ' ' .. b .. ' ' .. c .. ' ' .. d .. ' ' .. e .. ' ' .. f end
local same = 0
local from_bits<const> = blua32.float_from_bits
for _, index in next, { 1, 1.0, 0x40000001, -1, from_bits(0x80000000), from_bits(1), from_bits(0x80000001), from_bits(0x7f7fffff), 1 / 0, -1 / 0, from_bits(0xffc00001) } do
	if text(address(index)) == text(arithmetic(index)) then same = same + 1 end
end
local a, b, c, d, e, f = address(1)
local _, _, _, _, _, g = address(1.0)
return same, a, b, c, d, e, f, g`, values(11, 4, 4, 6, float(1), float(4), -2147483648, float(2147483648))],
		['a scaled pointer index is evaluated once', `local pointer<const>: *u16 = 0
local count = 0
local function value() count = count + 1 return count end
local first = &pointer[value() * 2]
local second = &pointer[2 * value()]
return first, second, count`, values(4, 8, 2)],
		['a scaled pointer index wraps around the address space', `bss pointer: u16[1]
local view<const>: *u16 = pointer
local function store(index, value)
	pointer[index * 2] = value
	return pointer[index * 2]
end
return store(0, 1), view[0], store(0x40000000, 2), view[0], store(-0x40000000, 3), view[0]`, values(1, 1, 2, 2, 3, 3)],
		['memory forms read and write the byte address they are given', `bss base: word[257]
mem[base + 48] = 7
mem[base + 1024] = 19
mem8[base + 2] = 31
return mem[base + 48], mem[base + 1024], mem8[base + 2]`, values(7, 19, 31)],
		['struct views place fields and arrays, with sizeof, offsetof and address-of', `struct tri
	header: word
	xy: word[3]
	color: word
end
bss base: word[10]
local packets<const>: *tri[2] = base
packets[0].header = 0x11111111
packets[0].xy[2] = 0x22222222
packets[1].color = 0x33333333
return mem[base], mem[base + 12], mem[base + sizeof(tri) + offsetof(tri.color)], &packets[1] - base, sizeof(tri), offsetof(tri.color)`,
			values(0x11111111, 0x22222222, 0x33333333, 20, 20, 16)],
		['struct views nest records and arrays in row-major order', `struct camera
	view: word[4]
	eye: word[4]
end
struct draw
	header: word
	constants: camera
end
bss base: word[54]
local scene<const>: *draw[2][3] = base
scene[1][2].constants.view[3] = 0x12345678
return mem[base + 196], &scene[1][0] - base, sizeof(draw), offsetof(draw.constants.eye)`, values(0x12345678, 108, 36, 20)],
		['arrow fields read and write through a pointer', `struct tri
	xy: f32[3]
	color: word
	joint: word
	weight: word
end
bss base: word[10]
local packet<const>: *tri = base + sizeof(tri)
packet->xy[0] = 1.0
packet->xy[1] = 2.0
packet->xy[2] = 3.0
packet->color = 7
packet->joint = 8
packet->weight = 9
struct q16_matrix
	m: word[4]
end
bss matrix_base: word[8]
local matrices<const>: *q16_matrix = matrix_base
matrices->m[0] = 1
matrices[1].m[3] = 8
return packet->color, packet->weight, packet->xy[2], mem[matrix_base], mem[matrix_base + sizeof(q16_matrix) + 12]`, values(7, 9, float(3), 1, 8)],
		['two modules with the same source have their own storage', `local left<const>, right<const> = require('left'), require('right')
left.set(5)
return left.get(), right.get()`, values(5, 17), {
			left: 'data buffer: word = 17\nreturn { get = function() return *buffer end, set = function(value) *buffer = value end }',
			right: 'data buffer: word = 17\nreturn { get = function() return *buffer end, set = function(value) *buffer = value end }',
		}],
	]],
	// A frame has 248 registers; a local whose scope has ended gives its register back.
	['register limit', [
		['locals in consecutive scopes reuse their registers', 'local s = 0\n'
			+ Array.from({ length: 300 }, (_, i) => `do local x = ${i}; s = s + x end`).join('\n') + '\nreturn s', values(44850)],
	]],
	// Contract 10: a built cart boots on the BIOS it was linked against, with what its build put in.
	['builds', [
		['preloaded modules start before the entry, in order, each once', `local game<const> = require('game')
local first<const> = require('first')
return game.order, first == game`, values(213, true), ORDERED_MODULES, { preload: ['second', 'constants', 'first', 'second'] }],
		['an emitted trace reaches the sink of its channel until the sink is removed', `local subject<const> = {}
local sink<const> = { count = 0, outcome = '' }
function sink:record(outcome, amount) self.count = self.count + amount; self.outcome = outcome end
blua32.trace_sink(subject, 'sample', sink)
blua32.trace(subject, 'sample', 'accepted', 3)
blua32.trace_sink(subject, 'sample', nil)
blua32.trace(subject, 'sample', 'ignored', 100)
return sink.count, sink.outcome`, values(3, 'accepted'), {}, { trace: 'emit' }],
		['an emitted trace without a sink evaluates no record value', `local subject<const> = {}
local evaluations = 0
local evaluate<const> = function() evaluations = evaluations + 1; return evaluations end
blua32.trace(subject, 'sample', evaluate())
return evaluations`, values(0), {}, { trace: 'emit' }],
		...[ROM_ASSETS, [...ROM_ASSETS].reverse()].map((entries, index): CorpusProgram => [
			`ROM data reaches the cart by kind and id, whatever the source order (${index === 0 ? 'as listed' : 'reversed'})`, `
local assets<const> = require('bmsx/assets')
local first = assets.data_first
local cards = assets.groups.cards
local span<const>: *rom_span = first.span
local audio<const>: *rom_audio = first.item.sounds[1]
local s<const>: *rom_sample = audio.sample
return first.text, first.item == assets.data_other.item, s.addr, s.bytes, audio.priority, audio.score,
	first.item.sounds[1] == first.item.sounds[2], #first.values, first.values[2], first.values[3],
	(pcall(function() first.item.sounds[1] = nil end)), #cards, span.addr, span.bytes, cards[1].code ~= cards[2].code and cards[1].code + cards[2].code`,
			values('audio:bell', true, CART_ROM_BASE + 256, 512, 19, 0, true, 3, false, 'café', false, 2, CART_ROM_BASE + 768, 53, 33),
			{ 'bmsx/assets': buildRomAssetSymbolModuleSource(entries) }, 'cart']),
	]],
];

/** One refusal: its code, the source it is in and the range of the responsible syntax (line, column, inclusive end). */
export type Refusal = readonly [code: LuaDiagnosticCode, path: string, startLine: number, startColumn: number, endLine: number, endColumn: number];
export type RefusedProgram = readonly [name: string, source: string, refusals: readonly Refusal[], modules?: Readonly<Record<string, string>>,
	linkValues?: Readonly<Record<string, Readonly<Record<string, number>>>>];

/** A program that requires const module `m`, whose body follows `module<const>` on line 1. */
const constModule = (name: string, body: string, refusal: Refusal): RefusedProgram =>
	[name, 'local m<const> = require("m")\nreturn m', [refusal], { m: `module<const>\n${body}` }];

/** Programs the compiler refuses (tests/CONTRACTS.md, 9): every refusal it reaches, at the syntax that causes it. */
const LINKED_MODULE = 'module<const>\nlocal len<const> = 0\nreturn { len = len }';
export const REFUSED: readonly (readonly [topic: string, programs: readonly RefusedProgram[]])[] = [
	['syntax and names', [
		['a token where an expression belongs', 'local x = = 1', [['syntax', 'program', 1, 11, 1, 11]]],
		['an undefined name', 'return missing', [['undefined-name', 'program', 1, 8, 1, 14]]],
		['a name with a capital letter', 'local count = 1\nlocal Count = 2\nreturn count', [['syntax', 'program', 2, 7, 2, 7]]],
		['a memory map as a local, and read as a value', 'local mem = 1\nreturn mem',
			[['reserved-name', 'program', 1, 7, 1, 9], ['reserved-name', 'program', 2, 8, 2, 10]]],
		['a constant local without a value', 'local x<const>\nreturn x', [['const-initializer', 'program', 1, 7, 1, 7]]],
	]],
	['assignment', [
		['a constant local', 'local x<const> = 1\nx = 2\nreturn x', [['const-assignment', 'program', 2, 1, 2, 1]]],
		['a numeric for variable', 'for i = 1, 2 do i = 3 end', [['const-assignment', 'program', 1, 17, 1, 17]]],
		['a generic for variable from a nested function', 'for k in next, {} do\n\tlocal f = function() k = 1 end\nend',
			[['const-assignment', 'program', 2, 23, 2, 23]]],
		['a machine builtin', '__bmsx_type = nil', [['builtin-assignment', 'program', 1, 1, 1, 11]]],
		['a machine builtin from a nested function', 'local f = function()\n\t__bmsx_type = nil\nend\nreturn f',
			[['builtin-assignment', 'program', 2, 2, 2, 12]]],
		['a machine builtin in a required module', 'local a = require("a")\nreturn a', [['builtin-assignment', 'a', 1, 1, 1, 11]],
			{ a: '__bmsx_type = nil\nreturn {}' }],
		['every refused statement, also after the first', '__bmsx_type = nil\nlocal t = {}\n__bmsx_next = nil\nlocal f = function()\n\t__bmsx_select = nil\nend\nreturn t, f',
			[['builtin-assignment', 'program', 1, 1, 1, 11], ['builtin-assignment', 'program', 3, 1, 3, 11], ['builtin-assignment', 'program', 5, 2, 5, 14]]],
	]],
	['control flow', [
		['break outside a loop', 'break', [['jump', 'program', 1, 1, 1, 5]]],
		['goto without a visible label', 'goto nowhere', [['jump', 'program', 1, 1, 1, 12]]],
	]],
	['static storage', [
		['a bss name', 'bss counter: word\ncounter = 1', [['storage-assignment', 'program', 2, 1, 2, 7]]],
		['a data name', 'data value: word = 1\nvalue = 2', [['storage-assignment', 'program', 2, 1, 2, 5]]],
		['a rodata name', 'rodata limit: word = 3\nlimit = 4', [['storage-assignment', 'program', 2, 1, 2, 5]]],
		['a write to rodata', 'rodata limit: word = 3\n*limit = 4', [['storage-assignment', 'program', 2, 1, 2, 6]]],
		['a fractional integer initializer', 'data value: word = 1.5', [['static-initializer', 'program', 1, 20, 1, 22]]],
		['a string outside rodata', 'data name: string = "x"', [['static-initializer', 'program', 1, 21, 1, 23]]],
		['an inferred array without a table', 'data cells: word[] = 3', [['static-initializer', 'program', 1, 22, 1, 22]]],
	]],
	['struct types', [
		['whole-struct assignment', 'struct pair\n\ta: word\n\tb: word\nend\nbss pairs: pair[2]\npairs[0] = pairs[1]',
			[['struct-assignment', 'program', 6, 1, 6, 8]]],
		['a dereference of an untyped local', 'local p = 0\n*p = 1', [['struct-type', 'program', 2, 1, 2, 2]]],
		['an unknown field', 'struct pair\n\ta: word\nend\nbss p: pair\nreturn p.b', [['struct-field', 'program', 5, 10, 5, 10]]],
		['an unknown field in offsetof', 'struct pair\n\ta: word\nend\nreturn offsetof(pair.b)', [['struct-field', 'program', 4, 8, 4, 23]]],
		['a block type outside its block', 'do\n\tstruct inner\n\t\ta: word\n\tend\nend\nbss x: inner', [['struct-type', 'program', 6, 8, 6, 12]]],
		['a recursive layout', 'struct node\n\tnext: node\nend\nbss n: node', [['struct-layout', 'program', 2, 8, 2, 11]]],
		['a recursive layout through sizeof', 'struct node\n\tvalue: word[sizeof(node)]\nend\nbss n: node', [['struct-layout', 'program', 2, 21, 2, 24]]],
		...([['zero', '0', 17, 17], ['a fraction', '1.5', 17, 19]] as const).map(([name, length, start, end]): RefusedProgram =>
			[`an array length of ${name}`, `bss cells: word[${length}]`, [['struct-layout', 'program', 1, start, 1, end]]]),
		['an array length from a call', 'local function f() return 2 end\nbss cells: word[f()]', [['struct-layout', 'program', 2, 17, 2, 19]]],
		['an array length from a mutable local', 'local n = 2\nbss cells: word[n]', [['struct-layout', 'program', 2, 17, 2, 17]]],
	]],
	['modules', [
		constModule('const module top-level code', 'print(1)\nreturn {}', ['const-module', 'm', 2, 1, 2, 8]),
		constModule('const module side effect', 'local t = {}\nt.x = math.random()\nreturn t', ['const-module', 'm', 3, 7, 3, 19]),
		constModule('const module global', 'g = 1\nreturn {}', ['const-module', 'm', 2, 1, 2, 1]),
		constModule('const module export that is not a constant', 'return math.random()', ['const-module', 'm', 2, 8, 2, 20]),
		['const modules that require each other', 'local a<const> = require("a")\nreturn a', [['require', 'b', 2, 18, 2, 29]],
			{ a: 'module<const>\nlocal b<const> = require("b")\nreturn { b = b }', b: 'module<const>\nlocal a<const> = require("a")\nreturn { a = a }' }],
		['modules that require each other', 'local a = require("a")\nreturn a', [['require', 'b', 1, 11, 1, 22]],
			{ a: 'local b = require("b")\nreturn {}', b: 'local a = require("a")\nreturn {}' }],
		['a require of a computed name', 'local name = "m"\nlocal m = require(name)\nreturn m', [['require', 'program', 2, 11, 2, 23]], { m: 'return 1' }],
		['a require of a missing module', 'local m = require("nowhere")\nreturn m', [['require', 'program', 1, 11, 1, 28]]],
	]],
	['machine intrinsics', [
		['a write to a read-only cop0 register', 'cop0.cause = 1', [['cop0', 'program', 1, 1, 1, 10]]],
		['a read of cop0.exec', 'return cop0.exec', [['cop0', 'program', 1, 8, 1, 16]]],
		['an unknown cop0 register', 'return cop0.nothing', [['cop0', 'program', 1, 13, 1, 19]]],
		['an unknown blua32 operation', 'return blua32.nothing(1)', [['intrinsic', 'program', 1, 15, 1, 21]]],
		['a trace channel that is not a literal', 'local ch = "c"\nblua32.trace(1, ch)', [['intrinsic', 'program', 2, 17, 2, 18]]],
		['a trace used as a value', 'local result = blua32.trace({}, "sample", 1)\nreturn result', [['intrinsic', 'program', 1, 16, 1, 27]]],
	]],
	// The limits of the ISA: a frame of 248 registers, 65,536 constants of a kind per function, jumps of ±32,768 words.
	['limits', [
		['a local past the registers of a function', Array.from({ length: 249 }, (_, i) => `local v${i} = ${i}`).join('\n') + '\nreturn v0',
			[['register-limit', 'program', 249, 7, 249, 10]]],
		['a call with more arguments than registers', `return select('#', ${Array.from({ length: 260 }, (_, i) => i).join(', ')})`,
			[['register-limit', 'program', 1, 8, 1, 1208]]],
		['a constant past the constants of a function', 'local t = {}\n' + Array.from({ length: 65_537 }, (_, i) => `t[1] = ${i}.5`).join('\n') + '\nreturn t',
			[['constant-limit', 'program', 65_538, 1, 65_538, 14]]],
		['a loop whose body is too long to jump across', 'local x = 0\nwhile x < 1 do\n' + Array.from({ length: 34_000 }, () => 'x = x + 1').join('\n') + '\nend\nreturn x',
			[['jump-distance', 'program', 2, 7, 2, 11]]],
	]],
	// The linker places `len`; an operation on it is refused where it is written.
	['link values', [
		['an integer division by a linked zero', 'local m<const> = require("m")\nreturn 7 // m.len', [['link-value', 'program', 2, 8, 2, 17]],
			{ m: LINKED_MODULE }, { m: { len: 0 } }],
		['a bitwise operation on a linked fraction', 'local m<const> = require("m")\nreturn m.len / 2 | 1', [['link-value', 'program', 2, 8, 2, 20]],
			{ m: LINKED_MODULE }, { m: { len: 3 } }],
		['a word initializer that links to a fraction', 'local m<const> = require("m")\ndata half: word = m.len / 2\nreturn half',
			[['link-value', 'program', 2, 19, 2, 27]], { m: LINKED_MODULE }, { m: { len: 3 } }],
	]],
];
