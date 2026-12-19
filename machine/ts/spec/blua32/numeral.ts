import { numeralFloat32Bits } from './parse_float32';
import { valueFromTag, ValueTag, type Value } from './value';

// The host lexer owns a source string; the running machine owns an immutable
// byte range in ROM or RAM. Neither needs to manufacture another token.
type NumeralSource = string | Uint8Array;
function byte(source: NumeralSource, i: number): number { return typeof source === 'string' ? source.charCodeAt(i) : source[i]; }
function digit(c: number): number { return c >= 48 && c <= 57 ? c - 48 : (c | 32) >= 97 && (c | 32) <= 122 ? (c | 32) - 87 : 36; }
function space(c: number): boolean { return c === 32 || (c >= 9 && c <= 13); }

export function scanNumeral(source: NumeralSource, start = 0, end = source.length, radix = 0): Value {
	while (start < end && space(byte(source, start))) ++start;
	while (end > start && space(byte(source, end - 1))) --end;
	if (start === end) return valueFromTag(ValueTag.Nil);
	const first = byte(source, start), negative = first === 45;
	if (negative || first === 43) ++start;
	const hex = !radix && start + 1 < end && byte(source, start) === 48 && (byte(source, start + 1) | 32) === 120;
	if (hex) start += 2;
	const base = radix ? radix : hex ? 16 : 10;
	let p = start, word = 0;
	for (; p < end; ++p) {
		const d = digit(byte(source, p));
		if (d >= base) break;
		if (!radix && !hex && (word > 214748364 || (word === 214748364 && d > (negative ? 8 : 7)))) break;
		word = (word * base + d) >>> 0;
	}
	if (p === end && p > start) return valueFromTag(ValueTag.Integer, (negative ? -word : word) >>> 0);
	if (radix) return valueFromTag(ValueTag.Nil);

	// Like lj_strscan_dec, collect a bounded significand and a sticky tail.
	// All binary32 midpoints fit within 113 significant decimal digits.
	let count = 0, digits = 0, fraction = 0, point = false, sticky = false, small = 0, large = 0n;
	for (p = start; p < end; ++p) {
		const c = byte(source, p);
		if (c === 46 && !point) { point = true; continue; }
		const d = digit(c);
		if (d >= base) break;
		++digits;
		if (point) ++fraction;
		if (d || count) {
			if (++count <= 13) small = small * base + d;
			else if (count <= 128) large = (count === 14 ? BigInt(small) : large) * BigInt(base) + BigInt(d);
			else if (d) sticky = true;
		}
	}
	if (!digits) return valueFromTag(ValueTag.Nil);
	let e = 0;
	if (p < end && (byte(source, p) | 32) === (hex ? 112 : 101)) {
		++p;
		const sign = p < end ? byte(source, p) : 0;
		if (sign === 45 || sign === 43) ++p;
		const firstExponent = p;
		for (; p < end; ++p) {
			const d = byte(source, p) - 48;
			if (d < 0 || d > 9) break;
			if (e <= 4 * (end - start) + 150) e = e * 10 + d;
		}
		if (firstExponent === p) return valueFromTag(ValueTag.Nil);
		if (sign === 45) e = -e;
	}
	if (p !== end) return valueFromTag(ValueTag.Nil);
	const sign = negative ? 0x80000000 : 0, unit = hex ? 4 : 1;
	const order = e + (count - 1 - fraction) * unit;
	if (!count || order < (hex ? -153 : -46)) return valueFromTag(ValueTag.Float, sign);
	if (order > (hex ? 127 : 38)) return valueFromTag(ValueTag.Float, sign + 0x7f800000);
	let scale = order - (Math.min(count, 128) - 1) * unit;
	if (sticky) { large = large * BigInt(base) + 1n; scale -= unit; }
	return valueFromTag(ValueTag.Float, sign + numeralFloat32Bits(small, large, scale, hex));
}
