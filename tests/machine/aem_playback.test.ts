import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildRomAssetSymbolModule } from '../../toolchain/ts/rompack/asset_symbols';
import { buildAudioDataObjects } from '../../toolchain/ts/rompack/audio_object';
import type { RomAsset } from '../../toolchain/ts/rompack/assets';
import type { ProgramDataObject } from '../../toolchain/ts/lua/compiler/program_object';
import { parseRomDocument } from '../../toolchain/ts/rompack/rom_data';
import { packAudioScore, type AudioScore } from '../../toolchain/ts/rompack/audio_score';
import { sameOnNativeMachine, soundOutcome, type CartData } from '../helpers/machine_program';

const modules: Record<string, string> = {};
for (const name of ['aem', 'aem/program', 'aem/compiler', 'audio/player', 'audio/voices', 'apu', 'apu/filter',
	'dma', 'irq', 'irq/source', 'clock', 'event_matcher', 'event_emitter', 'registry', 'world/tick_group']) {
	modules['cartlib/' + name] = readFileSync('cartlib/' + name + '.lua', 'utf8');
}

const events = parseRomDocument('transport.aem.yaml', `
channels:
  band: { max_playbacks: 1 }
  hits: { max_playbacks: 2 }
events:
  tone:
    channel: hits
    rules:
      - go: { audio: { $asset: audio:left } }
  cue:
    channel: band
    on_finished: done
    rules:
      - go: { audio: { $asset: audio:echo } }
  replace:
    channel: band
    rules:
      - go: { music_transition: { audio: { $asset: audio:right }, crossfade_ms: 10 } }
  fade_out:
    channel: band
    rules:
      - go: { fade: { channel: band } }
  next_bar:
    channel: band
    rules:
      - go: { music_transition: { audio: { $asset: audio:right }, sync: loop } }
  hold:
    channel: band
    rules:
      - go: { pause: { channel: band } }
  continue:
    channel: band
    rules:
      - go: { resume: { channel: band } }
`);

// A constant PCM16 tap makes note timing and each side of the ramp directly audible.
const wave = new Uint8Array(new Int16Array([4096, 4096, 4096, 4096]).buffer);
const bank = new Uint8Array(new Uint32Array([0, 0x8a000000, 2, 0, 0, 2, 65536, 0, 0]).buffer);
const scores: Record<string, AudioScore['notes']> = {
	echo: [[1024, 0, 128, 2048, 0x40004000], [0, 0, 128, 4096, 0x40004000]],
	cycle: [[0, 0, 128, 4096, 0x4000]],
	full: Array.from({ length: 32 }, () => [0, 0, 0, 256, 0x4000]),
	left: [[0, 0, 0, 4096, 0x4000]],
	right: [[0, 0, 0, 4096, 0x40000000]],
	chord: Array.from({ length: 19 }, () => [1024, 0, 256, 128, 0x40004000]),
};
const sounds: RomAsset[] = Object.entries(scores).map(([resid, notes]) => {
	const { buffer, scoremeta } = packAudioScore({ waves: 'wave', instruments: 'bank', hz: 44100, priority: 1, release: 4, loop: resid === 'cycle' ? [1024, 1, 2] : undefined,
		fade: resid === 'left' ? [[128, 3072], [384, 1024]] : undefined, notes });
	return { type: 'audio', resid, buffer, scoremeta, source_path: `${resid}.score` };
});
sounds.push({ type: 'audio', resid: 'pair', buffer: wave, source_path: 'pair.wav', audiometa: {
	priority: 2, audiotype: 'sfx', channels: 2, format: 's16', frames: 2, planeBytes: 4, sampleRate: 44100,
	loopStartFrame: 0, loopEndFrame: 2, loopLeft: 0, loopRight: 0,
} });
// The score banks the scores link against, as a cart's prefix payloads would be.
const banks: ProgramDataObject = { storageRelocs: [], rodata: { bytes: new Uint8Array([...wave, ...bank]), symbols: [
	{ name: 'bin_wave_addr', offset: 0, byteCount: wave.byteLength, alignment: 4 },
	{ name: 'bin_bank_addr', offset: wave.byteLength, byteCount: bank.byteLength, alignment: 4 },
] } };
const assets = buildRomAssetSymbolModule([{ type: 'data', resid: 'transport', document: events }, ...sounds], 'cart');
modules['bmsx/assets'] = assets.source;
const data: CartData = { dataObjects: [banks, ...buildAudioDataObjects(sounds)], modulePath: 'bmsx/assets', linkValues: assets.linkValues };

const setup = `
local assets<const> = require('bmsx/assets')
local aem<const> = require('cartlib/aem')
local events<const> = require('cartlib/event_emitter')
local owner<const> = {id = 'owner'}
local apu<const>: *word = 0x08000120
local function wait(n)
	local until_sample<const> = apu[56] + n
	while apu[56] - until_sample < 0 do end
end
`;

test('a rest retains the playback; completion follows the last gate and release', () => {
	const { outcome, sounds } = soundOutcome('echo', setup + `
local count = 0
events:on({event = 'done', subscriber = owner, handler = function() count = count + 1 end})
events:emit('cue', owner)
wait(400)
aem.update()
local rest<const> = aem.current('band')
local quiet<const> = rest and rest.mask == 0 and count == 0
wait(1000)
aem.update()
aem.update()
return quiet, count, apu[13], apu[25], apu[26]`, 'cart', modules, data);
	assert.deepEqual(outcome, { values: [true, 1, 0, 0, 0] });
	for (const pcm of sounds) {
		const first = pcm.findIndex(x => x !== 0);
		assert.ok(first >= 0);
		for (let i = 0; i < 1200; ++i) {
			const n = i % 1024;
			const gain = i < 1024 ? 4096 : 2048;
			assert.equal(pcm[first + i * 2], gain * Math.min(1, Math.max(0, (132 - n) / 4)), 'frame ' + i);
		}
	}
});

test('a sound outlives its emitter while a completion still reaches its original sender', () => {
	const result = soundOutcome('sender lifetime', setup + `
local scene = setmetatable({}, {__mode='v'})
local received = false
events:on({event='done', subscriber=owner, handler=function(_, _, sender)
	received = sender == scene.caller and sender.id == 'caller'
end})
local function depart()
	local prop, caller = {id='prop'}, {id='caller'}
	scene.prop, scene.caller = prop, caller
	events:emit('tone', prop)
	events:emit('cue', caller)
end
depart()
-- Force repeated guest collections without pumping the sequencer.
local last
for i = 1, 60000 do last = {i, {i}} end
local released = scene.prop == nil and apu[13] ~= 0
aem.update()
wait(1400)
aem.update()
return released, received, last[1]`, 'cart', modules, data).outcome;
	assert.deepEqual(result, { values: [true, true, 60000] });
});

test('a chord and two identical stereo samples have independent owners', () => {
	const { outcome, sounds } = soundOutcome('chord', setup + `
aem.play('band', assets.audio_chord)
local a<const> = aem.play('hits', assets.audio_pair)
local b<const> = aem.play('hits', assets.audio_pair)
wait(1150)
local mask<const> = apu[13]
local distinct<const> = a.mask ~= 0 and b.mask ~= 0 and (a.mask & b.mask) == 0
local count = 0
local bits = mask
while bits ~= 0 do count = count + 1; bits = bits & (bits - 1) end
aem.stop('hits')
wait(300)
aem.update()
return distinct, count, apu[13], apu[25], apu[26]`, 'cart', modules, data);
	assert.deepEqual(outcome, { values: [true, 23, 0, 0, 0] });
	for (const pcm of sounds) assert.ok(pcm.includes(8192 + 19 * 128));
});

test('an authored crossfade moves two scores on one edge and only stops the outgoing score', () => {
	const { outcome, sounds } = soundOutcome('crossfade', setup + `
aem.play('band', assets.audio_left)
wait(160)
events:emit('replace', owner)
wait(640)
aem.update()
return aem.current('band', assets.audio_right) ~= nil, apu[13], apu[25], apu[26]`, 'cart', modules, data);
	assert.ok('values' in outcome);
	assert.equal(outcome.values[0], true);
	assert.notEqual(outcome.values[1], 0);
	assert.deepEqual(outcome.values.slice(2), [0, 0]);
	for (const pcm of sounds) {
		const start = pcm.findIndex((x, i) => (i & 1) !== 0 && x > 0) - 3;
		assert.ok(start > 0);
		for (let i = 0; i <= 441; ++i) {
			const gain = Math.trunc((i * 4096 + 440) / 441);
			assert.equal(pcm[start + 2 * i], 4096 - gain);
			assert.equal(pcm[start + 2 * i + 1], gain);
		}
	}
});

test('a stopped echo cannot wake or finish a later playback, including a stop during pause', () => {
	const { outcome, sounds } = soundOutcome('interruption', setup + `
local count = 0
events:on({event = 'done', subscriber = owner, handler = function() count = count + 1 end})
events:emit('cue', owner)
events:emit('hold', owner)
wait(240)
local paused<const> = apu[14] ~= 0
aem.stop('band')
wait(1200)
events:emit('cue', owner)
wait(370)
aem.update()
local quiet<const> = apu[13] == 0 and count == 0
wait(1010)
aem.update()
return paused, quiet, count, apu[13], apu[25], apu[26]`, 'cart', modules, data);
	assert.deepEqual(outcome, { values: [true, true, 1, 0, 0, 0] });
	for (const pcm of sounds) {
		const last = pcm.lastIndexOf(4096);
		assert.ok(last > 0);
		assert.equal(pcm.indexOf(2048, last + 10) - last, 2 * (1024 - 128) - 1);
	}
});

test('loop sync follows audible time through rests, fractional bars and pause, not the last submitted note', () => {
	const { outcome, sounds } = soundOutcome('cycle', setup + `
aem.play('band', assets.audio_cycle)
wait(2480)
events:emit('next_bar', owner)
events:emit('hold', owner)
wait(900)
aem.update()
local paused<const> = aem.current('band', assets.audio_cycle) ~= nil
events:emit('continue', owner)
wait(100)
aem.update()
local rest<const> = aem.current('band', assets.audio_cycle) ~= nil
wait(710)
aem.update()
wait(140)
return paused, rest, aem.current('band', assets.audio_right) ~= nil, apu[25], apu[26]`, 'cart', modules, data);
	assert.deepEqual(outcome, { values: [true, true, true, 0, 0] });
	for (const pcm of sounds) {
		const start = pcm.indexOf(4096);
		assert.ok(start >= 0);
		assert.equal(pcm.indexOf(4096, start + 258) - start, 1024 * 2);
		assert.equal(pcm.indexOf(4096, start + 2306) - start, 2049 * 2);
		assert.equal(pcm.filter((x, i) => x === 4096 && !(i & 1)).length, 3 * 129);
	}
});

test('a stereo onset steals two published notes, not an entire score or a future command', () => {
	const { outcome, sounds } = soundOutcome('saturation', setup + `
local band<const> = aem.play('band', assets.audio_full)
wait(500)
local pair<const> = aem.play('hits', assets.audio_pair)
wait(190)
local independent<const> = apu[13] == -1 and (band.mask & pair.mask) == 0
aem.stop('band')
wait(150)
return independent, apu[13] == pair.mask, apu[25], apu[26]`, 'cart', modules, data);
	assert.deepEqual(outcome, { values: [true, true, 0, 0] });
	for (const pcm of sounds) {
		assert.ok(pcm.includes(8192));
		assert.ok(pcm.includes(4096 + 30 * 256));
		assert.deepEqual([...pcm.slice(-2)], [4096, 4096]);
	}
});

test('an authored gain curve runs on the sample clock without stopping the playback', () => {
	const { outcome, sounds } = soundOutcome('curve', setup + `
aem.play('band', assets.audio_left, 2048)
wait(180)
events:emit('fade_out', owner)
wait(700)
aem.update()
return aem.current('band', assets.audio_left) ~= nil, apu[25], apu[26]`, 'cart', modules, data);
	assert.deepEqual(outcome, { values: [true, 0, 0] });
	for (const pcm of sounds) {
		assert.ok(pcm.includes(2048));
		assert.equal(pcm.indexOf(512) - pcm.indexOf(1536), 256 * 2);
		assert.deepEqual([...pcm.slice(-2)], [512, 0]);
	}
});

sameOnNativeMachine();
