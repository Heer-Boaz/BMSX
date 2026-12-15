import assert from 'node:assert/strict';
import test from 'node:test';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import type { RomAsset } from '../../toolchain/ts/rompack/assets';
import { buildRomAssetSymbolModuleSource } from '../../toolchain/ts/rompack/asset_symbols';
import { parseRomDocument } from '../../toolchain/ts/rompack/rom_data';
import { cartOutcome, sameOnNativeMachine } from '../helpers/machine_program';

const wave = { sampleRate: 44100, frames: 1024, channels: 1, planeBytes: 512, format: 'badp',
	loopStartFrame: 0, loopEndFrame: 0, loopLeft: 0, loopRight: 0 } as const;

test('immutable resource operands, shared data and group precedence survive source reordering on both machines', () => {
	const entries: RomAsset[] = [
		{ type: 'data', resid: 'first', document: parseRomDocument('first.cards.yaml',
			'code: 11\nspan: { $asset: bin:letters }\ntext: "audio:bell"\nitem: { $asset: "data:other#item" }\nvalues: [0, false, "café"]') },
		{ type: 'data', resid: 'other', document: parseRomDocument('other.cards.json',
			'{"code":22,"item":{"sounds":[{"$asset":"audio:bell"},{"$asset":"audio:bell"}]}}') },
		{ type: 'bin', resid: 'letters', start: 768, end: 821 },
		{ type: 'audio', resid: 'bell', start: 256, end: 768, audiometa: { ...wave, priority: 19, audiotype: 'ui' } },
	];
	const source = `
local assets<const> = require('bmsx/assets')
local first = assets.data_first
local cards = assets.groups.cards
local span<const>: *rom_span = first.span
local audio<const>: *rom_audio = first.item.sounds[1]
local s<const>: *rom_sample = audio.sample
return first.text, first.item == assets.data_other.item, s.addr, s.bytes, audio.priority, audio.score,
	first.item.sounds[1] == first.item.sounds[2], #first.values, first.values[2], first.values[3],
	(pcall(function() first.item.sounds[1] = nil end)), #cards, span.addr, span.bytes, cards[1].code, cards[2].code`;
	const run = () => cartOutcome('ROM resources', source, { 'bmsx/assets': buildRomAssetSymbolModuleSource(entries) });
	const result = run();
	assert.ok('values' in result);
	assert.deepEqual(result.values.slice(0, 14), ['audio:bell', true, CART_ROM_BASE + 256, 512, 19, 0, true, 3, false, 'café', false, 2, CART_ROM_BASE + 768, 53]);
	assert.deepEqual(result.values.slice(14).sort(), [11, 22]);
	entries.reverse();
	assert.deepEqual(run(), result);
});

test('references bind by declared asset kind and original id, not a sanitized export name', () => {
	for (const reference of ['image:snd-1', 'audio:snd_1', 'data:rules']) {
		assert.throws(() => buildRomAssetSymbolModuleSource([
			{ type: 'audio', resid: 'snd-1', start: 64, end: 72, audiometa: { ...wave, priority: 2, audiotype: 'music' } },
			{ type: 'data', resid: 'rules', document: parseRomDocument('rules.yaml', 'item: { $asset: ' + reference + ' }') },
		]), /rules.yaml/);
	}
});

sameOnNativeMachine();
