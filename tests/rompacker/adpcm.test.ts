import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeAudioAsset } from '../../scripts/rompacker/adpcm';

import { decodeAudioPreviewToPcm } from '../../scripts/rominspector/audio_preview';

test('continuous BADP has a pre-loop anchor and no block or seek headers', async () => {
	const frames = 4097;
	const sampleRate = 44100;
	const wav = Buffer.alloc(44 + frames * 2);
	wav.write('RIFF', 0);
	wav.writeUInt32LE(wav.length - 8, 4);
	wav.write('WAVEfmt ', 8);
	wav.writeUInt32LE(16, 16);
	wav.writeUInt16LE(1, 20);
	wav.writeUInt16LE(1, 22);
	wav.writeUInt32LE(sampleRate, 24);
	wav.writeUInt32LE(sampleRate * 2, 28);
	wav.writeUInt16LE(2, 32);
	wav.writeUInt16LE(16, 34);
	wav.write('data', 36);
	wav.writeUInt32LE(frames * 2, 40);
	for (let frame = 0; frame < frames; ++frame) {
		wav.writeInt16LE(frame < 2048 ? 1024 : ((frame & 1) === 0 ? 16384 : -16384), 44 + frame * 2);
	}
	const { buffer, audiometa } = await encodeAudioAsset(wav, { audiotype: 'sfx', priority: 0, loop: 2048 / sampleRate });
	assert.equal(buffer.length, 129 * 16);
	assert.equal(buffer[0], 0x77);
	const preview = decodeAudioPreviewToPcm(buffer, audiometa);
	assert.deepEqual(Array.from(preview.samples.subarray(0, 3)), [11, 41, 104]);
	assert.equal(preview.frames, frames);
	assert.equal(audiometa.loopLeft << 16 >> 16, preview.samples[2047]);
	const offGrid = await encodeAudioAsset(wav, { audiotype: 'music', priority: 1, loop: 17 / sampleRate });
	assert.equal(offGrid.audiometa.format, 'badp');
	assert.deepEqual(offGrid.buffer, buffer);
	assert.equal(offGrid.audiometa.loopLeft << 16 >> 16, preview.samples[16]);
	assert.equal(offGrid.audiometa.loopStartFrame, 17);
	const pcm = await encodeAudioAsset(wav, { audiotype: 'sfx', priority: 1 }, 's16');
	assert.equal(pcm.buffer.readInt16LE(4096), 16384);
});
