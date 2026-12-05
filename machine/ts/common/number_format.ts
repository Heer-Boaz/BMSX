import { numberToF32Bits } from './float32';
import { multiplyHighU32 } from './uint32';

// Binary32 Schubfach conversion adapted from Drachennest, src/schubfach_32.cc.
// Copyright 2020 Alexander Bolz. See third_party/Drachennest.LICENSE (Boost 1.0).
// ceil(10^k * 2^(63 - floor(log2(10^k)))), k=-31..45, high word then low.
const powers = new Uint32Array([
	0x81ceb32c, 0x4b43fcf5, 0xa2425ff7, 0x5e14fc32, 0xcad2f7f5, 0x359a3b3f, 0xfd87b5f2, 0x8300ca0e,
	0x9e74d1b7, 0x91e07e49, 0xc6120625, 0x76589ddb, 0xf79687ae, 0xd3eec552, 0x9abe14cd, 0x44753b53,
	0xc16d9a00, 0x95928a28, 0xf1c90080, 0xbaf72cb2, 0x971da050, 0x74da7bef, 0xbce50864, 0x92111aeb,
	0xec1e4a7d, 0xb69561a6, 0x9392ee8e, 0x921d5d08, 0xb877aa32, 0x36a4b44a, 0xe69594be, 0xc44de15c,
	0x901d7cf7, 0x3ab0acda, 0xb424dc35, 0x095cd810, 0xe12e1342, 0x4bb40e14, 0x8cbccc09, 0x6f5088cc,
	0xafebff0b, 0xcb24aaff, 0xdbe6fece, 0xbdedd5bf, 0x89705f41, 0x36b4a598, 0xabcc7711, 0x8461cefd,
	0xd6bf94d5, 0xe57a42bd, 0x8637bd05, 0xaf6c69b6, 0xa7c5ac47, 0x1b478424, 0xd1b71758, 0xe219652c,
	0x83126e97, 0x8d4fdf3c, 0xa3d70a3d, 0x70a3d70b, 0xcccccccc, 0xcccccccd, 0x80000000, 0x00000000,
	0xa0000000, 0x00000000, 0xc8000000, 0x00000000, 0xfa000000, 0x00000000, 0x9c400000, 0x00000000,
	0xc3500000, 0x00000000, 0xf4240000, 0x00000000, 0x98968000, 0x00000000, 0xbebc2000, 0x00000000,
	0xee6b2800, 0x00000000, 0x9502f900, 0x00000000, 0xba43b740, 0x00000000, 0xe8d4a510, 0x00000000,
	0x9184e72a, 0x00000000, 0xb5e620f4, 0x80000000, 0xe35fa931, 0xa0000000, 0x8e1bc9bf, 0x04000000,
	0xb1a2bc2e, 0xc5000000, 0xde0b6b3a, 0x76400000, 0x8ac72304, 0x89e80000, 0xad78ebc5, 0xac620000,
	0xd8d726b7, 0x177a8000, 0x87867832, 0x6eac9000, 0xa968163f, 0x0a57b400, 0xd3c21bce, 0xcceda100,
	0x84595161, 0x401484a0, 0xa56fa5b9, 0x9019a5c8, 0xcecb8f27, 0xf4200f3a, 0x813f3978, 0xf8940985,
	0xa18f07d7, 0x36b90be6, 0xc9f2c9cd, 0x04674edf, 0xfc6f7c40, 0x45812297, 0x9dc5ada8, 0x2b70b59e,
	0xc5371912, 0x364ce306, 0xf684df56, 0xc3e01bc7, 0x9a130b96, 0x3a6c115d, 0xc097ce7b, 0xc90715b4,
	0xf0bdc21a, 0xbb48db21, 0x96769950, 0xb50d88f5, 0xbc143fa4, 0xe250eb32, 0xeb194f8e, 0x1ae525fe,
	0x92efd1b8, 0xd0cf37bf, 0xb7abc627, 0x050305ae, 0xe596b7b0, 0xc643c71a, 0x8f7e32ce, 0x7bea5c70,
	0xb35dbf82, 0x1ae4f38c,
]);

// At most nine significant digits; includes sign, dot and exponent (no NUL).
export const MAX_NUMBER_TEXT_BYTES = 15;

function roundToOdd(hi: number, lo: number, c: number): number {
	const middle = (Math.imul(hi, c) >>> 0) + multiplyHighU32(lo, c);
	const upper = multiplyHighU32(hi, c) + (middle >= 0x100000000 ? 1 : 0);
	return upper | +((middle >>> 0) > 1);
}

function decimalText(sign: string, digits: number, exponent: number): string {
	while (digits % 10 === 0) { digits /= 10; ++exponent; }
	const text = digits.toString(), point = text.length + exponent;
	if (point >= -3 && point <= 9) {
		if (point <= 0) return sign + '0.' + '0'.repeat(-point) + text;
		if (point < text.length) return sign + text.slice(0, point) + '.' + text.slice(point);
		return sign + text + '0'.repeat(point - text.length) + '.0';
	}
	const e = point - 1, abs = Math.abs(e);
	return sign + text[0] + (text.length === 1 ? '' : '.' + text.slice(1)) + (e < 0 ? 'e-' : 'e+')
		+ String.fromCharCode(48 + ((abs / 10) | 0), 48 + abs % 10);
}

export function formatFloatBits(bits: number): string {
	const mag = bits & 0x7fffffff, sign = bits >>> 31 ? '-' : '';
	if (mag >= 0x7f800000) return mag === 0x7f800000 ? sign + 'inf' : 'nan';
	if (mag === 0) return sign + '0.0';
	const exp = mag >>> 23, frac = mag & 0x7fffff;
	const c = exp ? frac | 0x800000 : frac, q = exp ? exp - 150 : -149;
	if (q <= 0 && q > -24 && (c & ((1 << -q) - 1)) === 0) return sign + (c >>> -q).toString() + '.0';

	// Only a normal power of two above the smallest normal has a closer predecessor.
	const closer = +(frac === 0 && exp > 1);
	const k = (q * 1262611 - closer * 524031) >> 22;
	const h = q + ((-k * 1741647) >> 19) + 1;
	const index = 2 * (31 - k), hi = powers[index], lo = powers[index + 1];
	const center = 4 * c, odd = c & 1;
	const lower = roundToOdd(hi, lo, (center - 2 + closer) << h) + odd;
	const v = roundToOdd(hi, lo, center << h);
	const upper = roundToOdd(hi, lo, (center + 2) << h) - odd;
	const s = v >>> 2;
	if (s >= 10) {
		const shorter = (s / 10) | 0;
		const down = lower <= 40 * shorter, up = 40 * shorter + 40 <= upper;
		if (down !== up) return decimalText(sign, shorter + +up, k + 1);
	}
	const down = lower <= 4 * s, up = 4 * s + 4 <= upper;
	const mid = 4 * s + 2;
	return decimalText(sign, s + +(down !== up ? up : v > mid || (v === mid && (s & 1) !== 0)), k);
}

// UI quantities enter as host numbers; machine values already have the word.
export function formatFloat(value: number): string { return formatFloatBits(numberToF32Bits(value)); }

/** Exact, readable Lua literal for a binary32 payload, not its display spelling. */
export function formatFloatLiteral(bits: number): string {
	const exp = bits >>> 23 & 255, fraction = bits & 0x7fffff;
	if (exp === 255) return fraction ? '(0/0)' : bits >>> 31 ? '-1e9999' : '1e9999';
	const significand = exp ? fraction | 0x800000 : fraction;
	return (bits >>> 31 ? '-0x' : '0x') + significand.toString(16) + 'p' + (exp ? exp - 150 : -149);
}

export function formatInteger(value: number): string { return value.toString(); }
