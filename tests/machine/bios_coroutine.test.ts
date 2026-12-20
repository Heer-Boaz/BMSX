import test from 'node:test';
import assert from 'node:assert/strict';
import { cartOutcome, sameOnNativeMachine } from '../helpers/machine_program';
import type { ProgramValue } from '../../toolchain/corpus';

// Contract 4, coroutine: the library as Lua 5.5 defines it. A case is a cart program on
// the BIOS library and the values it returns; the wording of an error message is not
// checked. Every case runs at O0 and O3 on the
// TypeScript and on the C++ machine, and must agree.

type Case = readonly [name: string, source: string, values: readonly ProgramValue[]];

const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, source, values] of cases) await t.test(name, () => assert.deepEqual(cartOutcome(name, source), { values }));
});

check('resume and yield', [
	['an IRQ cannot run another thread’s close methods or consume its continuation', `closed, rejected = false, false
local mt = { __close = function() closed = true end }
parked = coroutine.create(function()
	local x <close> = setmetatable({}, mt)
	coroutine.yield()
end)
assert(coroutine.resume(parked))
function irq(flags)
	mem[0x08000008] = 0
	mem[0x08000004] = flags
	rejected = not pcall(coroutine.close, parked)
end
mem[0x08000008] = 4
await interrupt
local before, state = closed, coroutine.status(parked)
return rejected, before, state, coroutine.close(parked), closed`, [true, false, 'suspended', true, true]],
	['arguments go in through resume and out through yield, nil values included', `local producer = coroutine.create(function(a, b)
	local x, y, z = coroutine.yield(a + b, nil, 'ready')
	return x + z, y, b
end)
local before = coroutine.status(producer)
local first_ok, first, gap, label = coroutine.resume(producer, 10, 3)
local between = coroutine.status(producer)
local final_ok, final, middle, original = coroutine.resume(producer, 17, nil, 23)
return before, first_ok, first, gap, label, between, final_ok, final, middle, original, coroutine.status(producer), (coroutine.resume(producer))`,
		['suspended', true, 13, null, 'ready', 'suspended', true, 40, null, 3, 'dead', false]],
	['every result of yield and of the function is passed on', `local co = coroutine.create(function(...) local n = select('#', coroutine.yield(...)) return n, ... end)
local function count(...) return select('#', ...) end
return count(coroutine.resume(co, nil, nil)), count(coroutine.resume(co, 1, nil, nil, nil)), count(coroutine.resume(coroutine.create(function() end)))`, [3, 4, 1]],
	['a coroutine keeps its locals and its calls in progress', `local function inner(n) local got = coroutine.yield(n) return got * 2 end
local co = coroutine.create(function(start) local total = start for i = 1, 3 do total = total + inner(i) end return total end)
local seen = ''
local ok, value = coroutine.resume(co, 100)
while coroutine.status(co) ~= 'dead' do seen = seen .. value ok, value = coroutine.resume(co, value * 10) end
return seen, value`, ['123', 220]],
	['a generic for can be driven by a coroutine', `local function range(limit) local co = coroutine.create(function() for i = 1, limit do coroutine.yield(i) end end)
	return function() local _, value = coroutine.resume(co) return value end end
local sum = 0 for value in range(4) do sum = sum + value end return sum`, [10]],
	['coroutines resume each other; the one that waits is normal', `local outer
local inner = coroutine.create(function() coroutine.yield(coroutine.status(outer)) end)
outer = coroutine.create(function() local _, seen = coroutine.resume(inner) return seen, coroutine.status(outer) end)
return select(2, coroutine.resume(outer))`, ['normal', 'running']],
	['yield crosses pcall, and the pcall still catches a later error', `local co = coroutine.create(function() return pcall(function() local got = coroutine.yield('in') error({ got }) end) end)
local _, first = coroutine.resume(co)
local ok, caught, thrown = coroutine.resume(co, 7)
return first, ok, caught, thrown[1]`, ['in', true, false, 7]],
]);

check('errors', [
	['an error ends the coroutine and is returned by resume, not raised', `local co = coroutine.create(function() error({ code = 5 }) end)
local outer_ok, ok, value = pcall(coroutine.resume, co)
return outer_ok, ok, value.code, coroutine.status(co), (coroutine.resume(co))`, [true, false, 5, 'dead', false]],
	['a coroutine cannot resume itself or the coroutine that waits for it', `local outer
local inner = coroutine.create(function() return (coroutine.resume(outer)) end)
outer = coroutine.create(function() local me = coroutine.running() return (coroutine.resume(me)), select(2, coroutine.resume(inner)) end)
return select(2, coroutine.resume(outer))`, [false, false]],
	['yield in the main thread is an error', 'return (pcall(coroutine.yield, 1))', [false]],
	['wrong arguments are errors', `local unset
return (pcall(coroutine.create, 1)), (pcall(coroutine.resume, {})), (pcall(coroutine.status, unset)), (pcall(coroutine.isyieldable, unset))`, [false, false, false, false]],
]);

check('running, isyieldable and close', [
	['running tells the main thread from a coroutine', `local main, is_main = coroutine.running()
local co co = coroutine.create(function() local me, main_too = coroutine.running() return me == co, main_too, me == main end)
return type(main), is_main, select(2, coroutine.resume(co))`, ['thread', true, true, false, false]],
	['only a coroutine may yield, and not from an xpcall handler', `local co = coroutine.create(function()
	local in_handler = select(2, xpcall(function() error('x', 0) end, function() return coroutine.isyieldable() end))
	return coroutine.isyieldable(), in_handler, coroutine.isyieldable(coroutine.running())
end)
return coroutine.isyieldable(), coroutine.isyieldable(co), select(2, coroutine.resume(co))`, [false, true, true, false, true]],
	['close ends a suspended coroutine: the rest does not run and captured variables keep their value', `local reached, shared = false
local co = coroutine.create(function() local n = 1 shared = function() n = n + 1 return n end coroutine.yield() reached = true end)
coroutine.resume(co)
return coroutine.close(co), coroutine.status(co), reached, shared(), (coroutine.resume(co)), coroutine.close(co)`, [true, 'dead', false, 2, false, true]],
	['close reports the error of a failed coroutine once', `local co = coroutine.create(function() error('bad', 0) end)
coroutine.resume(co)
local ok, value = coroutine.close(co)
return ok, value, coroutine.close(co), coroutine.close(coroutine.create(function() end))`, [false, 'bad', true, true]],
	['a coroutine that closes itself ends there; one that waits for another cannot be closed', `local after = false
local self_closing = coroutine.create(function() coroutine.close() after = true end)
local function count(...) return select('#', ...) end
local results = count(coroutine.resume(self_closing))
local outer
local inner = coroutine.create(function() return (pcall(coroutine.close, outer)) end)
outer = coroutine.create(function() return select(2, coroutine.resume(inner)) end)
return results, after, coroutine.status(self_closing), select(2, coroutine.resume(outer))`, [1, false, 'dead', false]],
]);

check('wrap', [
	['a builtin can be the entry function and suspend', `local step = coroutine.wrap(coroutine.yield)
local first = step(12)
return first, step(nil, 34)`, [12, null, 34]],
	['wrap returns a function that resumes and gives the values without the leading true', `local next_value = coroutine.wrap(function(first) local got = coroutine.yield(first + 1) return got * 2, 'end' end)
local a = next_value(1)
local b, c = next_value(10)
return a, b, c, (pcall(next_value))`, [2, 20, 'end', false]],
	['an error in a wrapped coroutine is raised in the caller', "local fail = coroutine.wrap(function() error({ code = 3 }) end) local ok, value = pcall(fail) return ok, value.code", [false, 3]],
]);

sameOnNativeMachine();
