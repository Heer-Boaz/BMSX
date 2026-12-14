import test from 'node:test';
import assert from 'node:assert/strict';
import { outcome, sameOnNativeMachine, soundOutcome, type ProgramValue } from '../helpers/machine_program';

// Contract 5, APU: the registers, commands, events and sample RAM as a program sees
// them, and the sound the host receives (docs/book1, "APU"). A case is a system program
// with the values it returns; a sound case also looks at the output frames the host took
// from the APU until the program ended. Every case runs at O0 and O3 on the TypeScript and on the C++ machine, and must agree.

const SETUP = `local irq_flags<const>: *word = 0x08000000
local dma0<const>: *word = 0x0800000c
local param<const>: *word = 0x08000120
local cmd<const>: *word = 0x08000174
local status<const>: *word = 0x08000178
local event<const>: *word = 0x0800017c
local selected_source<const>: *word = 0x0800018c
local active<const>: *word = 0x08000190
local slot<const>: *word = 0x08000194
local transfer<const>: *word = 0x080001e8
local queue<const>: *word = 0x080001f4
local sample_sequence<const>: *word = 0x08000200
local fault<const>: *word = 0x08010218
local function wait_frames(count)
	local target<const> = *sample_sequence + count
	while *sample_sequence < target do end
end
-- Write a command and wait until the APU has taken it from the queue.
local function command(code)
	*cmd = code
	while (*status & 0x20) == 0 do end
end
`;

// The parameter registers, by number.
const ADDR = 0, BYTES = 1, RATE = 2, CHANNELS = 3, BITS = 4, FRAMES = 5, LOOP_START = 8, LOOP_END = 9, SLOT = 10, RATE_STEP = 11, GAIN = 12, START = 13,
	FILTER_CONTROL = 14, FILTER_B0_B1 = 15, FADE = 18, GENERATOR = 19, DUTY = 20;
const PLAY = 1, STOP = 2, SET_GAIN = 3, PAUSE = 4, RESUME = 5;

/** Write parameter registers and a command. */
const apu = (code: number, parameters: Readonly<Record<number, number | string>>) =>
	Object.entries(parameters).map(([index, value]) => `param[${index}] = ${typeof value === 'number' ? `0x${(value >>> 0).toString(16)}` : value}\n`).join('') + `command(${code})\n`;
/** A square wave that is always at +32767, to hear gain by. */
const level = (slot: number, gain = 0x1000) => apu(PLAY, { [RATE]: 441, [FRAMES]: 1, [LOOP_END]: 1, [SLOT]: slot, [GAIN]: gain, [GENERATOR]: 1, [DUTY]: 0x1000 });
/** Mono PCM16 data at one source frame per output frame. */
const pcm = (name: string, frames: number, more: Readonly<Record<number, number | string>> = {}) =>
	apu(PLAY, { [ADDR]: name, [BYTES]: frames * 2, [RATE]: 44100, [CHANNELS]: 1, [BITS]: 16, [FRAMES]: frames, ...more });

type Case = readonly [name: string, source: string, values: readonly ProgramValue[]];
const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, source, values] of cases) await t.test(name, () => assert.deepEqual(outcome(name, SETUP + source), { values: values.map(value => typeof value === 'number' ? value | 0 : value) }));
});

check('registers and commands', [
	['the values after reset', `
return *status, queue[0], queue[1], queue[2], param[${RATE_STEP}], param[${GAIN}], param[${FILTER_B0_B1}], param[${DUTY}], *cmd, *active`,
		[0x20, 0, 16, 16, 0x10000, 0x1000, 0x4000, 0x800, 0, 0]],
	['PLAY starts the voice in its slot; the parameter registers return to their defaults', `rodata tone: i16[4] = { 100, 200, 300, 400 }
${pcm('tone', 4, { [LOOP_END]: 4, [SLOT]: 2, [GAIN]: 0x800 })}local after<const> = param[${GAIN}]
local unselected<const> = *status & 0x06
param[${SLOT}] = 2
return *active, after, param[${FRAMES}], unselected, *status & 0x06, *selected_source == tone, slot[${RATE}], slot[${GAIN}], slot[${LOOP_END}]`,
		[4, 0x1000, 0, 0x04, 0x06, true, 44100, 0x800, 4]],
	['SET_SLOT_GAIN changes the volume; PAUSE keeps the slot active; STOP_SLOT clears it without an event', `
${level(5)}${apu(SET_GAIN, { [SLOT]: 5, [GAIN]: 0x400 })}param[${SLOT}] = 5
local gain<const> = slot[${GAIN}]
${apu(PAUSE, { [SLOT]: 5 })}local paused<const> = *active
${apu(RESUME, { [SLOT]: 5 })}${apu(STOP, { [SLOT]: 5 })}param[${SLOT}] = 5
return gain, paused, *active, slot[${RATE}], event[3], *status & 0x04`,
		[0x400, 0x20, 0, 0, 0, 0]],
	['a voice without a loop ends by itself: the event registers and IRQ_APU report it', `rodata tone: i16[4] = { 100, 200, 300, 400 }
${pcm('tone', 4, { [SLOT]: 3 })}wait_frames(40)
return *active, event[0], event[1], event[2] == tone, event[3], *irq_flags & 0x20`,
		[0, 1, 3, true, 1, 0x20]],
	['an unknown command and sample data outside memory are faults; FAULT_ACK clears the fault', `
${apu(9, {})}local bad<const>, detail<const>, flagged<const> = fault[0], fault[1], *status & 1
fault[2] = 1
local cleared<const> = fault[0] | (*status & 1)
${apu(PLAY, { [ADDR]: 0x4007fff0, [BYTES]: 64, [RATE]: 44100, [CHANNELS]: 1, [BITS]: 16, [FRAMES]: 32, [SLOT]: 1 })}return bad, detail, flagged, cleared, fault[0], fault[1], *active`,
		[1, 9, 1, 0, 0x102, 0x4007fff0, 0]],
]);

check('sample RAM', [
	['the CPU writes sample RAM through the transfer port, and DMA reads it back', `bss received: word[24]
rodata counts: word[2] = { 20, 4 }
rodata offsets: word[2] = { 0, 0x40 }
transfer[2] = 0
transfer[0] = 0
transfer[2] = 1
for index = 0, 39 do transfer[1] = 0x5a000000 | index end
local last<const> = transfer[1]
for phase = 0, 1 do
	transfer[2] = 0
	transfer[0] = offsets[phase]
	dma0[1] = received + phase * 80
	dma0[2] = counts[phase]
	dma0[3] = 7
	dma0[5] = 1
	transfer[2] = 3
	while (dma0[4] & 1) ~= 0 do end
	transfer[2] = 0
end
local got<const>: *word = received
return last, got[0], got[19], got[20], got[23], transfer[0]`,
		[0x5a000027, 0x5a000000, 0x5a000013, 0x5a000010, 0x5a000013, 0x40]],
]);

type Heard = { left: (count: number) => number[]; right: (count: number) => number[]; all: number[] };
/**
 * Run a program and judge what the host heard, at each optimisation level: the left and
 * right samples of every output frame from the first one that is not silent.
 */
const heard = (name: string, source: string, judge: (sound: Heard) => void, values: readonly ProgramValue[] = []) => {
	const { outcome: ended, sounds } = soundOutcome(name, SETUP + source);
	assert.deepEqual(ended, { values });
	for (const sound of sounds) {
		const first = sound.findIndex(sample => sample !== 0) >> 1;
		assert.ok(first >= 0, 'the host received sound');
		const channel = (offset: number) => (count: number) => Array.from({ length: count }, (_, frame) => sound[(first + frame) * 2 + offset]);
		judge({ left: channel(0), right: channel(1), all: Array.from(sound.subarray(first * 2)) });
	}
};
const repeat = (value: number, count: number) => Array.from({ length: count }, () => value);

test('PCM plays directly from cart ROM while an independent DMA copy holds the CPU bus', () => {
	// Four 256-word bursts at 9 cycles/word + 5 setup cycles span at least
	// 12 DAC periods (768 cycles each). DMA writes CPU RAM, not sample RAM.
	const { outcome: ended, sounds } = soundOutcome('shared cart ROM', SETUP + `
rodata tone: i16[2048] = { ${Array.from({ length: 2048 }, (_, i) => i + 1).join(',')} }
bss copy: word[1024]
${pcm('tone', 2048)}
dma0[0] = tone
dma0[1] = copy
dma0[2] = 1024
dma0[3] = 0
local start<const> = *sample_sequence
dma0[5] = 1
return *sample_sequence - start >= 12, copy[0], copy[1023], dma0[4], *selected_source == tone`, 'cart');
	assert.deepEqual(ended, { values: [true, 0x00020001, 0x080007ff, 2, true] });
	for (const sound of sounds) {
		const first = sound.findIndex(sample => sample !== 0);
		assert.ok(first >= 0 && first + 24 <= sound.length);
		for (let i = first; i < sound.length; i += 2) {
			const expected = (i - first) / 2 + 1;
			assert.equal(sound[i], expected);
			assert.equal(sound[i + 1], expected);
		}
	}
});

test('sound', async t => {
	await t.test('a square wave at gain 1/4: 441 Hz is 50 frames up and 50 down, on both channels', () => {
		const wave = [...repeat(8191, 50), ...repeat(-8192, 50), ...repeat(8191, 50)];
		heard('square', `${apu(PLAY, { [RATE]: 441, [FRAMES]: 1, [LOOP_END]: 1, [SLOT]: 4, [GAIN]: 0x400, [GENERATOR]: 1 })}wait_frames(300)`,
			sound => assert.deepEqual([sound.left(150), sound.right(150)], [wave, wave]));
	});

	await t.test('a PCM16 loop repeats its frames, scaled by the gain', () => {
		heard('loop', `rodata tone: i16[4] = { 1000, 3000, -3001, -1000 }
${pcm('tone', 4, { [LOOP_END]: 4, [GAIN]: 0x800 })}wait_frames(100)`,
			sound => assert.deepEqual(sound.left(9), [500, 1500, -1501, -500, 500, 1500, -1501, -500, 500]));
	});

	await t.test('forward playback plays the intro from START once, then repeats the loop excluding its end frame', () => {
		heard('loop start', `rodata tone: i16[8] = { 100, 200, 300, 400, 500, 600, 700, 800 }
${pcm('tone', 8, { [LOOP_START]: 4, [LOOP_END]: 8, [START]: 1 })}wait_frames(100)`,
			sound => assert.deepEqual(sound.left(12), [200, 300, 400, 500, 600, 700, 800, 500, 600, 700, 800, 500]));
	});

	await t.test('rate step -1 plays backward, and the voice ends at frame 0', () => {
		heard('backward', `rodata tone: i16[4] = { 100, 200, 300, 400 }
${pcm('tone', 4, { [RATE_STEP]: 0xffff0000, [START]: 3 })}wait_frames(100)
return *active`, sound => assert.deepEqual(sound.left(6), [400, 300, 200, 100, 0, 0]), [0]);
	});

	await t.test('between two source frames the APU interpolates', () => {
		heard('interpolation', `rodata tone: i16[4] = { 0, 10000, -10000, 0 }
${pcm('tone', 4, { [RATE]: 22050 })}wait_frames(100)`,
			sound => assert.deepEqual(sound.left(6), [5000, 10000, 0, -10000, -5000, 0]));
	});

	await t.test('stereo PCM16 and unsigned PCM8', () => {
		heard('stereo', `rodata tone: i16[4] = { 1000, -2000, 3000, -4000 }
${apu(PLAY, { [ADDR]: 'tone', [BYTES]: 8, [RATE]: 44100, [CHANNELS]: 2, [BITS]: 16, [FRAMES]: 2, [LOOP_END]: 2 })}wait_frames(100)`,
			sound => assert.deepEqual([sound.left(3), sound.right(3)], [[1000, 3000, 1000], [-2000, -4000, -2000]]));
		heard('PCM8', `rodata tone: u8[4] = { 0x00, 0xff, 0x80, 0x81 }
${apu(PLAY, { [ADDR]: 'tone', [BYTES]: 4, [RATE]: 44100, [CHANNELS]: 1, [BITS]: 8, [FRAMES]: 4 })}wait_frames(100)`,
			sound => assert.deepEqual(sound.left(4), [-32768, 32512, 0, 256]));
	});

	await t.test('BADP: a block gives its start value changed by each 4-bit code', () => {
		// Header with one seek table entry (frame 0, block 0) at offset 36; the block of two frames at offset 44.
		const area = [...Array.from({ length: 28 }, () => 0), 1, 0, 0, 0, 36, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x02, 0x00, 0x09, 0x00, 0xe8, 0x03, 0x00, 0x00, 0x17, 0, 0, 0];
		heard('BADP', `rodata tone: u8[${area.length}] = { ${area.join(', ')} }
${apu(PLAY, { [ADDR]: 'tone', [BYTES]: area.length, [RATE]: 44100, [CHANNELS]: 1, [BITS]: 4, [FRAMES]: 2, 6: 44, 7: 9 })}wait_frames(100)`,
			sound => assert.deepEqual(sound.left(3), [1001, 1012, 0]));
	});

	await t.test('a voice plays from sample RAM at 40000000H', () => {
		heard('sample RAM', `
transfer[0] = 0x100
transfer[2] = 1
transfer[1] = 0x00c80064
transfer[2] = 0
${apu(PLAY, { [ADDR]: 0x40000100, [BYTES]: 4, [RATE]: 44100, [CHANNELS]: 1, [BITS]: 16, [FRAMES]: 2, [LOOP_END]: 2 })}wait_frames(100)`,
			sound => assert.deepEqual(sound.left(5), [100, 200, 100, 200, 100]));
	});

	await t.test('the mixer adds the voices and limits the sum; a negative gain inverts', () => {
		heard('mix', `${level(0, 0x0a00)}${level(1, 0x0a00)}wait_frames(100)`, sound => {
			const levels = new Set(sound.all.filter(sample => sample !== 0));
			assert.ok(levels.has(32767) && [...levels].every(sample => sample === 32767 || sample === 20479), `one voice gives 20479, two are limited to 32767: ${[...levels]}`);
		});
		heard('inverted', `${level(0, 0xfffff000)}wait_frames(100)`, sound => assert.deepEqual(sound.left(3), [-32767, -32767, -32767]));
	});

	await t.test('the filter of a voice: b0 = b1 = 1/2 averages two successive samples', () => {
		heard('filter', `rodata tone: i16[4] = { 8192, 0, -8192, 0 }
${pcm('tone', 4, { [FILTER_CONTROL]: 1, [FILTER_B0_B1]: 0x20002000 })}wait_frames(100)`,
			sound => assert.deepEqual(sound.left(4), [4096, 4096, -4096, -4096]));
	});

	await t.test('STOP_SLOT with a fade lowers the volume in a straight line, and then reports the end', () => {
		heard('fade', `${level(6)}wait_frames(50)
${apu(STOP, { [SLOT]: 6, [FADE]: 4 })}wait_frames(50)
return *active, event[0], event[1], event[3]`, sound => {
			const left = sound.all.filter((_, index) => index % 2 === 0);
			assert.deepEqual(left.slice(0, left.findLastIndex(sample => sample !== 0) + 1).slice(-5), [32767, 32767, 24575, 16383, 8191]);
		}, [0, 1, 6, 1]);
	});

	await t.test('a paused voice is silent and continues when resumed', () => {
		heard('pause', `${level(7)}wait_frames(50)
${apu(PAUSE, { [SLOT]: 7 })}wait_frames(50)
${apu(RESUME, { [SLOT]: 7 })}wait_frames(50)
${apu(STOP, { [SLOT]: 7 })}wait_frames(10)`, sound => {
			const left = sound.all.filter((_, index) => index % 2 === 0);
			assert.equal(left.reduce((count, sample, index) => count + Number(sample !== 0 && (index === 0 || left[index - 1] === 0)), 0), 2, 'sound, silence, sound');
		});
	});
});

sameOnNativeMachine();
