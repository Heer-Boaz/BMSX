import assert from 'node:assert/strict';
import test from 'node:test';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';
import { COROUTINE_FIRMWARE_MODULES } from '../helpers/firmware_modules';
import { runGuestToHalt } from '../helpers/cpu_execution';

test('closing a coroutine retires its escaped debugger scopes without resuming it or retiring another thread’s scope', () => {
	const system = linkManagedTestSystem(`
bss outcome: word
local co<const> = require('coroutine')
local scopes<const> = require('debug/frame_scopes')
local parent<const> = scopes.open(co.running())
local first, second
local thread<const> = co.create(function()
	first = scopes.open(co.running())
	second = scopes.open(co.running())
	co.yield()
	*outcome = 2
end)
local resumed<const> = co.resume(thread)
if resumed and first.thread == thread and second.thread == thread and co.close(thread) then
	if *outcome == 0 and first.thread == nil and second.thread == nil and parent.thread == co.running() then
		scopes.close(parent)
		if parent.thread == nil then *outcome = 1 end
	end
end
halt_until_irq
`, 3, COROUTINE_FIRMWARE_MODULES);
	const { cpu, memory } = bootManagedTestSystem(system);
	runGuestToHalt(cpu, 3_000_000);
	const result = system.symbols.metadata.staticScopes.declarations.find(d => d.name === 'outcome')!;
	assert.ok('address' in result);
	assert.equal(memory.readRamRecordWord(result.address), 1);
});
