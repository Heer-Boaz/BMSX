import test from 'node:test';
import assert from 'node:assert/strict';
import { INPUT_READING_WORDS, outcome, sameOnNativeMachine, type InputReadings } from '../helpers/machine_program';
import type { ProgramValue, Vibration } from '../../toolchain/corpus';

// Contract 5, input controller: the input ports and vibration as a program sees them. The
// host holds a prepared series of readings; the ports take the next one at every VBlank.
// A case is a system program, the values it returns and the vibrations the host received.
// Every case runs at O0 and O3 on the TypeScript and on the C++ machine, and must agree.

/** A reading with the given register words set; word 0 is the first keyboard word. */
const reading = (words: Readonly<Record<number, number>>) => {
	const all = new Array<number>(INPUT_READING_WORDS).fill(0);
	for (const [index, value] of Object.entries(words)) all[Number(index)] = value;
	return all;
};
const POINTER = 8, WHEEL = 11, PAD = 12, PAD_WORDS = 7, CAN_VIBRATE = 40, KEY_A = 0x10, KEY_B = 0x20;
const READ_ONLY = 3, WRITE_WORD = 0x802;

// fault[0..2] are the bus-fault CODE, ADDR and ACCESS.
const SETUP = `local ack<const>: *word = 0x08000004
local mask<const>: *word = 0x08000008
local keys<const>: *word = 0x0800006c
local pointer<const>: *word = 0x0800008c
local pads<const>: *word = 0x0800009c
local output<const>: *word = 0x0800010c
local fault<const>: *word = 0x08010208
bss frames: word
bss exceptions: word
function irq(flags)
	if (flags & 4) ~= 0 then *frames = *frames + 1 end
	*ack = flags
end
function exception()
	*exceptions = *exceptions + 1
	cop0.epc = cop0.epc + 4
end
*mask = 4
local function next_frame()
	local seen<const> = *frames
	while *frames == seen do await interrupt end
end
`;

type Case = readonly [name: string, source: string, input: InputReadings, values: readonly ProgramValue[], vibrations?: readonly Vibration[]];

const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, source, input, values, vibrations] of cases) await t.test(name, () =>
		assert.deepEqual(outcome(name, SETUP + source, undefined, input.length === 0 ? undefined : input), vibrations === undefined ? { values } : { values, vibrations }));
});

check('ports', [
	['the ports take the levels of the controls at every VBlank, unasked, and keep them until the next one', `local before<const> = keys[0]
next_frame()
local first<const> = keys[0]
local busy = 0 for i = 1, 20000 do busy = busy + 1 end
local kept<const>, frames_kept<const> = keys[0], *frames
next_frame()
return before, first, kept, frames_kept, keys[0], *frames`, [reading({ 0: KEY_A }), reading({ 0: KEY_B })], [0, KEY_A, KEY_A, 1, KEY_B, 2]],
	['presses and releases follow from two reads', `local previous = keys[0]
local pressed, released = {}, {}
for index = 1, 3 do
	next_frame()
	local current<const> = keys[0]
	pressed[index] = current & ~previous
	released[index] = previous & ~current
	previous = current
end
return pressed[1], released[1], pressed[2], released[2], pressed[3], released[3]`,
		[reading({ 0: KEY_A }), reading({ 0: KEY_A }), reading({})], [KEY_A, 0, 0, 0, 0, KEY_A]],
	['every keyboard word, the pointer and all four pads are read', `next_frame()
local pad3<const>: *word = pads + 3 * 28
return keys[1], keys[7], pointer[0], pointer[1] / 65536.0, pointer[2] / 65536.0, pointer[3], pads[0], pads[1] / 65536.0, pads[2] / 65536.0, pads[6], pad3[0], pad3[5], output[3]`,
		[reading({ 1: 0x100, 7: 0x80000000, [POINTER]: 5, [POINTER + 1]: 160 << 16, [POINTER + 2]: 0x00788000, [WHEEL]: 0xffff0000,
			[PAD]: 0x8001, [PAD + 1]: 0x8000, [PAD + 2]: 0xffff0000, [PAD + 6]: 0x10000, [PAD + 3 * PAD_WORDS]: 0x20000, [PAD + 3 * PAD_WORDS + 5]: 0x4000, [CAN_VIBRATE]: 0b1001 })],
		[0x100, -2147483648, 5, { float: 160 }, { float: 120.5 }, -65536, 0x8001, { float: 0.5 }, { float: -1 }, 0x10000, 0x20000, 0x4000, 0b1001]],
	['the wheel turns a counter: it adds every movement and keeps its count while the wheel rests', `local turns<const> = {}
for index = 1, 4 do
	next_frame()
	turns[index] = pointer[3]
end
return turns[1], turns[2], turns[3], turns[4]`,
		[reading({ [WHEEL]: 0x10000 }), reading({ [WHEEL]: 0x10000 }), reading({ [WHEEL]: 0xfffd0000 }), reading({})], [0x10000, 0x20000, -0x10000, -0x10000]],
	['the ports are read-only, and the two words below them are reserved: they read 0', `next_frame()
local reserved<const>: *word = 0x08000064
local first<const>, second<const> = reserved[0], reserved[1]
keys[0] = 0
local key_code<const>, key_address<const> = fault[0], fault[1]
fault[3] = 1
reserved[0] = 1
return first, second, keys[0], key_code, key_address, fault[0], fault[1], fault[2], *exceptions`,
		[reading({ 0: KEY_A })], [0, 0, KEY_A, READ_ONLY, 0x0800006c, READ_ONLY, 0x08000064, WRITE_WORD, 2]],
]);

check('vibration', [
	['APPLY sends pad, duration and intensity to the host at once; the parameters stay for the next pad', `output[0] = 0
output[1] = 0x8000
output[2] = 100
output[4] = 1
local command = output[4]
output[0] = 2
output[4] = 1
return command, output[0], output[1], output[2]`, [], [0, 2, 0x8000, 100], [[0, 100, 0.5], [2, 100, 0.5]]],
	['only the exact APPLY value has an effect, and an intensity above full is full', `output[0] = 1
output[1] = 0x30000
output[2] = 20
output[4] = 3
output[4] = 1
return output[0]`, [], [1], [[1, 20, 1]]],
]);

sameOnNativeMachine();
