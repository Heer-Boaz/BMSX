import { type Value } from '../../../spec/blua32/value';
import { valueFloat, valueInteger } from '../values/value';

// PUC Lua 5.5 xoshiro256**, little-endian pairs over the BIOS's 32 bytes.
// No BigInt, temporary array or floating conversion of a 64-bit lane.
export const LUA_RANDOM_STATE_BYTES = 32;

function advance(s: Uint32Array, i: number): void {
	const a = s[i], ah = s[i + 1], b = s[i + 2], bh = s[i + 3];
	const c = s[i + 4] ^ a, ch = s[i + 5] ^ ah, d = s[i + 6] ^ b, dh = s[i + 7] ^ bh;
	s[i] = a ^ d; s[i + 1] = ah ^ dh;
	s[i + 2] = b ^ c; s[i + 3] = bh ^ ch;
	s[i + 4] = c ^ (b << 17); s[i + 5] = ch ^ ((bh << 17) | (b >>> 15));
	s[i + 6] = (dh << 13) | (d >>> 19); s[i + 7] = (d << 13) | (dh >>> 19);
}

export function drawRandom(s: Uint32Array, i: number, unit: boolean): Value {
	const b = s[i + 2], bh = s[i + 3];
	advance(s, i);
	// A 32-bit unsigned word times 5 or 9 fits exactly in binary64.
	const lo5 = b * 5, hi5 = (bh * 5 + ((lo5 / 0x100000000) >>> 0)) >>> 0;
	const lo7 = ((lo5 << 7) | (hi5 >>> 25)) >>> 0;
	if (!unit) return valueInteger(Math.imul(lo7, 9));
	const hi7 = (hi5 << 7) | (lo5 >>> 25);
	const hi9 = (Math.imul(hi7, 9) + ((lo7 * 9 / 0x100000000) >>> 0)) >>> 0;
	return valueFloat((hi9 >>> 8) * (1 / 16777216));
}

export function seedRandom(s: Uint32Array, i: number, x: number, y: number): void {
	s[i] = x; s[i + 1] = 0; s[i + 2] = 0xff; s[i + 3] = 0;
	s[i + 4] = y; s[i + 5] = 0; s[i + 6] = 0; s[i + 7] = 0;
	for (let n = 0; n < 16; ++n) advance(s, i);
}
