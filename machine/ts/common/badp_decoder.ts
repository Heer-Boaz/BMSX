import { clamp } from './clamp';

export const BADP_STEP_TABLE = new Int32Array([
	7, 8, 9, 10, 11, 12, 13, 14, 16, 17,
	19, 21, 23, 25, 28, 31, 34, 37, 41, 45,
	50, 55, 60, 66, 73, 80, 88, 97, 107, 118,
	130, 143, 157, 173, 190, 209, 230, 253, 279, 307,
	337, 371, 408, 449, 494, 544, 598, 658, 724, 796,
	876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066,
	2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358,
	5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899,
	15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
]);

export const BADP_INDEX_TABLE = new Int32Array([
	-1, -1, -1, -1, 2, 4, 6, 8,
	-1, -1, -1, -1, 2, 4, 6, 8,
]);

// Low 12 bits address the next 16-code row. The high bits hold the signed delta.
const BADP_TRANSITIONS = new Int32Array(89 * 16);
for (let index = 0; index < 89; ++index) {
	const step = BADP_STEP_TABLE[index]!;
	for (let code = 0; code < 16; ++code) {
		let delta = (step >> 3) + ((code & 4) ? step : 0)
			+ ((code & 2) ? step >> 1 : 0) + ((code & 1) ? step >> 2 : 0);
		if (code & 8) delta = -delta;
		BADP_TRANSITIONS[index * 16 + code] = delta * 4096 + 16 * clamp(index + BADP_INDEX_TABLE[code]!, 0, 88);
	}
}

export function badpPredictor(state: number): number {
	return state << 16 >> 16;
}

export class BadpDecoder {
	public predictor = 0;
	public row = 0;

	public load(state: number): void {
		this.predictor = badpPredictor(state);
		this.row = 16 * Math.min(88, (state >>> 16) & 255);
	}

	public advance(code: number): void {
		const transition = BADP_TRANSITIONS[this.row + code]!;
		this.predictor = Math.min(32767, Math.max(-32768, this.predictor + (transition >> 12)));
		this.row = transition & 0x7f0;
	}

	public decodeBytes(data: Uint8Array, start: number, end: number): void {
		let row = this.row | 0;
		let predictor = this.predictor | 0;
		for (let p = start; p < end; ++p) {
			const byte = data[p];
			const first = BADP_TRANSITIONS[row + (byte >>> 4)]!;
			const second = BADP_TRANSITIONS[(first & 0x7f0) + (byte & 15)]!;
			predictor = Math.min(32767, Math.max(-32768, predictor + (first >> 12)));
			predictor = Math.min(32767, Math.max(-32768, predictor + (second >> 12)));
			row = second & 0x7f0;
		}
		this.row = row;
		this.predictor = predictor;
	}

	public neighbour(code: number): number {
		const transition = BADP_TRANSITIONS[this.row + code]!;
		return Math.min(32767, Math.max(-32768, this.predictor + (transition >> 12)));
	}

	public state(): number {
		return (this.row << 12) | (this.predictor & 65535);
	}
}

export function stepBadp(state: number, code: number): number {
	const transition = BADP_TRANSITIONS[Math.min(88, (state >>> 16) & 255) * 16 + code]!;
	const predictor = clamp(badpPredictor(state) + (transition >> 12), -32768, 32767);
	return ((transition & 0x7f0) << 12) | (predictor & 65535);
}
