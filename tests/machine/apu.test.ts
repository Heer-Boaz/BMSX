import assert from 'node:assert/strict';
import test from 'node:test';
import { configureFade } from 'bmsx-machine/machine/devices/audio/voice';
import { ApuOutputMixer } from 'bmsx-machine/machine/devices/audio/output';
import { AudioControllerState } from 'bmsx-machine/machine/devices/audio/save_state';
import { Memory } from 'bmsx-machine/machine/memory/memory';
import { APU_SAMPLE_RAM_BYTES } from 'bmsx-spec/audio/apu';
import { PSX_MACHINE_SPEC } from 'bmsx-spec/bmsx/model';
import { outcome, sameOnNativeMachine, soundOutcome } from '../helpers/machine_program';

const setup = `
local apu<const>: *word = 0x08000120
local function wait(n)
	local target<const> = apu[56] + n
	while apu[56] < target do end
end
local function put(dest, value)
	apu[1] = dest
	apu[2] = value
end
local function live(dest, value)
	apu[4] = dest
	apu[5] = value
end
local function patch(ctrl, length)
	put(0, ctrl)
	put(1, length)
	put(6, 65536)
	put(9, 4096)
	put(10, 0x40004000)
	put(13, 0x8000)
	put(19, 44100)
end
`;

test('independent timed rows, purge at the write boundary, W1C and a held level interrupt', () => {
	assert.deepEqual(outcome('queues', setup + `
local flags<const>: *word = 0x08000000
apu[0] = apu[56] + 800
put(0x8000, 1)
apu[23] = 1
put(0x8000, 2)
apu[3] = apu[56] + 12
live(0x8000, 4)
apu[10] = 1
wait(20)
local ack<const>: *word = 0x08000004
*ack = 0x20
local first<const> = *flags & 0x20
local ended<const> = apu[15]
apu[15] = ended
*ack = 0x20
return apu[6], apu[7], ended, first, *flags & 0x20, apu[53], apu[13]`), {
		values: [0x00ff0001, 0x00200000, 4, 32, 0, 1, 0],
	});
});

test('one strobe starts all 32 oscillators including bit 31; live words win', () => {
	assert.deepEqual(outcome('32 voices', setup + `
for i = 0, 31 do
	put(i * 32, 0x8c000000)
	put(i * 32 + 1, 1)
	put(i * 32 + 4, 1)
end
local target<const> = apu[56] + 32
apu[0] = target
apu[3] = target
put(31 * 32 + 6, 100)
live(31 * 32 + 6, -300)
put(0x8000, 0xffffffff)
apu[17] = 31
wait(40)
return apu[13], apu[20], apu[53], apu[26]`), { values: [-1, -300, 0, 0] });
});

test('two alarm refills stage 32 patches while LIVE changes the old sound, then both banks start together', () => {
	const { outcome: ended, sounds } = soundOutcome('alarm refill', setup + `
rodata old: i16[1] = {7}
rodata chord: i16[2] = {64, 32}
local ack<const>: *word = 0x08000004
local mask<const>: *word = 0x08000008
bss phase: word
function irq(flags)
	local alarm<const> = apu[12]
	apu[9] = 16
	*ack = flags
	-- Each refill fits 16 patches of 14 records. Three patches fit one MUSIC edge.
	-- The old sound uses bank 0 of slot 0, so even slots load their other bank.
	local first<const> = *phase * 16
	for slot = first, first + 15 do
		local d<const> = (slot << 5) | (((slot & 1) ~ 1) << 10)
		apu[0] = alarm + 32 + (slot - first) // 3
		put(d, 0x83000000 | chord)
		put(d + 1, 2)
		put(d + 2, 0)
		put(d + 3, 0)
		put(d + 4, 0)
		put(d + 6, 65536)
		put(d + 9, 4096)
		put(d + 10, slot & 1 == 0 and 0x4000 or 0x40000000)
		put(d + 13, 0x8000)
		put(d + 17, slot)
		put(d + 19, 44100)
		put(d + 21, 0)
		put(d + 22, 0)
		put(d + 23, 0)
	end
	*phase = *phase + 1
	if *phase == 1 then
		apu[12] = alarm + 64
	else
		apu[0] = alarm + 64
		put(0x8000, 0xaaaaaaaa)
		put(0x8001, 0x55555555)
	end
end
local start<const> = apu[56] + 32
apu[0] = start
patch(0x8b000000 | old, 1)
put(4, 1)
put(0x8000, 1)
apu[3] = start + 96
live(9, 8192)
apu[12] = start + 64
apu[10] = 16
*mask = 0x20
while *phase < 2 do await interrupt end
while apu[56] < start + 208 do end
return apu[25], apu[26], apu[15], apu[53], apu[22] - start`);
	assert.deepEqual(ended, { values: [0, 0, -1, 32, 193] });
	for (const pcm of sounds) {
		const first = pcm.findIndex(x => x !== 0);
		assert.ok(first >= 0);
		for (let i = 0; i < 192 * 2; ++i) assert.equal(pcm[first + i], i < 96 * 2 ? 7 : 14);
		assert.deepEqual(Array.from(pcm.subarray(first + 384, first + 390)), [1024, 1024, 512, 512, 0, 0]);
	}
});

test('LIVE KILL leaves a later MUSIC start intact; a coincident KILL defeats ON without END', () => {
	assert.deepEqual(outcome('kill and scheduled starts', setup + `
local start<const> = apu[56] + 64
apu[0] = start
patch(0x8c000000, 1)
put(4, 1)
put(0x8000, 1)
apu[0] = start + 40
put(0x8000, 1)
apu[0] = start + 80
put(0x8000, 1)
apu[3] = start + 10
live(0x8003, 1)
apu[3] = start + 80
live(0x8003, 1)
while apu[56] < start + 20 do end
local killed<const>, pending<const> = apu[13], apu[6] & 65535
while apu[56] < start + 60 do end
local restarted<const> = apu[13]
while apu[56] < start + 90 do end
return killed, pending, restarted, apu[13], apu[53], apu[15]`), { values: [0, 2, 1, 0, 0, 0] });
});

test('two short notes can finish between reads: END counts both but retains only the last tag', () => {
	assert.deepEqual(outcome('two ends before ack', setup + `
local start<const> = apu[56] + 32
apu[0] = start
patch(0x84000000, 2)
put(17, 91)
put(0x8000, 1)
apu[0] = start + 7
put(17, 92)
put(0x8000, 1)
while apu[56] < start + 20 do end
return apu[13], apu[15], apu[53], apu[21], apu[22] - start`), { values: [0, 1, 2, 92, 8] });
});

test('DMA copies the same cart ROM while PCM runs independently of the CPU bus', () => {
	const { outcome: ended, sounds } = soundOutcome('shared cart ROM', setup + `
rodata tone: i16[2048] = { ${Array.from({ length: 2048 }, (_, i) => i + 1).join(',')} }
bss copy: word[1024]
local dma<const>: *word = 0x0800000c
patch(0x83000000 | (tone & 0xffffff), 2048)
put(23, (tone >> 24) & 31)
put(0x8000, 1)
wait(4)
dma[0] = tone
dma[1] = copy
dma[2] = 1024
dma[3] = 0
local start<const> = apu[56]
dma[5] = 1
return apu[56] - start >= 12, copy[0], copy[1023], dma[4], apu[13]`, 'cart');
	assert.deepEqual(ended, { values: [true, 0x00020001, 0x080007ff, 2, 1] });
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

const vector = (name: string, program: string, expected: number[]) => test(name, () => {
	const { sounds } = soundOutcome(name, setup + program + '\nwait(80)');
	for (const sound of sounds) {
		const first = sound.findIndex(sample => sample !== 0) & ~1;
		assert.ok(first >= 0);
		assert.deepEqual(Array.from(sound.subarray(first, first + expected.length)), expected);
	}
});

vector('forward loop plays the intro once, starting before L', `
rodata tone: i16[8] = {100,200,300,400,500,600,700,800}
patch(0x8b000000 | tone, 8)
put(2, 1)
put(3, 4)
put(4, 8)
put(0x8000, 1)`, [200,300,400,500,600,700,800,500,600,700,800,500].flatMap(x => [x, x]));

const tone = `
rodata tone: i16[4] = {1000, 2000, 3000, 4000}
patch(0x83000000 | tone, 4)
`;
vector('pingpong reflects past inclusive endpoints and signed levels invert', tone + `
put(0, 0x93000000 | tone)
put(4, 3)
put(10, 0xc0004000)
put(0x8000, 1)`, [1000,-1000,2000,-2000,3000,-3000,4000,-4000,3000,-3000,2000,-2000,1000,-1000]);
vector('fractional reverse interpolates in address order', tone + `
put(2, 2)
put(21, 2048)
put(6, -65536)
put(0x8000, 1)`, [3500,3500,2500,2500,1500,1500,0,0]);
// A steep waveform exposes fractional phase drift. Derive each sample
// from absolute time, independently of the step and remainder accumulator.
for (const rate of [0x7fffffff, -0x80000000]) {
	const wave = [-32768, 0, 32767, 0];
	const hz = 0xffffffff;
	const pcm = Array.from({ length: 64 }, (_, n) => {
		const phase = Number((BigInt(n) * BigInt(rate) * BigInt(hz) / 44100n) & 0x3ffffn);
		const i = phase >>> 16;
		return wave[i] + (((wave[(i + 1) & 3] - wave[i]) * (phase & 65535)) >> 16);
	});
	vector(`full-width source frequency and signed rate ${rate} retain fractional loop phase`, `
rodata wave: i16[4] = {-32768,0,32767,0}
local start<const> = apu[56] + 8
apu[0] = start
patch(0x8b000000 | wave, 4)
put(4, 4)
put(6, ${rate})
put(19, 0xffffffff)
put(23, 32)
put(0x8000, 1)`, pcm.flatMap(x => [x, x]));
}

vector('pulse, two-sample attack, decay to half and independent gain ramp', `
patch(0x84000000, 8)
put(16, 0x08000000)
put(12, 0xc400)
put(13, 0x4000)
put(18, 0)
put(20, 4)
put(0x8000, 1)
put(0x8008, 1)`, [16383,16383,24575,24575,8191,8191,4095,4095,0,0]);
vector('high nibble first and continuous BADP in sample RAM', `
apu[27] = 1
apu[52] = 1
apu[51] = 0x11111111
wait(4)
patch(0x80000000, 4)
put(23, 128)
put(0x8000, 1)`, [1,1,2,2,3,3,4,4,0,0]);
vector('independent wet returns continue after the source ends', `
rodata hit: i16[1] = { 8192 }
patch(0x03000000 | hit, 1)
put(11, 0x40004000)
put(0x4001, 0x40004000)
put(0x4002, 0x40004000)
put(0x4005, 1024)
put(0x4006, 2048)
put(0x4008, 0x00030003)
put(0x4009, 0x00030003)
put(0x400a, 0x00010001)
put(0x400f, 0x4000)
put(0x4010, 3)
put(0x8000, 1)`, [8192,0,0,8192,0,0,8192,8192,0,0]);

vector('BADP jumps back to an odd nibble with the predictor before it', `
apu[27] = 1
apu[52] = 1
apu[51] = 0x11111111
wait(4)
patch(0x88000000, 8)
put(3, 3)
put(4, 6)
put(6, 32768)
put(23, 128)
put(25, 3)
put(0x8000, 1)`, [1,1,2,2,3,3,4,4,5,5,6,5,4,4,5,5,6,5,4].flatMap(x => [x, x]));

vector('signed biquad delays the previous tap and inverts the current one', tone + `
put(0, 0xc3000000 | tone)
put(14, 0x4000e000)
put(0x8000, 1)`, [-500,-500,0,0,500,500,1000,1000,0,0]);

const held = `
rodata wave: i16[1] = {4096}
local start<const> = apu[56] + 30
apu[0] = start
patch(0x8b000000 | wave, 1)
put(4, 1)
put(13, 0xc4008000)
put(0x8000, 1)
apu[0] = start + 3
`;
vector('OFF wins over pause and releases over two samples', held + `
put(0x8004, 1)
put(0x8002, 1)`, [4096,4096,4096,2048,0,0].flatMap(x => [x, x]));
vector('fade counts contributions, including the first at full gain', held + `
put(20, 3)
put(0x8007, 1)`, [4096,4096,4096,4096,2730,1365,0].flatMap(x => [x, x]));

vector('pausing freezes an in-progress fade until RESUME', held + `
put(20, 3)
put(0x8007, 1)
apu[0] = start + 4
put(0x8004, 1)
apu[0] = start + 8
put(0x8005, 1)`, [4096,4096,4096,4096,0,0,0,0,2730,1365,0].flatMap(x => [x, x]));

test('a quarter-second crossfade reaches both endpoints without further CPU writes', () => {
	const { outcome: ended, sounds } = soundOutcome('crossfade', setup + `
rodata wave: i16[2] = {4096,4096}
local ack<const>: *word = 0x08000004
local mask<const>: *word = 0x08000008
function irq(flags)
	apu[9] = 16
	*ack = flags
end
local start<const> = apu[56] + 64
apu[0] = start
for slot = 0, 1 do
	local d<const> = slot << 5
	put(d, 0x83000000 | wave)
	put(d + 1, 2)
	put(d + 9, slot == 0 and 4096 or 0)
	put(d + 10, slot == 0 and 0x4000 or 0x40000000)
	put(d + 13, 0x8000)
	put(d + 18, 4096)
	put(d + 19, 44100)
	put(d + 20, 11025)
end
put(0x8000, 1)
apu[0] = start + 16
put(0x8007, 1)
put(0x8000, 2)
put(0x8008, 2)
apu[12] = start + 16 + 11025 + 8
apu[10] = 16
*mask = 0x20
await interrupt
return apu[13], apu[15], apu[22] - start, apu[25], apu[26]`);
	assert.deepEqual(ended, { values: [2, 1, 11040, 0, 0] });
	for (const pcm of sounds) {
		const first = pcm.findIndex(x => x !== 0);
		assert.ok(first >= 0);
		const start = first + 2 * 16;
		for (let i = 0; i <= 11025; ++i) {
			const incoming = Math.trunc((i * 4096 + 11024) / 11025);
			assert.equal(pcm[start + 2 * i], 4096 - incoming);
			assert.equal(pcm[start + 2 * i + 1], incoming);
		}
	}
});

vector('RAMP retargets the remaining samples, holds silence and resumes from it', held + `
put(18, 0)
put(20, 4)
put(0x8008, 1)
apu[0] = start + 5
put(18, -2048)
apu[0] = start + 8
put(18, 0)
put(20, 0)
put(0x8008, 1)
apu[0] = start + 10
put(18, 1024)
put(20, 2)
put(0x8008, 1)`, [4096,4096,4096,4096,3072,2048,0,-2048,0,0,0,512,1024,1024].flatMap(x => [x, x]));

vector('the pitch control high half never drives gain, even after a ramp', held + `
put(8, 0xffff0000)
put(18, -1)
apu[0] = start + 5
put(20, 3)
put(0x8008, 1)
apu[0] = start + 8
put(18, 4096)`, [4096,4096,4096,4096,4096,4096,2730,1364,-1,-1,-1].flatMap(x => [x, x]));

vector('single-contribution ramps move between opposite signed limits in either direction', held + `
put(9, 0x7fffffff)
put(18, 0x80000000)
put(20, 1)
put(0x8008, 1)
apu[0] = start + 4
put(18, 0x7fffffff)
put(0x8008, 1)`, [4096,4096,4096,32767,-32768,32767,32767].flatMap(x => [x, x]));

vector('RAMP freezes on pause and does not displace a simultaneous stop fade', held + `
put(18, 8192)
put(20, 4)
put(0x8008, 1)
put(0x8004, 1)
apu[0] = start + 5
put(0x8005, 1)
apu[0] = start + 7
put(20, 2)
put(0x8008, 1)
put(0x8007, 1)`, [4096,4096,4096,0,0,4096,5120,6144,3072,0].flatMap(x => [x, x]));

vector('RAMP spans the full signed gain range and ON cancels the previous ramp', held + `
put(9, 0x80000000)
put(18, 0x7fffffff)
put(20, 2)
put(0x8008, 1)
apu[0] = start + 6
put(18, 0)
put(0x8008, 1)
apu[0] = start + 7
put(9, 42)
put(0x8000, 1)`, [4096,4096,4096,-32768,0,32767,32767,42,42,42].flatMap(x => [x, x]));

test('multi-wrap MARK and low-water crossing are published independently of END', () => {
	assert.deepEqual(outcome('mark', setup + `
local start<const> = apu[56] + 20
apu[0] = start
patch(0x8c000000, 6)
put(3, 2)
put(4, 6)
put(5, 3)
put(6, 11 * 65536)
put(23, 64)
put(0x8000, 1)
apu[0] = start + 3
put(0x8004, 1)
wait(36)
local pending<const> = apu[9]
apu[16] = 1
return apu[13], apu[14], apu[15], pending, apu[54], apu[18], apu[9]`),
		{ values: [1, 1, 0, 6, 3, 5, 4] });
});

vector('expansion DMA writes 32 PCM16 samples in high-nibble-first order', `
rodata codes: word[4] = {0x11111111,0x11111111,0x11111111,0x11111111}
local dma<const>: *word = 0x0800000c
apu[27] = 4
apu[52] = 4
dma[0] = codes
dma[2] = 4
dma[3] = 6
dma[5] = 1
wait(10)
patch(0x82000000, 32)
put(0x8000, 1)`, Array.from({ length: 32 }, (_, i) => i + 1).flatMap(x => [x, x]));

vector('fractional echo interpolates down as well as up', `
rodata hit: i16[1] = {8192}
patch(0x83000000 | hit, 1)
put(11, 0x4000)
put(0x4001, 0x40004000)
put(0x4005, 1536)
put(0x4006, 1536)
put(0x4010, 1)
put(0x8000, 1)`, [8192,8192,4096,4096,4096,4096,0,0]);

vector('all 32 BADP voices use both anchors and cap the resolved step at eight source frames', `
apu[27] = 5
apu[52] = 1
for i = 1, 5 do apu[51] = 0x11111111 end
wait(5)
for slot = 0, 31 do
	local d<const> = slot * 32
	while (apu[6] >> 16) < 13 do end
	put(d, 0xc800000f)
	put(d + 1, 33)
	put(d + 4, 33)
	put(d + 6, slot < 16 and 16 * 65536 or 0x7fffffff)
	put(d + 9, 4096)
	put(d + 10, 0x40004000)
	put(d + 13, 32768)
	put(d + 14, 0x4000)
	put(d + 19, 22050)
	put(d + 21, 2048)
	put(d + 23, 128)
	put(d + 24, 10)
	put(d + 25, 4)
end
wait(10)
put(0x8000, 0xffffffff)`, [11,19,27,35,24,12].flatMap(x => [32 * x, 32 * x]));

vector('unity Q12 pulse duty holds high through the last fractional phase', `
patch(0x84000000, 1)
put(6, 32768)
put(16, 0x10000000)
put(0x8000, 1)`, [32767,32767,32767,32767,0,0]);

test('block and individual edges agree on fractional BADP, PCM, feedback, fading and wide sends', () => {
	const systemRom = Uint8Array.from({ length: 1024 }, (_, i) => i * 83 + (i >>> 2));
	const memory = new Memory({ systemRom, cartridge: null }, PSX_MACHINE_SPEC.ramBytes);
	function render(grant: number, step: number, hz: number) {
		const mixer = new ApuOutputMixer();
		const s = new AudioControllerState();
		s.sampleRam = new Uint8Array(APU_SAMPLE_RAM_BYTES);
		s.effects.registers.set([0x20002000, 0x30003000, 0x20002000, 0, 0, 1536, 3072]);
		s.effects.registers[16] = 3;
		s.active = 3;
		for (let i = 0; i < 2; ++i) {
			const v = s.voices[i];
			const w = v.words;
			w[0] = i ? 0xc3000000 : 0xc1000000;
			w[1] = i ? 512 : 2048;
			w[23] = i ? 0 : 128;
			w[19] = i ? 44100 : hz;
			w[10] = 0xc0004000;
			w[11] = 0x80007fff;
			w[14] = 0x40008000;
			w[15] = 0xa0006000;
			v.z1 = 0x7fffffff;
			v.stage = 3;
			v.level = 8388608;
			v.gain = i ? 512 : -0x80000000;
			w[18] = 0x7fffffff;
			configureFade(v, i ? 77 : 61, !i);
			v.position = 2048;
			v.step = i ? 0x13013 : step;
		}
		mixer.rebind(s, memory);
		while (s.sampleSequence < 96) {
			mixer.publish(s);
			s.sampleSequence += mixer.render(s, memory, Math.min(96 - s.sampleSequence, grant));
		}
		const pcm = Array.from({ length: mixer.outputRing.queuedFrames() }, () => mixer.outputRing.readFramePacked());
		return { pcm, dac: s.dac, voices: s.voices, effects: s.effects };
	}
	for (const [step, hz] of [[8 * 65536, 44100], [65536, 44100], [65536, 8000]]) {
		const single = render(1, step, hz);
		assert.ok(single.pcm.some(x => x !== 0));
		assert.equal(single.voices[0].gain, 0x7fffffff);
		assert.equal(single.voices[1].endTime, 76);
		assert.deepEqual(render(96, step, hz), single);
	}
});

test('a reflected voice and a short wrap share a block up to the alarm without losing fractional phase', () => {
	const systemRom = Uint8Array.from({ length: 64 }, (_, i) => i * 61);
	const memory = new Memory({ systemRom, cartridge: null }, PSX_MACHINE_SPEC.ramBytes);
	function render(grant: number) {
		const mixer = new ApuOutputMixer();
		const s = new AudioControllerState();
		s.active = 3;
		s.alarmArmed = 1;
		// The last step reverses the left voice. The visible cursor is one edge behind.
		s.registers[12] = 82;
		for (let i = 0; i < 2; ++i) {
			const v = s.voices[i];
			const w = v.words;
			w[0] = i ? 0x8b000000 : 0x93000000;
			w[1] = 32;
			w[3] = i ? 28 : 2;
			w[4] = i ? 32 : 9;
			w[10] = i ? 0x40000000 : 0x4000;
			w[19] = 32000;
			w[21] = 1024 << 16;
			w[22] = i ? 0 : 3072;
			w[23] = 32;
			v.stage = 3;
			v.level = 8388608;
			v.gain = 4096;
			v.position = (i ? 31 : 5) * 65536 + 16384;
			v.reflected = i ? 0 : 1;
			v.step = 0x13013;
		}
		mixer.rebind(s, memory);
		while (s.sampleSequence < 82) {
			mixer.publish(s);
			const count = mixer.render(s, memory, grant);
			assert.equal(count, grant === 1 ? 1 : 82);
			s.sampleSequence += count;
		}
		const pcm = Array.from({ length: mixer.outputRing.queuedFrames() }, () => mixer.outputRing.readFramePacked());
		return { pcm, dac: s.dac, voices: s.voices.slice(0, 2), ended: s.ended, marked: s.marked };
	}
	const block = render(128);
	assert.equal(block.voices[0].publishedEnv >>> 27, 0);
	assert.equal(block.voices[0].reflected, 1);
	assert.deepEqual(block, render(1));
});

test('a reversed one-shot shares blocks with a forward voice down to its END', () => {
	const systemRom = Uint8Array.from({ length: 256 }, (_, i) => i * 61 + (i >>> 3));
	const memory = new Memory({ systemRom, cartridge: null }, PSX_MACHINE_SPEC.ramBytes);
	function render(grant: number) {
		const mixer = new ApuOutputMixer();
		const s = new AudioControllerState();
		s.active = 3;
		for (let i = 0; i < 2; ++i) {
			const v = s.voices[i];
			const w = v.words;
			w[0] = i ? 0x83000000 : 0x87000000;
			w[1] = i ? 120 : 96;
			w[10] = i ? 0x40000000 : 0x4000;
			w[19] = i ? 32000 : 29761;
			v.stage = 3;
			v.level = 8388608;
			v.gain = 4096;
			v.position = i ? 16384 : 95 * 65536 + 16384;
			v.step = i ? 0x13013 : -86144;
		}
		mixer.rebind(s, memory);
		const counts: number[] = [];
		const ends: number[] = [];
		while (s.sampleSequence < 160) {
			mixer.publish(s);
			const count = mixer.render(s, memory, Math.min(160 - s.sampleSequence, grant));
			counts.push(count);
			if (s.ended) ends.push(s.ended, s.sampleSequence);
			s.sampleSequence += count;
		}
		const pcm = Array.from({ length: mixer.outputRing.queuedFrames() }, () => mixer.outputRing.readFramePacked());
		return { counts, result: { pcm, dac: s.dac, voices: s.voices.slice(0, 2), ends } };
	}
	const block = render(128);
	const single = render(1);
	// 95.25 frames at 86144 * 29761 / 44100 of a frame per sample.
	assert.deepEqual(single.result.ends.slice(0, 2), [1, 107]);
	assert.equal(block.counts[0], 107);
	assert.deepEqual(block.result, single.result);
});

test('a reversed one-shot keeps its fractional phase while the CPU sleeps', () => {
	const wave = Array.from({ length: 48 }, (_, i) => (i * 7919) % 2001 - 1000 || 1);
	const pcm: number[] = [];
	for (let n = 0; ; ++n) {
		const position = 46 * 65536 + Number(BigInt(n) * -30000n * 32000n / 44100n);
		if (position < 0) break;
		const i = position >>> 16, f = position & 65535;
		pcm.push((wave[i] * (65536 - f) + wave[i + 1] * f) >> 16);
	}
	const { outcome: ended, sounds } = soundOutcome('reverse', setup + `
rodata wave: i16[48] = {${wave}}
local ack<const>: *word = 0x08000004
local mask<const>: *word = 0x08000008
function irq(flags)
	apu[9] = 16
	*ack = flags
end
patch(0x83000000 | wave, 48)
put(2, 46)
put(6, -30000)
put(19, 32000)
put(0x8000, 1)
apu[12] = apu[56] + ${pcm.length + 40}
apu[10] = 16
*mask = 0x20
await interrupt
return apu[13], apu[15]`);
	assert.deepEqual(ended, { values: [0, 1] });
	for (const sound of sounds) {
		const first = sound.findIndex(sample => sample !== 0) & ~1;
		assert.ok(first >= 0);
		assert.deepEqual(Array.from(sound.subarray(first, first + 2 * pcm.length + 2)), [...pcm.flatMap(x => [x, x]), 0, 0]);
	}
});

test('RESET stops every voice, drops the waiting commands, and puts the counters and every slot word at 0', () => {
	assert.deepEqual(outcome('reset', setup + `
-- A slot that ends at once, a voice that slides down behind a slow attack, and a command that waits.
apu[0] = apu[56] + 32
patch(0x8c000000, 1)
put(4, 1)
put(7, 0x4000)
put(8, 5)
put(12, 932)
put(0x8000, 3)
apu[0] = apu[56] + 100000
put(0x8003, 1)
wait(64)
local active<const>, ended<const>, waiting<const> = apu[13], apu[53], apu[6] & 0xffff
apu[33] = 1
local sequence<const> = apu[56]
local idle<const>, flags<const>, ends<const>, queue<const> = apu[13], apu[15], apu[53], apu[6]
-- The same slot with only the words a plain sound needs: it is at full level and at its own pitch.
apu[0] = apu[56] + 32
patch(0x8c000000, 1)
put(4, 1)
put(0x8000, 1)
wait(64)
apu[17] = 0
return active, ended, waiting, sequence, idle, flags, ends, queue, apu[19], apu[20]`), {
		values: [1, 1, 1, 0, 0, 0, 0, 0x01000000, 0x03800000, 65536],
	});
});

vector('RESET keeps what is in sample RAM', `
apu[27] = 1
apu[52] = 1
apu[51] = 0x11111111
wait(4)
apu[33] = 1
patch(0x80000000, 4)
put(23, 128)
put(0x8000, 1)`, [1,1,2,2,3,3,4,4,0,0]);

sameOnNativeMachine();
