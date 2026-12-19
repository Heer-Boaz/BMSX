import test from 'node:test';
import assert from 'node:assert/strict';
import { compileProgram, float, outcome, sameOnNativeMachine } from '../helpers/machine_program';
import type { ProgramValue } from '../../toolchain/corpus';

// Contract 1: the language is Lua 5.5 with 32-bit Integers and single-precision
// Floats, plus the BLua extensions. A case is a program and the values it returns. An
// error is read the way a program reads it: pcall returns false. The wording of an
// error message is not part of the language and is not checked. Every
// case runs at O0 and O3 on the TypeScript and on
// the C++ machine, and must agree.

type Case = readonly [name: string, source: string, values: readonly ProgramValue[]];
const INF = float(Infinity);

const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, source, values] of cases) await t.test(name, () => assert.deepEqual(outcome(name, source), { values }));
});

check('numbers', [
	['literal forms', 'return 0xff, 0XFF, 12, 1e3, 1E-3, 1.5e+2, .5, 0x1.8, 0x.8, 0x1.8p+2',
		[255, 255, 12, float(1000), float(0.001), float(150), float(0.5), float(1.5), float(0.5), float(6)]],
	['a decimal integer above the 32-bit range is a Float, a hexadecimal one keeps its low 32 bits',
		'return 2147483647, 2147483648, 0x80000000, 0xffffffff', [2147483647, float(2147483648), -2147483648, -1]],
	['Integer arithmetic wraps at 32 bits', 'local top = 2147483647 return top + 1, -top - 2, 65536 * 65536, top * 2, -(-top - 1)',
		[-2147483648, 2147483647, 0, -2, -2147483648]],
	['division, floor division and remainder', 'return 7 / 2, 7 // 2, -7 // 2, 7 // -2, 7 % 3, -7 % 3, 7 % -3, 7.5 // 2, -7.5 % 2, 2 ^ 10',
		[float(3.5), 3, -4, -4, 1, 2, -2, float(3), float(0.5), float(1024)]],
	['floor division by a power of two rounds down for every operand', `local function f(x) return x // 1, x // 2, x // 65536, x // 0x40000000 end
local a, b, c, d = f(-7) local e, g, h, i = f(0x80000000) local j, k = f('-9')
return a, b, c, d, e, g, h, i, j, k, f(-7.5)`,
		[-7, -4, -1, -1, -2147483648, -1073741824, -32768, -2, -9, -5, float(-8), float(-4), float(-1), float(-1)]],
	['an Integer and a Float give a Float', 'return 1 + 1.5, 2 * 0.5, 3 - 1.0, 3 // 1.0, 3 % 1.5, 1 == 1.0',
		[float(2.5), float(1), float(2), float(3), float(0), true]],
	['Float division by zero gives infinity or NaN', 'local z = 0 local nan = 0.0 / z return 1 / z, -1 / z, 1.0 // z, nan == nan', [INF, float(-Infinity), INF, false]],
	['Integer division and remainder by zero are errors', 'local z = 0 return (pcall(function() return 1 // z end)), (pcall(function() return 1 % z end))',
		[false, false]],
	['bitwise operators work on 32 bits and shifts fill with zeros', 'return 3 | 4, 6 & 3, 5 ~ 1, ~0, 1 << 4, -8 >> 1, 8 << -1, 1 << 32, 2.0 | 1',
		[7, 2, 4, -1, 16, 2147483644, 4, 0, 3]],
	['a Float with a fraction is no bitwise operand', 'return (pcall(function() local f = 1.5 return f | 1 end))', [false]],
	['shifts by a constant count work on every operand', `local function s(x) return x << 4, x >> 4, x << 31, x >> 31 end
local a, b, c, d = s(-8)
return a, b, c, d, s(2.0)`, [-128, 268435455, 0, 1, 32, 0, 0, 0]],
	['arithmetic on a Boolean, a table without metamethods or nil is an error', `local results = {}
for index, operand in next, { true, {} } do results[index] = pcall(function() return operand + 1 end) end
local unset
return results[1], results[2], (pcall(function() return -unset end))`, [false, false, false]],
]);

check('strings', [
	['escapes, long brackets and comments', "--[[ block\ncomment ]] local a = '\\65\\x42' -- line\nreturn a, 'a\\z\n   b', [[x\ny]], [==[p]]q]==], #[[\nab]], #'a\\0b'",
		['AB', 'ab', 'x\ny', 'p]]q', 2, 3]],
	['length counts bytes', "return #'', #'abc', #'h\\195\\169'", [0, 3, 3]],
	['the \\u{...} escape writes a code point as UTF-8, up to 0x7FFFFFFF', "local u = '\\u{48}\\u{20AC}\\u{7FFFFFFF}' return u == 'H\\226\\130\\172\\253\\191\\191\\191\\191\\191', #u, '\\u{0}' == '\\0'", [true, 10, true]],
	['concatenation joins Strings and Numbers', "return 'a' .. 'b', 1 .. 2, 1.5 .. '', 1.0 .. '', -0.0 .. '', 1e20 .. ''", ['ab', '12', '1.5', '1.0', '-0.0', '1e+20']],
	['concatenating another value is an error', "local unset return (pcall(function() return 'a' .. unset end)), (pcall(function() return 'a' .. true end))", [false, false]],
	['ordering compares bytes', "return 'a' < 'b', 'abc' < 'abd', 'Z' < 'a', '' < 'a', 'a' <= 'a', 'b' > 'a', 'a' == 'a'", [true, true, true, true, true, true, true]],
	['a String and a Number are never equal and cannot be ordered', "return '1' == 1, (pcall(function() return 1 < 'a' end))", [false, false]],
]);

check('logic and comparison', [
	['only nil and false are false', "return not nil, not false, not 0, not '', not 0.0", [true, true, false, false, false]],
	['and and or return an operand and skip the right one when it is not needed', `local calls = 0
local function hit() calls = calls + 1 return true end
return nil or 'd', false and hit(), 0 and 'zero', '' or 'x', nil and hit(), true or hit(), calls`, ['d', false, 'zero', '', null, true, 0]],
	['equality', "local a, b = {}, {} local f = function() end return a == a, a == b, f == f, nil == false, 0 == -0, 0.0 == -0.0, a ~= b",
		[true, false, true, false, true, true, true]],
	['tables without __lt cannot be ordered', 'return (pcall(function() return {} < {} end))', [false]],
]);

check('locals, assignment and scope', [
	['a block local shadows and ends with its block', 'local x = 1 do local x = 2 x = x + 1 end local function f() return x end local x = 10 return f(), x', [1, 10]],
	['multiple assignment evaluates every expression first', "local a, b = 1, 2 a, b = b, a local t = {} local i = 1 i, t[i] = i + 1, 'x' return a, b, i, t[1], t[2]", [2, 1, 2, 'x', null]],
	['a const local', 'local limit<const> = 3 local n = 0 for i = 1, limit do n = n + i end return n', [6]],
	['a to-be-closed local is closed when its block ends, however it ends', `local log = ''
local function closer(name) return setmetatable({}, { __close = function(_, err) log = log .. name .. (err ~= nil and '!' or '') .. ' ' end }) end
do local a <close> = closer('a') local b <close> = closer('b') log = log .. 'body ' end
for i = 1, 3 do local c <close> = closer('c' .. i) if i == 2 then break end end
local function early() local d <close> = closer('d') return 'r1', 'r2' end
local r1, r2 = early()
do local e <close> = closer('e') goto out end ::out::
local ok = pcall(function() local f <close> = closer('f') error('boom') end)
local g <close>, h = nil, false
return log, r1, r2, ok, (pcall(function() local x <close> = 1 end))`, ['body b a c1 c2 d e f! ', 'r1', 'r2', false, false]],
	['augmented assignment evaluates its target once', `local a = 5 a += 2 a -= 1 a *= 3 a /= 2 a %= 5 a ^= 2
local t = { n = 1 } local calls = 0
local function pick() calls = calls + 1 return t end
pick().n += 4
return a, t.n, calls`, [float(16), 5, 1]],
]);

check('control flow', [
	['while, repeat and break', `local n = 0 while true do n = n + 1 if n == 4 then break end end
local m = 0 repeat local done = m >= 2 m = m + 1 until done
return n, m`, [4, 3]],
	['numeric for counts in Integers, in Floats, downwards and not at all', `local s = 0 for i = 1, 2, 0.5 do s = s + i end
local down = '' for i = 3, 1, -1 do down = down .. i end
local none = 0 for i = 5, 1 do none = none + 1 end
local top = 0 for i = 2147483646, 2147483647 do top = top + 1 end
return s, down, none, top`, [float(4.5), '321', 0, 2]],
	['a numeric for with step zero is an error', 'local step = 0 return (pcall(function() for i = 1, 2, step do end end))', [false]],
	['generic for calls its iterator until it returns nil', `local sum, keys = 0, ''
for key, value in next, { 10, 20, 30 } do sum = sum + value keys = keys .. key end
local function upto(limit, at) if at < limit then return at + 1 end end
local seen = '' for at in upto, 3, 0 do seen = seen .. at end
return sum, keys, seen`, [60, '123', '123']],
	['a table may lose entries while next walks it', 'local t = { a = 1, b = 2, c = 3, d = 4 } local n = 0 for key in next, t do t[key] = nil n = n + 1 end return n, next(t)', [4, null]],
	['goto', 'local n = 0 for i = 1, 5 do if i % 2 == 0 then goto continue end n = n + i ::continue:: end return n', [9]],
]);

check('functions', [
	['missing arguments are nil and extra ones are dropped', 'local function f(a, b) return a, b end local a, b = f(1) local c, d = f(1, 2, 3) return a, b, c, d', [1, null, 1, 2]],
	['results adjust to their place', 'local function two() return 1, 2 end local a, b, c = two() local t = { two(), two() } local function none() end return a, b, c, #t, (two()), (none())',
		[1, 2, null, 3, 1, null]],
	['a variadic function can return more values than it received', `local function f(...)
	local a, b = ...
	return select('#', ...), a, b, ...
end
f(42)
local n, first, second = f(7)
return n, first, second, f(1, nil, 3)`, [1, 7, null, 3, 1, null, 1, null, 3]],
	['select', "return select('#'), select('#', nil, nil), select(2, 'a', 'b', 'c'), select(-1, 'a', 'b')", [0, 2, 'b', 'b']],
	['a closure keeps its own variable', `local function counter() local n = 0 return function() n = n + 1 return n end end
local a, b = counter(), counter()
local each = {} for i = 1, 3 do each[i] = function() return i end end
return a(), a(), b(), each[1](), each[3]()`, [1, 2, 1, 1, 3]],
	['recursion and tail calls', `local function fib(n) if n < 2 then return n end return fib(n - 1) + fib(n - 2) end
local function loop(n, total) if n == 0 then return total end return loop(n - 1, total + n) end
return fib(15), loop(20000, 0)`, [610, 200010000]],
	['methods', 'local t = { n = 2 } function t:twice(x) return self.n * x end function t.plain(x) return x end return t:twice(4), t.twice(t, 5), t.plain(3)', [8, 10, 3]],
	['calling a value that is no function is an error', 'local f return (pcall(function() return f() end))', [false]],
	['type', "return type(nil), type(true), type(1), type(1.5), type('s'), type({}), type(type)", ['nil', 'boolean', 'number', 'number', 'string', 'table', 'function']],
]);

check('tables', [
	['constructors and length', 'local t = { 1, 2, 3 } t[#t + 1] = 4 return #{}, #t, #{ n = 1 }, t[4], t[5]', [0, 4, 0, 4, null]],
	['an Integer and the equal Float are one key; other types are their own', "local t = {} t[1] = 'i' t[1.0] = 'f' t[2.5] = 'x' t['1'] = 's' t[true] = 'b' return t[1], t[2.5], t['1'], t[true], t[false]",
		['f', 'x', 's', 'b', null]],
	['nil and NaN are no keys', 'local t, unset, zero = {}, nil, 0.0 return (pcall(function() t[unset] = 1 end)), (pcall(function() t[zero / zero] = 1 end)), t[unset]',
		[false, false, null]],
	['reading or writing a field of nil is an error', 'local unset return (pcall(function() return unset.x end)), (pcall(function() unset.x = 1 end))', [false, false]],
]);

check('metatables', [
	['__index as a table and as a function', "local base = { greet = 'hi' } local t = setmetatable({}, { __index = base }) local u = setmetatable({}, { __index = function(_, key) return key .. '!' end }) return t.greet, t.other, u.x, rawget(u, 'x')",
		['hi', null, 'x!', null]],
	['__newindex is asked only for a key that is absent', 'local t = setmetatable({}, { __newindex = function(self, key, value) rawset(self, key, value * 2) end }) t.x = 2 local first = t.x t.x = 5 return first, t.x', [4, 5]],
	['__eq, __lt, __le, __len, __call and __concat', `local mt = { __eq = function() return true end, __lt = function() return true end, __le = function() return false end,
	__len = function() return 9 end, __call = function(self, x) return x end, __concat = function() return 'joined' end }
local a, b = setmetatable({}, mt), setmetatable({}, mt)
return a == b, a ~= b, a < b, a <= b, #a, a(5), a .. 'x', 'x' .. a`, [true, false, true, false, 9, 5, 'joined', 'joined']],
	["a metamethod's result reaches the operation that asked for it, and a tail-called builtin returns to the caller", `local mt = {}
mt.__add = function(a, b) return a.v + b.v end
mt.__lt = function(a, b) return a.v < b.v end
mt.__concat = function(a, b)
	local l = type(a) == 'table' and a.v or a
	local r = type(b) == 'table' and b.v or b
	return l .. '|' .. r
end
local function new(v) return setmetatable({ v = v }, mt) end
local a, b = new(3), new(5)
local function kind(x) return type(x) end
local function count(...) return select('#', ...) end
local less, sum = 0, 0
if a < b then less = less + 1 end
if b < a then less = less + 10 end
for i = 1, 3 do sum = sum + (a + b) end
return less, sum, 'x' .. a .. 'y' .. b .. 'z', kind(a), count(1, 2, 3), (kind(1))`, [1, 24, 'x3|y5|z', 'table', 3, 'number']],
	['a __concat call leaves the locals above its operands alone', `local mt = { __concat = function(a, b)
	local p, q, r, s = 1, 2, 3, 4
	return (type(a) == 'table' and a.v or a) .. '+' .. (type(b) == 'table' and b.v or b)
end }
local a = setmetatable({ v = 'a' }, mt)
local b, c, d = 'b', 7, 'd'
local two = a .. b
local three = c .. a .. b
return two, three, 1 .. a .. 2 .. a .. 3, b, c, d`, ['a+b', '7a+b', '1a+2a+3', 'b', 7, 'd']],
	['callable iterators and chained receivers preserve open arguments and results', `local step = setmetatable({limit=3}, {
	__call = function(self, delta, i) if i < self.limit then return i + 1, i + delta end end
})
local sum = 0
for i, n in step, 10, 0 do sum = sum + i + n end
local handler = setmetatable({id=4}, {__call=function(self, obj, ...) return self.id, obj.id, ... end})
local f = setmetatable({id=5}, {__call=handler})
local a, b, c, d = f(step(10, 1))
return sum, a, b, c, d, pcall(f, 6, nil, 7)`, [39, 4, 5, 2, 11, true, 4, 5, 6, null, 7]],
	['getmetatable', 'local mt = {} return getmetatable(setmetatable({}, mt)) == mt, getmetatable({})', [true, null]],
]);

check('errors', [
	['error raises any value and pcall returns it', "local ok, value = pcall(error, { code = 7 }) return ok, value.code, pcall(error, 'boom')", [false, 7, false, 'boom']],
	['pcall returns the results of a call that succeeds', 'return pcall(function(a, b) return a + b, a end, 2, 3)', [true, 5, 2]],
	['xpcall gives the error to its handler', "return xpcall(function() error('x', 0) end, function(message) return message .. '!' end)", [false, 'x!']],
	['recursion without end is an error the program can catch', 'return (pcall(function() local function down(n) return 1 + down(n + 1) end return down(1) end))', [false]],
]);

check('arithmetic events', [
	['a String that reads as a number is an arithmetic operand', "local a, b, c = '10', '0x10', '1.5' return a + 1, b * 2, c * 2, -a, '7' // 2, ' 7 ' % 4, 2 ^ '3'",
		[11, 32, float(3), -10, 3, 3, float(8)]],
	['a String is no bitwise operand, and a String that is no numeral is no arithmetic operand',
		"local a = '10' return (pcall(function() return a | 4 end)), (pcall(function() return ~a end)), (pcall(function() return 'x' + 1 end))",
		[false, false, false]],
	['__add, __sub, __mul, __div, __mod, __pow, __idiv and __unm', `local names = { '__add', '__sub', '__mul', '__div', '__mod', '__pow', '__idiv', '__unm' }
local mt = {} for _, name in next, names do mt[name] = function() return name end end
local a = setmetatable({}, mt)
return a + 1, 1 + a, a - 1, a * 1, a / 1, a % 1, a ^ 1, a // 1, -a`, ['__add', '__add', '__sub', '__mul', '__div', '__mod', '__pow', '__idiv', '__unm']],
	['__band, __bor, __bxor, __shl, __shr and __bnot', `local names = { '__band', '__bor', '__bxor', '__shl', '__shr', '__bnot' }
local mt = {} for _, name in next, names do mt[name] = function() return name end end
local a = setmetatable({}, mt)
return a & 1, 1 | a, a ~ 1, a << 1, a >> 1, ~a`, ['__band', '__bor', '__bxor', '__shl', '__shr', '__bnot']],
	['a metamethod receives the operands in order, a unary one its operand twice', `local mt = {}
local a = setmetatable({}, mt)
local function name(v) if v == a then return 'a' end return v .. '' end
mt.__sub = function(x, y) return name(x) .. '-' .. name(y) end
mt.__unm = function(x, y) return name(x) .. name(y) end
return a - 1, 1 - a, -a`, ['a-1', '1-a', 'aa']],
	['the first operand selects the metamethod, then the second', `local a = setmetatable({}, { __add = function() return 'a' end })
local b = setmetatable({}, { __add = function() return 'b' end })
local c = setmetatable({}, { __band = function() return 'c' end })
return a + b, b + a, '10' + a, a + 'x', 1.5 & c, '3' & c`, ['a', 'b', 'a', 'a', 'c', 'c']],
	['every operation calls its metamethod, also when the optimizer sees the same expression', `local count = 0
local v = setmetatable({}, { __add = function() count = count + 1 return count end })
local first, second = v + 1, v + 1
local sum = 0
for i = 1, 3 do sum = sum + (v + 1) end
return first, second, sum, count`, [1, 2, 12, 5]],
	['a metamethod result keeps its own truthiness', `local f = setmetatable({}, { __add = function() return false end, __unm = function() return nil end })
local results = {}
if f + 1 then results[1] = 'yes' else results[1] = 'no' end
if -f then results[2] = 'yes' else results[2] = 'no' end
return results[1], results[2]`, ['no', 'no']],
	['a metamethod may assign a captured local', `local x = 1
local t = setmetatable({}, { __add = function() x = nil return 0 end })
local _ = t + 1
if x then return 'stale' end
return 'fresh'`, ['fresh']],
	['a pair of shift and arithmetic operations takes events on either operation', `local t = setmetatable({}, { __add = function() return 3 end, __shl = function() return 4 end })
local u = setmetatable({}, { __bxor = function() return 'x' end })
local function f(a, b) return (a + b) << 2 end
local function g(a, b, c) return (a << b) ~ c end
return f(t, 1), f(1, 2), f('1', 1), g(t, 1, 1), g(1, 2, 1), g(1, 2, u)`, [12, 12, 8, 5, 5, 'x']],
	['a hot operation meets Numbers, Strings and tables', `local vector = {}
vector.__add = function(p, q) return setmetatable({ x = p.x + q.x }, vector) end
local acc, one = setmetatable({ x = 0 }, vector), setmetatable({ x = 1 }, vector)
local function add(p, q) return p + q end
local s = 0
for i = 1, 300 do s = add(s, i) acc = acc + one end
local t = setmetatable({}, { __add = function() return 'mm' end })
local w = setmetatable({}, { __add = function(p) return p + 1000 end })
local r = 0
for i = 1, 300 do if i < 200 then r = add(r, i) else r = add(r, w) end end
return s, acc.x, add('2', 3), add(t, 1), add(1.5, '0.5'), (pcall(add, {}, 1)), r`, [45150, 300, 5, 'mm', float(2), false, 120900]],
	['a loop keeps the values and fault order of its invariant Number operations', `local n, z, base = 7, 0, 3
local function stop() error('stop', 0) end
local function run() local i = 0 while true do stop() local q = n // z i = i + q end end
local _, message = pcall(run)
local out = {}
for i = 1, 3 do local k = base * 2 + 1 out[i] = i * k .. ':' .. (base .. 'x') .. -base end
return message, out[1], out[3]`, ['stop', '7:3x-3', '21:3x-3']],
]);

check('global declarations', [
	['a declared global is the global variable, and global stays a name elsewhere', `global pcall
global x, y = 10, 20
global function sum() return x + y end
local global = 5
return x, y, sum(), global`, [10, 20, 30, 5]],
	['initializing a global that is not nil is an error, checked from the last name to the first', `x = 1
local ok = pcall(function() global x, y = 10, 20 end)
return ok, x, y`, [false, 1, 20]],
	['a global function is in scope in its own body', 'global function count(n) if n == 0 then return 0 end return 1 + count(n - 1) end return count(3)', [3]],
	['a declaration without values keeps the value; missing values are nil', 'g = 4 do global g end local before = g global a, b = 1 return before, a, b', [4, 1, null]],
	['a collective declaration admits every free name again', 'global x = 1 global * y = x + 1 return y', [2]],
]);

// Lua 5.5 leaves open whether two evaluations of a function expression give the same
// function. BLua32 defines it: a function without captures is its function record, so
// every evaluation gives the same function; one with captures is a new closure.
check('function values', [
	['a function without captures is the same function every time it is made', `local function make() return function(x) return x + 1 end end
local a, b = make(), make()
local t = {} t[a] = 'a'
return a == b, rawequal(a, b), t[b], type(a), a(1)`, [true, true, 'a', 'function', 2]],
	['a function with captures is a new closure every time it is made', `local function make(k) return function(x) return x + k end end
local a, b = make(1), make(1)
local t = {} t[a] = 'a'
return a == b, t[b], a(1), b(2)`, [false, null, 2, 3]],
	['a function without captures runs as a protected call, a handler and a metamethod', `local function fail() error('no', 0) end
local function handler(m) return m .. '!' end
local ok1, m1 = pcall(fail)
local ok2, m2 = xpcall(fail, handler)
local proxy = setmetatable({}, { __index = function(_, k) return k .. '?' end, __call = function(_, v) return v * 3 end })
return ok1, m1, ok2, m2, proxy.x, proxy(4)`, [false, 'no', false, 'no!', 'x?', 12]],
	['a function that only uses functions without captures has no captures itself', `local function double(x) return x * 2 end
local twice = double
local function make() return function(x) return twice(double(x)) + 1 end end
return make() == make(), make()(3)`, [true, 13]],
	['a recursive function without other captures has no captures', `local function make()
	local function fact(n) if n <= 1 then return 1 end return n * fact(n - 1) end
	return fact
end
return make() == make(), make()(5)`, [true, 120]],
	['a function that uses an assigned local captures it', `local function one() return 1 end
local f = one
local function make() return function() return f() end end
local a, b = make(), make()
f = function() return 2 end
return a == b, a(), b()`, [false, 2, 2]],
	['mutually recursive functions through a forward declared local still call each other', `local odd
local function even(n) if n == 0 then return true end return odd(n - 1) end
odd = function(n) if n == 0 then return false end return even(n - 1) end
return even(10), odd(7), even(3)`, [true, true, false]],
]);

test('a program that breaks a global declaration does not compile', () => {
	for (const source of ['global a\nb = 1', 'global a return b', 'global a local function f() return b end',
		'global<const> c c = 1', 'global<const> * c = 1', 'global<const> f function f() end', 'global <close> a',
		'goto l global * ::l:: x = 1', 'local <const> a, b = 1, 2 b = 3']) {
		assert.throws(() => compileProgram(source, 0), undefined, source);
	}
});

sameOnNativeMachine();
