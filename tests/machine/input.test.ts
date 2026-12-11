import test from 'node:test';
import assert from 'node:assert/strict';
import { INPUT_READING_WORDS, outcome, sameOnNativeMachine, type InputReadings, type ProgramValue, type Vibration } from '../helpers/machine_program';

// Contract 5, input controller: readings and vibration as a program sees them
// (docs/book1, "Input controller"). The host presents a prepared series of readings; a
// case is a system program, the values it returns and the vibrations the host received.
// Every case runs at O0 and O3, interpreted and as generated code, on the TypeScript and
// on the C++ machine, and must agree.

/** A reading with the given register words set; word 0 is the first keyboard word. */
const reading = (words: Readonly<Record<number, number>>) => {
	const all = new Array<number>(INPUT_READING_WORDS).fill(0);
	for (const [index, value] of Object.entries(words)) all[Number(index)] = value;
	return all;
};
const POINTER = 8, PAD = 12, PAD_WORDS = 7, CAN_VIBRATE = 40, KEY_A = 0x10;

const SETUP = `local control<const>: *word = 0x08000064
local status<const>: *word = 0x08000068
local keys<const>: *word = 0x0800006c
local pointer<const>: *word = 0x0800008c
local pads<const>: *word = 0x0800009c
local output<const>: *word = 0x0800010c
local function take()
	local before<const> = *status
	*control = 1
	while *status == before do end
end
`;

type Case = readonly [name: string, source: string, input: InputReadings, values: readonly ProgramValue[], vibrations?: readonly Vibration[]];

const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, source, input, values, vibrations] of cases) await t.test(name, () =>
		assert.deepEqual(outcome(name, SETUP + source, undefined, input.length === 0 ? undefined : input), vibrations === undefined ? { values } : { values, vibrations }));
});

check('readings', [
	['a reading is taken at the VBlank after ARM, and the registers keep it until the next one', `local start = *status
take()
local first, counted = keys[0], *status - start
local busy = 0 for i = 1, 400000 do busy = busy + 1 end
local kept, still = keys[0], *status - start
take()
return first, counted, kept, still, keys[0], *status - start`, [reading({ 0: KEY_A }), reading({})], [KEY_A, 1, KEY_A, 1, 0, 2]],
	['several ARM writes before a VBlank give one reading', `local start = *status
*control = 1
*control = 1
*control = 1
while *status == start do end
local busy = 0 for i = 1, 400000 do busy = busy + 1 end
return *status - start, keys[0]`, [reading({ 0: 1 }), reading({ 0: 2 })], [1, 1]],
	['presses and releases follow from two readings', `take()
local previous = keys[0]
local pressed, released = {}, {}
for index = 1, 3 do
	take()
	local current<const> = keys[0]
	pressed[index] = current & ~previous
	released[index] = previous & ~current
	previous = current
end
return pressed[1], released[1], pressed[2], released[2], pressed[3], released[3]`,
		[reading({}), reading({ 0: KEY_A }), reading({ 0: KEY_A }), reading({})], [KEY_A, 0, 0, 0, 0, KEY_A]],
	['every keyboard word, the pointer and all four pads are read', `take()
local pad3<const>: *word = pads + 3 * 28
return keys[1], keys[7], pointer[0], pointer[1] / 65536.0, pointer[2] / 65536.0, pointer[3], pads[0], pads[1] / 65536.0, pads[2] / 65536.0, pads[6], pad3[0], pad3[5], output[3]`,
		[reading({ 1: 0x100, 7: 0x80000000, [POINTER]: 5, [POINTER + 1]: 160 << 16, [POINTER + 2]: 0x00788000, [POINTER + 3]: 0xffff0000,
			[PAD]: 0x8001, [PAD + 1]: 0x8000, [PAD + 2]: 0xffff0000, [PAD + 6]: 0x10000, [PAD + 3 * PAD_WORDS]: 0x20000, [PAD + 3 * PAD_WORDS + 5]: 0x4000, [CAN_VIBRATE]: 0b1001 })],
		[0x100, -2147483648, 5, { float: 160 }, { float: 120.5 }, -65536, 0x8001, { float: 0.5 }, { float: -1 }, 0x10000, 0x20000, 0x4000, 0b1001]],
	['RESET clears the readings and the sample counter; other command values do nothing', `take()
local before = *status
*control = 3
*control = 0x10
local unchanged = keys[0]
*control = 2
return before > 0, unchanged, keys[0], *status, pads[0]`, [reading({ 0: KEY_A, [PAD]: 1 })], [true, KEY_A, 0, 0, 0]],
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
