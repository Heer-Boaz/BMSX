import { stepBadp } from '../../machine/ts/common/badp_decoder';
import { readI16LE } from '../../machine/ts/common/endian';
import type { PackedAudioMeta } from '../../toolchain/ts/rompack/assets';

export function decodeAudioPreviewToPcm(bytes: Uint8Array, meta: PackedAudioMeta) {
	const { channels, frames, sampleRate, planeBytes, format } = meta;
	const samples = new Int16Array(frames * channels);
	for (let c = 0; c < channels; ++c) {
		const base = c * planeBytes;
		let state = 0;
		for (let i = 0; i < frames; ++i) {
			if (format === 's16') samples[i * channels + c] = readI16LE(bytes, base + i * 2);
			else {
				const byte = bytes[base + (i >>> 1)];
				state = stepBadp(state, i & 1 ? byte & 15 : byte >>> 4);
				samples[i * channels + c] = state;
			}
		}
	}
	return { channels, frames, sampleRate, format, samples };
}

