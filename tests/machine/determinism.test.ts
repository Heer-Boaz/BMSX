import test from 'node:test';
import assert from 'node:assert/strict';
import { levelOutcomes, sameOnNativeMachine } from '../helpers/machine_program';

// Contract 7, determinism: the same start state and the same input give the same result,
// however the host hands the machine its time. A libretro host grants a few hundred
// cycles at a time, a desktop host whole frames. The program below depends on exactly
// where in its work each VBlank interrupt lands, so its values may differ between O0 and
// O3; at each level they must be the same for every grant, and on the TypeScript and the
// C++ machine.

const PROGRAM = `local ack<const>: *word = 0x08000004
local mask<const>: *word = 0x08000008
local time_ms<const>: *word = 0x08010228
bss marks: word[4]
bss seen: word
bss counter: word
function irq(flags)
	if (flags & 4) ~= 0 and *seen < 4 then
		marks[*seen] = *counter
		*seen = *seen + 1
	end
	*ack = flags
end
*mask = 4
local slots = {}
while *seen < 4 do
	local count<const> = *counter + 1
	*counter = count
	slots[count & 255] = { count }
end
return marks[0], marks[1], marks[2], marks[3], *time_ms`;

test('the result does not depend on how the host grants time', async t => {
	const frames = levelOutcomes('whole frames', PROGRAM);
	await t.test('the program sees four VBlanks', () => {
		for (const outcome of frames) assert.ok('values' in outcome && outcome.values.length === 5, JSON.stringify(outcome));
	});
	for (const grant of [97, 1000, 33333]) await t.test(`grants of ${grant} cycles`, () =>
		assert.deepEqual(levelOutcomes(`grants of ${grant} cycles`, PROGRAM, grant), frames));
	await t.test('a second run', () => assert.deepEqual(levelOutcomes('a second run', PROGRAM), frames));
});

sameOnNativeMachine();
