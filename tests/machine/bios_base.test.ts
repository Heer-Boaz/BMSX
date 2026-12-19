import test from 'node:test';
import assert from 'node:assert/strict';
import { cartOutcome, compileCart, debugCartOutcome, float, sameOnNativeMachine } from '../helpers/machine_program';
import type { ProgramValue } from '../../toolchain/corpus';

// Contract 4, the basic functions and table: as Lua 5.5 defines them. A case is a cart
// program on the BIOS library and the values it returns; the wording of an error
// message is not checked. Every case runs at O0 and O3 on the TypeScript and on the C++ machine, and must agree.

type Case = readonly [name: string, source: string, values: readonly ProgramValue[]];

const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, source, values] of cases) await t.test(name, () => assert.deepEqual(cartOutcome(name, source), { values }));
});

check('basic functions', [
	['assert returns all its arguments, or raises its message', `local a, b, c = assert(1, 'two', nil)
local ok, message = pcall(assert, false, { code = 4 })
return a, b, c, select('#', assert(true)), ok, message.code, (pcall(assert, nil)), (pcall(assert))`, [1, 'two', null, 1, false, 4, false, false]],
	['tostring', `return tostring(nil), tostring(true), tostring(12), tostring(-0x10), tostring(1.5), tostring(2.0), tostring('s'), tostring(1 / 0)`,
		['nil', 'true', '12', '-16', '1.5', '2.0', 's', 'inf']],
	['tostring asks __tostring and __name', `local named = setmetatable({}, { __name = 'probe' })
local shown = setmetatable({}, { __tostring = function() return 'shown' end })
local counted = setmetatable({}, { __tostring = function() return 1 end })
local wrong = setmetatable({}, { __tostring = function() return {} end })
return tostring(shown), tostring(named) ~= tostring({}), (pcall(tostring)), tostring(counted), (pcall(tostring, wrong))`, ['shown', true, false, '1', false]],
	['tonumber reads Lua numerals', `return tonumber(7), tonumber(1.5), tonumber('10'), tonumber('  -0x10  '), tonumber('1e2'), tonumber('.5'), tonumber('0x.8'), tonumber('5.'), tonumber('2147483648')`,
		[7, float(1.5), 10, -16, float(100), float(0.5), float(0.5), float(5), float(2147483648)]],
	['tonumber gives nil for what is no numeral, and needs an argument', `return tonumber(''), tonumber('abc'), tonumber('1 2'), tonumber('0x'), tonumber('1e'), tonumber(nil), tonumber({}), tonumber(true), (pcall(tonumber))`,
		[null, null, null, null, null, null, null, null, false]],
	['tonumber with a base', `return tonumber('ff', 16), tonumber('-ZZ', 36), tonumber(' 101 ', 2), tonumber('8', 8), tonumber('1.5', 10), (pcall(tonumber, 10, 10)), (pcall(tonumber, '1', 1)), (pcall(tonumber, '1', 37))`,
		[255, -1295, 5, null, null, false, false, false]],
	['ipairs stops at the first nil and respects __index', `local seen = ''
for index, value in ipairs({ 'a', 'b', nil, 'd' }) do seen = seen .. index .. value end
local proxy = setmetatable({}, { __index = function(_, index) if index <= 3 then return index * 10 end end })
local sum = 0 for _, value in ipairs(proxy) do sum = sum + value end
return seen, sum, (pcall(ipairs)), (pcall(ipairs, nil))`, ['1a2b', 60, false, true]],
	['pairs visits every entry once', `local t = { 10, 20, x = 'x', [2.5] = 'f', [true] = 'b' }
local count, sum, names = 0, 0, {}
for key, value in pairs(t) do count = count + 1 if type(value) == 'number' then sum = sum + value else names[value] = key end end
return count, sum, names.x, names.f, names.b, (pcall(pairs))`, [5, 30, 'x', float(2.5), true, false]],
	['pairs asks __pairs', `local proxy = setmetatable({}, { __pairs = function(self) return function(_, key) if not key then return 1, 'only' end end, self, nil end })
local seen = '' for key, value in pairs(proxy) do seen = seen .. key .. value end return seen`, ['1only']],
	['next walks a table and rejects a key that is not in it', `local t = { 'a' }
local key, value = next(t)
local mixed = { 1, x = 2, y = 3 }
local k, total = nil, 0
repeat
	local v, pad
	k, v, pad = next(mixed, k)
	assert(pad == nil)
	if k then
		total = total + v
		rawset(mixed, k, nil)
	end
until not k
assert(total == 6 and select('#', next(mixed)) == 1)
return key, value, next(t, key), next({}), (pcall(next, t, 'absent'))`, [1, 'a', null, null, false]],
	['rawget, rawset and rawequal ignore metamethods', `local mt = { __index = function() return 'meta' end, __newindex = function() end, __eq = function() return true end }
local a, b = setmetatable({}, mt), setmetatable({}, mt)
rawset(a, 'k', 5)
assert(rawset(a, 'k', nil) == a and rawget(a, 'k') == nil)
assert(rawset(a, 'k', 1) == a)
assert(not rawequal(a, 1.25) and not rawequal(1.25, a) and a ~= 1.25)
assert(rawequal(1, 1.0) and not rawequal(16777217, 16777216.0))
return a.missing, rawget(a, 'missing'), rawget(a, 'k'), a == b, rawequal(a, b), rawset(a, 'j', 2) == a, (pcall(rawset, 1, 1, 1))`, ['meta', null, 1, true, false, true, false]],
	['shared metatables see methods added after a miss and revived after deletion', `local mt, other = {}, {}
local a, b = setmetatable({ 1, 2, 3 }, mt), setmetatable({}, mt)
a[3] = nil
for i = 1, 2 do
	assert(a.missing == nil and a[3] == nil and #a == 2 and other ~= a)
	a[3] = 4
	assert(a[3] == 4)
	a[3] = nil
	mt.__index = { missing = i }
	assert(b.missing == i)
	rawset(mt, '__newindex', other)
	a[3] = i
	assert(other[3] == i and a[3] == nil)
	mt.__len = function() return 7 end
	assert(#b == 7 and rawlen(a) == 2)
	mt.__eq = function() return true end
	assert(other == b)
	mt.__eq, mt.__len, mt.__newindex, mt.__index = nil, nil, nil, nil
end
return other[3]`, [2]],
	['rawlen ignores __len', `local t = setmetatable({ 1, 2 }, { __len = function() return 9 end })
return rawlen(t), rawlen('abc'), #t, (pcall(rawlen, 1)), (pcall(rawlen))`, [2, 3, 9, false, false]],
	['setmetatable and getmetatable', `local mt = {}
local t = setmetatable({}, mt)
local locked = setmetatable({}, { __metatable = 'locked' })
return getmetatable(t) == mt, getmetatable(setmetatable(t, nil)), getmetatable(locked), (pcall(setmetatable, locked, {})), (pcall(setmetatable, {}, 1)), getmetatable(1)`,
		[true, null, 'locked', false, false, null]],
	['select', `local a, b, c = select(-2, 'a', 'b', 'c')
local ok, x, y = pcall(select, '2', 'a', nil, 'c')
return select('#'), select('#count', nil, nil), select(2, 'a', 'b', 'c'), a, b, c, ok, x, y,
    (pcall(select, 0)), (pcall(select, -3, 'a')), select('#', select(10, 1)), select(1, 4, nil, 6)`,
		[0, 2, 'b', 'b', 'c', null, true, null, 'c', false, false, 0, 4, null, 6]],
	['select counts only expanded arguments and respects shadowing', `local function counts(first, ...)
		local n, extra = select('#', ...)
		return n, extra, select('#', (...)), ...
	end
	local function custom(select, ...) return select('#', ...) end
	return custom(function() return 7 end, nil), counts(), counts(1, 3, nil, nil)`,
		[7, 0, 3, null, 1, 3, null, null]],
	['error, pcall and xpcall', `local ok, value = pcall(error, { code = 7 })
local handled, shown = xpcall(function() error('x', 0) end, function(message) return message .. '!' end)
return ok, value.code, handled, shown, pcall(function(...) return select('#', ...), ... end, 1, nil)`, [false, 7, false, 'x!', true, 2, 1, null]],
	['print takes any values and returns nothing', `return select('#', print('a', 1, nil, {}, 1.5))`, [0]],
	['getglobal and setglobal reach a global by a name made while the program runs', `counter_total = 5
local name = 'counter_' .. 'total'
setglobal(name, getglobal(name) + 1)
return counter_total, getglobal('never_' .. 'set')`, [6, null]],
]);

check('table', [
	['insert appends, or shifts up from a position', `local t = { 'a', 'c' }
table.insert(t, 'd') table.insert(t, 2, 'b') table.insert(t, 5, 'e')
return table.concat(t), #t, (pcall(table.insert, t, 8, 'x')), (pcall(table.insert, t, 0, 'x')), (pcall(table.insert, t, 1, 'x', 'y')), (pcall(table.insert, t))`, ['abcde', 5, false, false, false, false]],
	['remove takes the last element, or one position and shifts down', `local t = { 'a', 'b', 'c', 'd' }
local last, second = table.remove(t), table.remove(t, 2)
local empty = {}
return last, second, table.concat(t), table.remove(empty), #empty, table.remove(t, #t + 1), (pcall(table.remove, t, 7))`, ['d', 'b', 'ac', null, 0, null, false]],
	['concat joins Strings and Numbers, with a separator and a range', `local t = { 'a', 2, 'c', 4.5 }
return table.concat(t), table.concat(t, ', '), table.concat(t, '-', 2, 3), table.concat(t, '-', 3, 2), table.concat({}), (pcall(table.concat, { 'a', {} })), (pcall(table.concat, { 'a' }, '', 1, 2))`,
		['a2c4.5', 'a, 2, c, 4.5', '2-c', '', '', false, false]],
	['unpack returns a range of elements', `local function count(...) return select('#', ...) end
local a, b, c = table.unpack({ 1, 2, 3 })
return a, b, c, count(table.unpack({})), count(table.unpack({ 1, nil, 3 }, 1, 3)), table.unpack({ 'x', 'y', 'z' }, 2, 3)`, [1, 2, 3, 0, 3, 'y', 'z']],
	['move copies a range, also overlapping and into another table', `local up = table.move({ 1, 2, 3 }, 1, 3, 2)
local down = table.move({ 1, 2, 3, 4 }, 2, 4, 1)
local other = table.move({ 'a', 'b' }, 1, 2, 3, { 'x', 'y' })
local log, store = {}, {}
local proxy = setmetatable({}, { __index = function(_, i) return i * 10 end, __newindex = function(_, i, v) log[#log + 1] = i .. '=' .. v end })
table.move(proxy, 1, 2, 5, proxy)
return table.concat(up), table.concat(down), table.concat(other), table.move(store, 3, 2, 1) == store, table.concat(log, ' '),
	(pcall(table.move, {}, 1, 2)), (pcall(table.move, {}, 1, 0x7fffffff, 2))`, ['1123', '2344', 'xyab', true, '5=10 6=20', false, false]],
	['pack keeps the count in n', `local t = table.pack('a', nil, 'c', nil) return t.n, t[1], t[2], t[3], table.pack().n`, [4, 'a', null, 'c', 0]],
	['sort orders in place, by < or by the given function', `local numbers = { 5, 2, 8, 1, 9, 3, 7, 4, 6, 10, 2 }
table.sort(numbers)
local words = { 'pear', 'Apple', 'fig' }
table.sort(words)
local down = { 3, 1, 2 }
table.sort(down, function(a, b) return a > b end)
return table.concat(numbers, ' '), table.concat(words, ' '), table.concat(down), (pcall(table.sort, { 1, 'a', 2 }))`, ['1 2 2 3 4 5 6 7 8 9 10', 'Apple fig pear', '321', false]],
	['sort uses __lt', `local mt = {} mt.__lt = function(a, b) return a.rank < b.rank end
local items = {} for index, rank in ipairs({ 3, 1, 2 }) do items[index] = setmetatable({ rank = rank }, mt) end
table.sort(items)
return items[1].rank, items[2].rank, items[3].rank`, [1, 2, 3]],
	['the functions respect __index, __newindex and __len', `local store = { 'a', 'b' }
local proxy = setmetatable({}, { __index = store, __newindex = store, __len = function() return #store end })
table.insert(proxy, 'c')
return table.concat(proxy), rawget(proxy, 3), table.remove(proxy), #store, table.unpack(proxy)`, ['abc', null, 'c', 2, 'a', 'b']],
	['create gives an empty table', `local t = table.create(8, 2) return #t, next(t), (pcall(table.create, -1))`, [0, null, false]],
]);

// The BIOS declares its library global<const>; a BLua32 program is linked against it as
// against a C library, so no program assigns those names (plans/bios-rom-symbols-20261211.md).
check('the BIOS globals', [
	['a BIOS function is the value its global holds', `local p = print
local function f() return p, type end
local a, b = f()
return print == getglobal('print'), a == getglobal('print'), b == getglobal('type'), rawequal(pairs, getglobal('pairs')), tostring == getglobal('tostring')`,
		[true, true, true, true, true]],
	['setglobal and loaded code cannot assign a BIOS global<const>, and the library namespaces are read-only', `local ok = pcall(setglobal, 'print', 1)
local loaded = pcall(load('tostring = 1'))
local patched = pcall(function() math.answer = 42 end)
local replaced = pcall(rawset, string, 'upper', print)
return ok, loaded, print == getglobal('print'), type(tostring), patched, replaced, math.answer, ('a'):upper()`, [false, false, true, 'function', false, false, null, 'A']],
]);

test('a cart that assigns a BIOS global<const> does not compile', () => {
	for (const source of ['print = 1', 'local function f() type = nil end', 'math = {}', 'pairs, x = nil, 1']) {
		assert.throws(() => compileCart(source, 0), /const variable/, source);
	}
});

// A debug build carries the source positions that error names (luaL_where). Code that
// load placed in RAM has none. A call the compiler inlined still counts as a level.
test('error puts the position of the function at its level before a String message', () => {
	assert.deepEqual(debugCartOutcome('error positions', `local function message(level) return select(2, pcall(function() error('boom', level) end)) end
local first = select(2, pcall(function() error('boom') end))
local function caller() error('deep', 2) end
local second = select(2, pcall(function()
	caller()
end))
local _, plain = pcall(error, 'plain')
local _, above = pcall(error, 'above', 2)
local _, number = pcall(function() error(7) end)
local _, tbl = pcall(function() error({}, 1) end)
local _, ram = pcall(load("error('ram')"))
local inlined<const> = function() error('inlined', 2) end
local third = select(2, pcall(function()
	inlined()
end))
local inner<const> = function() error('two', 3) end
local middle<const> = function()
	inner()
end
local fourth = select(2, pcall(function()
	middle()
end))
return message(0), first, second, plain, above, number, type(tbl), ram, third, fourth`), {
		values: ['boom', 'program.lua:2: boom', 'program.lua:5: deep', 'plain', 'program.lua:8: above', 7, 'table', 'ram',
			'program.lua:14: inlined', 'program.lua:21: two'],
	});
});

sameOnNativeMachine();
