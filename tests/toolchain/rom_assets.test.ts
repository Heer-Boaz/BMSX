import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRomAssetSymbolModuleSource } from '../../toolchain/ts/rompack/asset_symbols';
import { parseRomDocument } from '../../toolchain/ts/rompack/rom_data';

// Contract 10: a data document refers to an asset by its declared kind and original id; a
// reference that names no such asset fails the build, naming the document.

const wave = { sampleRate: 44100, frames: 1024, channels: 1, planeBytes: 512, format: 'badp',
	loopStartFrame: 0, loopEndFrame: 0, loopLeft: 0, loopRight: 0 } as const;

for (const reference of ['image:snd-1', 'audio:snd_1', 'data:rules']) test(`a reference to ${reference} fails the build`, () => {
	assert.throws(() => buildRomAssetSymbolModuleSource([
		{ type: 'audio', resid: 'snd-1', start: 64, end: 72, audiometa: { ...wave, priority: 2, audiotype: 'music' } },
		{ type: 'data', resid: 'rules', document: parseRomDocument('rules.yaml', `item: { $asset: ${reference} }`) },
	]), /rules.yaml/);
});
