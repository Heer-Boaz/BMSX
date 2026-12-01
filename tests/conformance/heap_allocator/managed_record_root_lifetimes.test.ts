import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bootManagedTestSystem, linkManagedTestSystem } from '../../helpers/managed_system';
import { BASE_FIRMWARE_MODULES, COROUTINE_FIRMWARE_MODULES } from '../../helpers/firmware_modules';
import { runGuestToHalt } from '../../helpers/cpu_execution';

const output = 0x08020000;
const source = `require('base')
local co<const> = require('coroutine')
record item x: i32 end
local out<const>: *u32 = ${output}
local factory<const> = function()
	local current: item = item{x = 401}
	return function(change: bool): i32
		if change then current = item{x = 409} end
		collectgarbage('collect')
		return current.x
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
	local retained<const> = item{x = 701}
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
out[3] = unbox<item>(result).x
out[31] = 2

local outside<const> = item{x = 811}
local success<const>, message<const> = pcall(function()
	local thrown<const> = item{x = 823}
	collectgarbage('collect')
	error(box(thrown))
end)
assert(not success)
collectgarbage('collect')
out[4] = outside.x
out[5] = unbox<item>(message).x
out[31] = 3

local weak<const> = setmetatable({}, {__mode = 'kv'})
local fill<const> = function()
	local transient<const> = item{x = 911}
	weak[box(transient)] = box(transient)
	assert(weak[box(transient)] == box(transient))
end
fill()
collectgarbage('collect')
out[6] = next(weak) == nil and 1 or 0
out[31] = 4
halt_until_irq`;

for (const optLevel of [0, 3] as const) test(`ordinary record roots survive capture, coroutine suspension and protected unwind (O${optLevel})`, () => {
	const linked = linkManagedTestSystem(source, optLevel, [...BASE_FIRMWARE_MODULES, ...COROUTINE_FIRMWARE_MODULES,
		{ path: 'tty/console', source: 'return {}' }]);
	const { cpu, memory } = bootManagedTestSystem(linked);
	runGuestToHalt(cpu, 40_000_000);
	assert.equal(memory.readRamRecordWord(output + 31 * 4), 4, 'all ordinary source phases completed');
	assert.deepEqual(Array.from({ length: 7 }, (_, index) => memory.readRamRecordWord(output + index * 4)),
		[401, 409, 409, 701, 811, 823, 1]);
});
