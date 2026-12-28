import { fmix32 } from 'bmsx-common/hash';

export const CRT_NOISE_WIDTH = 512;
export const CRT_NOISE_HEIGHT = 256;
export const CRT_NOISE_PHASE_MASK = CRT_NOISE_WIDTH * CRT_NOISE_HEIGHT - 1;

let bytes: Uint8Array;

/** A signal-linear byte per texel: 65% pixel grain, 35% shared scanline. */
export function crtNoiseTextureBytes(): Uint8Array {
	if (bytes === undefined) {
		bytes = new Uint8Array(CRT_NOISE_WIDTH * CRT_NOISE_HEIGHT);
		for (let y = 0; y < CRT_NOISE_HEIGHT; ++y) {
			const line = fmix32(y ^ 0x63d83595) >>> 24;
			for (let x = 0; x < CRT_NOISE_WIDTH; ++x) {
				const pixel = y * CRT_NOISE_WIDTH + x;
				const grain = fmix32(pixel ^ 0xa511e9b3) >>> 24;
				bytes[pixel] = (grain * 13 + line * 7 + 10) / 20;
			}
		}
	}
	return bytes;
}
