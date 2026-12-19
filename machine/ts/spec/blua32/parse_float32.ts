import { f32BitsToNumber, numberToF32Bits } from 'bmsx-common/float32';

/** Round a positive radix significand times its scale once, to binary32.
 * The numeral scanner bounds the significand and the scale before this call. */
export function numeralFloat32Bits(small: number, large: bigint, scale: number, hex: boolean): number {
	if (large === 0n) {
		// The small significand is exact in binary64, as are powers of two and
		// 10^0..10^22. Only an exact binary32 midpoint can double-round.
		if (hex) return numberToF32Bits(small * 2 ** scale);
		if (scale >= -22 && scale <= 22) {
			const n = scale < 0 ? small / 10 ** -scale : small * 10 ** scale;
			const bits = numberToF32Bits(n), rounded = f32BitsToNumber(bits);
			if (n === rounded || n !== (rounded + f32BitsToNumber(n < rounded ? bits - 1 : bits + 1)) * 0.5) return bits;
		}
		large = BigInt(small);
	}
	let numerator = large, denominator = 1n;
	if (!hex) {
		if (scale >= 0) numerator *= 10n ** BigInt(scale);
		else denominator = 10n ** BigInt(-scale);
	}
	let exponent = numerator.toString(2).length - denominator.toString(2).length;
	if (exponent < 0 ? (numerator << BigInt(-exponent)) < denominator : numerator < (denominator << BigInt(exponent))) --exponent;
	if (hex) exponent += scale;
	if (exponent > 127) return 0x7f800000;
	if (exponent < -150) return 0;
	const quantum = Math.max(exponent - 23, -149) - (hex ? scale : 0);
	if (quantum < 0) numerator <<= BigInt(-quantum);
	else denominator <<= BigInt(quantum);
	let word = Number(numerator / denominator);
	const twiceRemainder = (numerator % denominator) << 1n;
	if (twiceRemainder > denominator || (twiceRemainder === denominator && (word & 1))) ++word;
	return exponent < -126 ? word : ((exponent + 126) << 23) + word;
}
