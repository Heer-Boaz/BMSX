import { readFileSync } from 'node:fs';
import type { ProgramOutcome, ProgramValue } from '../helpers/machine_program';

// The program corpus of the compiler and language help (tests/CONTRACTS.md, 8 to 10): each
// program with the outcome it has at every optimisation level. The programs are system
// programs without the BIOS; `modules` are the modules they require, by path.

export type CorpusProgram = readonly [name: string, source: string, outcome: ProgramOutcome, modules?: Readonly<Record<string, string>>];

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
		['two modules with the same source have their own storage', `local left<const>, right<const> = require('left'), require('right')
left.set(5)
return left.get(), right.get()`, values(5, 17), {
			left: 'data buffer: word = 17\nreturn { get = function() return *buffer end, set = function(value) *buffer = value end }',
			right: 'data buffer: word = 17\nreturn { get = function() return *buffer end, set = function(value) *buffer = value end }',
		}],
	]],
];
