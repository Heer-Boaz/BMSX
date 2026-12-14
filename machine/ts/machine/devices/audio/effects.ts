import { readI16LE, writeLE16 } from '../../../common/endian';
import { clamp } from '../../../common/clamp';
import { lowSignedHalfword, highSignedHalfword, shiftRightSigned } from '../../common/numeric';
import type { ApuEffectsState } from './save_state';

function writeTap(ram: Uint8Array, offset: number, value: number): void {
	writeLE16(ram, offset, clamp(value, -32768, 32767));
}

function delayTap(ram: Uint8Array, base: number, head: number, delay: number): number {
	const index = head - (delay >>> 10);
	const first = readI16LE(ram, base + (index & 16383) * 2);
	const second = readI16LE(ram, base + ((index - 1) & 16383) * 2);
	return first + (((second - first) * (delay & 1023)) >> 10);
}

// Both networks read the previous frame. Only publication drives the RAM write port.
export function renderEffects(s: ApuEffectsState, ram: Uint8Array, dryL: number, dryR: number,
	sendAL: number, sendAR: number, sendBL: number, sendBR: number): number {
	const g = s.registers;
	const run = g[16];
	let aL = 0;
	let aR = 0;
	let rL = 0;
	let rR = 0;
	if (run & 1) {
		const phase = s.phase;
		const triangle = 2 * Math.min(phase, 65535 - phase) - 32768;
		const mod = (triangle * (g[7] >>> 16)) >> 15;
		s.phase = (phase + g[7]) & 65535;
		aL = delayTap(ram, 0xe0000, s.headA, (g[5] + mod) & 0xffffff);
		aR = delayTap(ram, 0xe8000, s.headA, (g[6] - mod) & 0xffffff);
		const feedback = lowSignedHalfword(g[3]);
		const cross = highSignedHalfword(g[3]);
		s.writes[0] = clamp(sendAL, -8388608, 8388607) + ((aL * feedback) >> 14) + ((aR * cross) >> 14);
		s.writes[1] = clamp(sendAR, -8388608, 8388607) + ((aR * feedback) >> 14) + ((aL * cross) >> 14);
	}
	if (run & 2) {
		const h = s.headB;
		const feed = lowSignedHalfword(g[4]);
		const ap = highSignedHalfword(g[4]);
		for (let c = 0; c < 2; ++c) {
			const input = c === 0 ? sendBL : sendBR;
			const u = clamp(clamp(input, -8388608, 8388607) + (((c === 0 ? aL : aR) * feed) >> 14), -8388608, 8388607);
			const b = clamp(shiftRightSigned(u * lowSignedHalfword(g[15]), 14)
				+ shiftRightSigned(s.previous[c] * highSignedHalfword(g[15]), 14), -8388608, 8388607);
			s.previous[c] = u;
			let sum = 0;
			for (let i = c; i < 4; i += 2) {
				const shift = c * 16;
				const delay = g[8 + (i >> 1)] >>> shift;
				const k = readI16LE(ram, 0xf0000 + i * 8192 + ((h - delay) & 4095) * 2);
				const damp = lowSignedHalfword(g[13 + (i >> 1)] >>> shift);
				const feedback = lowSignedHalfword(g[11 + (i >> 1)] >>> shift);
				const z = s.damped[i];
				s.damped[i] = clamp(z + ((damp * (k - z)) >> 14), -32768, 32767);
				s.writes[2 + i] = b + ((feedback * s.damped[i]) >> 14);
				sum += k;
			}
			const w = sum >> 1;
			const t = readI16LE(ram, 0xf8000 + c * 16384 + ((h - (g[10] >>> (c * 16))) & 8191) * 2);
			const r = t - ((ap * w) >> 14);
			s.writes[6 + c] = w + shiftRightSigned(ap * r, 14);
			if (c === 0) rL = r;
			else rR = r;
		}
	}
	const mixL = clamp(shiftRightSigned(dryL, 12) + ((aL * lowSignedHalfword(g[1])) >> 14)
		+ shiftRightSigned(rL * lowSignedHalfword(g[2]), 14), -8388608, 8388607);
	const mixR = clamp(shiftRightSigned(dryR, 12) + ((aR * highSignedHalfword(g[1])) >> 14)
		+ shiftRightSigned(rR * highSignedHalfword(g[2]), 14), -8388608, 8388607);
	const left = clamp(shiftRightSigned(mixL * lowSignedHalfword(g[0]), 14), -32768, 32767);
	const right = clamp(shiftRightSigned(mixR * highSignedHalfword(g[0]), 14), -32768, 32767);
	return (left & 65535) | ((right & 65535) << 16);
}

export function publishEffects(s: ApuEffectsState, ram: Uint8Array): void {
	if (s.registers[16] & 1) {
		const offset = (s.headA & 16383) * 2;
		writeTap(ram, 0xe0000 + offset, s.writes[0]);
		writeTap(ram, 0xe8000 + offset, s.writes[1]);
		s.headA = (s.headA + 1) & 65535;
	}
	if (s.registers[16] & 2) {
		for (let i = 0; i < 4; ++i) {
			writeTap(ram, 0xf0000 + i * 8192 + (s.headB & 4095) * 2, s.writes[2 + i]);
		}
		const offset = (s.headB & 8191) * 2;
		writeTap(ram, 0xf8000 + offset, s.writes[6]);
		writeTap(ram, 0xfc000 + offset, s.writes[7]);
		s.headB = (s.headB + 1) & 65535;
	}
}
