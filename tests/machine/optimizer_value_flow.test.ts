import test from 'node:test';
import assert from 'node:assert/strict';
import { cartOutcome } from '../helpers/machine_program';

// The optimizer follows values, not registers: a copy reads its source only
// while the source still holds that value, and a loop that starts at the
// function entry merges the argument with every later iteration. Each case
// runs at O0 and O3, interpreted and as generated code, on both machines.

test('a loop at the function entry keeps the argument on its first iteration', () => {
	assert.deepEqual(cartOutcome('entry_loop', `local function settle(n, flag)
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
return settle(0, true), settle(5, false), a, b`), { values: [0, 1, 5, 5] });
});

test('a copy outlives the overwrite of its source', () => {
	assert.deepEqual(cartOutcome('copy_overwrite', `local function shift(x, y)
	local a = x
	local b = y
	x = y
	y = a + 1
	return a, b, x, y, (a == b)
end
return shift(3, 7)`), { values: [3, 7, 7, 4, false] });
});
