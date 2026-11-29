import assert from 'node:assert/strict';
import { test } from 'node:test';
import { valueInteger } from '../../machine/ts/machine/cpu/value';
import { createCartlibCaseRom, readCartlibCaseResults } from '../helpers/cartlib_cpu';

test('table lookup preserves an open destination during a reentrant metamethod', () => {
	const rom = createCartlibCaseRom('', { optLevel: 3 });
	const lookup = rom.add(`
local seen = 0
local t
local observe<const> = function() return t end
local backing<const> = { value = 41 }
local receiver<const> = setmetatable({}, {
	__index = function(self, key)
		assert(self == observe())
		seen = seen + 1
		return backing[key]
	end,
	__newindex = function(self, key, value)
		assert(self == observe())
		backing[key] = value
	end,
})
t = receiver
t.value = 42
local copied<const> = t.value
t = t.value
return copied, t, seen
`);
	assert.deepEqual(readCartlibCaseResults(rom.run(lookup)), [42, 42, 2].map(valueInteger));
});
