import test from 'node:test';
import assert from 'node:assert/strict';
import { cartOutcome, float, sameOnNativeMachine } from '../helpers/machine_program';
import type { ProgramValue } from '../../toolchain/corpus';

// Contract 4, runtime compilation and the BIOS's own additions to the library
// (docs/book1, "BIOS runtime compilation"). A case is a cart program on the BIOS
// library and the values it returns. Every case runs at O0 and O3 on the TypeScript and on the C++ machine, and must agree.

type Case = readonly [name: string, source: string, values: readonly ProgramValue[]];

const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, source, values] of cases) await t.test(name, () => assert.deepEqual(cartOutcome(name, source), { values }));
});

check('load', [
	['typed pointers load, store and capture guest memory without changing table indexing', `bss ram: u16[4]
local run = assert(load([[
local p: *u16 = ...
*p = 0x1234
local function read(i) return p[i] end
p[1], p[2] = 0xffff, *p * 2
local signed<const>: *i16 = p
local t = { 7 }
return *p, read(1), signed[1], p[2], t[1]
]]))
return run(ram)`, [0x1234, 65535, -1, 0x2468, 7]],
	['untyped values cannot be dereferenced', `local fn, message = load('local n = 0; return *n')
return fn, type(message)`, [null, 'string']],
	['loaded closures keep separate captures and share live code across allocation pressure', `local factory = assert(load([[
local seed = ...
return function(step) seed = seed + step return seed, 'shared constant' end
]]))
local keep = factory(10)
local first = keep(1)
local sum = 0
for i = 1, 20000 do
	local next = factory(i)
	sum = sum + next(1)
end
return first, sum, keep(2)`, [11, 200030000, 13, 'shared constant']],
	['tail calls between loaded and ROM functions share one stack frame', `local step = assert(load('local f, n = ... return f(n - 1)'))
local function run(n)
	if n == 0 then return n, nil, 7 end
	return step(run, n)
end
return run(25000)`, [0, null, 7]],
	['load compiles text into a function and does not run it', `ran = 0
local chunk = load('ran = ran + 1 return ran * 10')
local before = ran
return type(chunk), before, chunk(), chunk(), ran`, ['function', 0, 10, 20, 2]],
	['a chunk takes its arguments as ... and returns any number of values', `local chunk = load('local a, b = ... return b, a, select("#", ...)')
return chunk(1, 2, 3)`, [2, 1, 3]],
	['text that does not compile gives nil and a message', `local chunk, message = load('return +')
local other = load('x = = 1')
return chunk, type(message), other`, [null, 'string', null]],
	['an environment table holds the globals of the chunk', `local environment = { total = 0, step = 3 }
local chunk = load('total = total + step return total', 'counter', 't', environment)
local first = chunk()
environment.step = 5
return first, chunk(), environment.total, getglobal('to' .. 'tal')`, [3, 8, 8, null]],
	['loaded code closes its to-be-closed locals and reads \\u{...} escapes', `local chunk = load([[
local log = ''
local function closer(name) return setmetatable({}, { __close = function(_, err) log = log .. name .. (err ~= nil and '!' or '') .. ' ' end }) end
do local a <close> = closer('a') local b <close> = closer('b') log = log .. 'body ' end
for i = 1, 3 do local c <close> = closer('c' .. i) if i == 2 then break end end
local function early() local d <close> = closer('d') return 'r1', 'r2' end
local r1, r2 = early()
local ok = pcall(function() local f <close> = closer('f') error('boom') end)
local u = '\\u{48}\\u{20AC}\\u{7FFFFFFF}'
return log, r1, r2, ok, (pcall(function() local x <close> = 1 end)), u == 'H\\226\\130\\172\\253\\191\\191\\191\\191\\191']])
return chunk()`, ['body b a c1 c2 d f! ', 'r1', 'r2', false, false, true]],
	['loaded code shifts with the precedence of Lua', `return (load('local x, n = ... return x >>> n, x <<< n, x >>> 2, x << 1, x >> 28, (x + 1) >>> 1 << 2, 1 + 6 >>> 1, x & 3 << 1'))(-7, 1)`,
		[-4, -14, -2, -14, 15, -12, 3, 0]],
	['floor division by a power of two rounds down', `return (load('local x, y = ... return x // 1, x // 2, x // 65536, y // 4'))(-7, -7.5)`, [-7, -4, -1, float(-2)]],
	['unary & takes an address, and loaded code has no addressable storage: it does not compile', `return load('local x = 1 return &x'), load('return &"name"'), (load('return 6 & 3'))()`, [null, null, 2]],
	['a local list with two to-be-closed variables does not compile', `return load('local a <close>, b <close> = nil, nil'), (load('local a <close> = nil a = 1'))`, [null, null]],
	['loaded code declares globals the way Lua 5.5 does', `local chunk = load([[
global pcall
global x, y = 10, 20
global function sum() return x + y end
local again = pcall(function() global x = 1 end)
local global = 5
do global<const> * end
return x, y, sum(), again, global]])
return chunk()`, [10, 20, 30, false, 5]],
	['a free name in the scope of a global declaration, or a write to a const global, does not compile', `return load('global a b = 1'),
	load('global a local function f() return b end'), load('global<const> c c = 1'), load('global<const> * c = 1'),
	load('global <close> a'), (load('local <const> a, b = 1, 2 b = 3'))`, [null, null, null, null, null, null]],
	['the BIOS defines the library globals: initializing one again is an error', `return (pcall(load('global print = 1'))), (pcall(load('global print return print ~= nil')))`, [false, true]],
	['loaded code has the language of a program: closures, loops, tables, methods and errors', `local chunk = load([[
local function counter() local n = 0 return function() n = n + 1 return n end end
local next_value, list = counter(), {}
for index = 1, 3 do list[#list + 1] = next_value() * 2 end
local object = { scale = 10 } function object:apply(value) return value * self.scale end
local total = 0 for _, value in ipairs(list) do total = total + object:apply(value) end
local ok, raised = pcall(error, 'inner', 0)
local n = 0 while n < 5 do n = n + 1 if n == 3 then break end end
return total, table.concat(list, ','), ok, raised, n, ('x'):rep(2) .. #list]])
return chunk()`, [120, '2,4,6', false, 'inner', 3, 'xx3']],
	['an error raised in loaded code is caught like any other', `local chunk = load('local unset return unset.field')
return (pcall(chunk)), (pcall(load('error({ code = 2 })')))`, [false, false]],
	['compile_syntax compiles a tree built with the factory', `local factory = lua_compiler.syntax_factory
local syntax = factory.syntax
local chunk = lua_compiler.compile_syntax(factory.chunk(factory.block({
	factory.return_statement({ factory.binary_expression(syntax.binary_multiply, factory.number_literal(6), factory.number_literal(7)) }),
})), 'syntax')
return chunk()`, [42]],
]);

check('additions to the library', [
	['table.copy copies the entries of a table, not its metatable', `local inner = {}
local source = setmetatable({ 1, 2, key = inner }, { __index = function() return 'meta' end })
local copy = table.copy(source)
copy[1] = 9
return copy ~= source, copy[2], copy.key == inner, source[1], getmetatable(copy), rawget(copy, 'absent'), (pcall(table.copy, 1))`, [true, 2, true, 1, null, null, false]],
	['string.from_bytes copies bytes from memory into a String', `data bytes: u8[] = { 72, 0, 255, 105 }
local text = string.from_bytes(bytes, #bytes)
return #text, string.byte(text, 1), string.byte(text, 2), string.byte(text, 3), string.from_bytes(bytes + 3, 1), string.from_bytes(bytes, 0)`, [4, 72, 0, 255, 'i', '']],
	['math.sign', `return math.sign(-3), math.sign(0), math.sign(2.5)`, [-1, 0, 1]],
]);

sameOnNativeMachine();
