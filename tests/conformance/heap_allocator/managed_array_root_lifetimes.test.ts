import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bootManagedTestSystem, linkManagedTestSystem } from '../../helpers/managed_system';
import { BASE_FIRMWARE_MODULES, COROUTINE_FIRMWARE_MODULES } from '../../helpers/firmware_modules';
import { runGuestToHalt } from '../../helpers/cpu_execution';

const output = 0x08020000;
const source = `require('base')
local co<const> = require('coroutine')
record item x: i32 end
struct empty end
local out<const>: *u32 = ${output}
local factory<const> = function()
	local current: array<item> = array<item>{item{x = 401}}
	return function(change: bool): i32
		if change then current = array<item>{item{x = 409}} end
		collectgarbage('collect')
		return current[1].x
	end
end
local capture<const> = factory()
collectgarbage('collect')
out[0] = capture(false)
out[1] = capture(true)
collectgarbage('collect')
out[2] = capture(false)
out[31] = 1

local worker<const> = co.create(function()
	local retained<const> = array<item>{item{x = 701}}
	co.yield(17)
	collectgarbage('collect')
	return box(retained)
end)
local started<const>, marker<const> = co.resume(worker)
assert(started and marker == 17)
collectgarbage('collect')
collectgarbage('collect')
local resumed<const>, result<const> = co.resume(worker)
assert(resumed)
collectgarbage('collect')
out[3] = unbox<array<item>>(result)[1].x
out[31] = 2

local outside<const> = array<item>{item{x = 811}}
local success<const>, message<const> = pcall(function()
	local thrown<const> = array<item>{item{x = 823}}
	collectgarbage('collect')
	error(box(thrown))
end)
assert(not success)
collectgarbage('collect')
out[4] = outside[1].x
out[5] = unbox<array<item>>(message)[1].x
out[31] = 3

local weak_keys<const> = setmetatable({}, {__mode = 'kv'})
local fill_weak<const> = function()
	local transient<const> = array<item>{item{x = 911}}
	weak_keys[box(transient)] = box(transient)
	assert(weak_keys[box(transient)] == box(transient))
end
fill_weak()
collectgarbage('collect')
out[6] = next(weak_keys) == nil and 1 or 0
out[31] = 4

local held<const> = array<item?>(1)
local aliases<const> = held
local weak_values<const> = setmetatable({}, {__mode = 'v'})
local install<const> = function(index: i32): ()
	local child<const> = item{x = index}
	held[1] = child
	weak_values[box(index)] = box(child)
end
install(1)
collectgarbage('collect')
out[7] = weak_values[1] ~= nil and 1 or 0
install(2)
collectgarbage('collect')
out[8] = weak_values[1] == nil and weak_values[2] ~= nil and 1 or 0
out[9] = unbox<item>(box(aliases[1])).x
held[1] = nil
collectgarbage('collect')
out[10] = weak_values[2] == nil and 1 or 0
out[31] = 5

local make<const> = function(number: i32): array<item>
	local child<const> = item{x = number}
	collectgarbage('collect')
	return array<item>(1, child)
end
local nested<const> = array<array<item>>{make(101), make(103), make(107)}
collectgarbage('collect')
out[11] = nested[1][1].x + nested[2][1].x + nested[3][1].x
out[12] = #nested
-- Empty inline elements carry no payload or edges even at maximal i32 length.
local enormous<const> = array<empty>(0x7fffffff)
local zero<const> = array<i32>(0)
collectgarbage('collect')
out[13], out[14] = #enormous, #zero
out[15] = type(box(nested)) == 'array' and 1 or 0
out[16] = #(box(nested))
out[17] = tostring(box(nested)) == 'array' and 1 or 0
out[31] = 6
halt_until_irq`;

for (const optLevel of [0, 3] as const) test(`ordinary array roots survive nested allocation, captures, suspension and protected unwind (O${optLevel})`, () => {
	const linked = linkManagedTestSystem(source, optLevel, [...BASE_FIRMWARE_MODULES, ...COROUTINE_FIRMWARE_MODULES,
		{ path: 'tty/console', source: 'return {}' }]);
	const { cpu, memory } = bootManagedTestSystem(linked);
	runGuestToHalt(cpu, 65_000_000);
	assert.equal(memory.readRamRecordWord(output + 31 * 4), 6, 'all ordinary source phases completed');
	assert.deepEqual(Array.from({ length: 18 }, (_, index) => memory.readRamRecordWord(output + index * 4)),
		[401, 409, 409, 701, 811, 823, 1, 1, 1, 2, 1, 311, 3, 0x7fffffff, 0, 1, 3, 1]);
});
