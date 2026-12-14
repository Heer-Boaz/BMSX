import { readLE32 } from '../../../common/endian';
import { highSignedHalfword, lowSignedHalfword } from '../../common/numeric';
import { publishEffects, renderEffects } from './effects';
import type { ApuOutputRing } from './output_ring';
import type { ApuVoiceState, AudioControllerState } from './save_state';
import { type ApuMix, type ApuSource, addVoice, advanceGain, decodeThrough, filterVoice, interpolateVoice, pcmTap, readCode, voiceLevels } from './voice';

// Decode the right tap once for all output frames in this interval. If
// the block reaches that tap, it becomes the next left tap. Only the final
// neighbour is speculative: the next block can observe a RAM write or SEEK.
function readBadp(v: ApuVoiceState, src: ApuSource, samples: Int32Array, count: number): void {
	const origin = Math.trunc(v.position / 65536);
	let pos = v.position & 65535;
	const step = src.phase.wholeQ16;
	const rest = src.phase.remainder;
	let carry = v.remainder;
	const last = pos + step * (count - 1) + Math.trunc((carry + rest * (count - 1)) / 44100);
	const finalTap = origin + (last >>> 16);
	const decoder = src.decoder;
	decoder.load(v.decoder);
	let next = v.nextCode;
	let n = 0;
	do {
		const i = origin + (pos >>> 16);
		next = decodeThrough(decoder, src, next, i);
		const x = decoder.predictor;
		let y = x;
		if (i < finalTap) {
			decoder.advance(readCode(src, next++));
			y = decoder.predictor;
		} else if (last & 65535) {
			y = decoder.neighbour(readCode(src, next));
		}
		do {
			samples[n++] = interpolateVoice(x, y, pos & 65535);
			pos += step;
			carry += rest;
			if (carry >= 44100) {
				carry -= 44100;
				++pos;
			}
		} while (n < count && origin + (pos >>> 16) === i);
	} while (n < count);
	v.publishedPos = finalTap;
	v.publishedFrac = last & 65535;
	v.position = origin * 65536 + pos;
	v.remainder = carry;
	v.decoder = decoder.state();
	v.nextCode = next;
}

// steadyFrames bounds the cursor relative to origin to one unsigned word.
// No command, loop seam, envelope change or RAM alias can occur inside it.
function readSpan(v: ApuVoiceState, src: ApuSource, samples: Int32Array, count: number): void {
	const origin = Math.trunc(v.position / 65536);
	let pos = v.position & 65535;
	let last = pos;
	const step = src.phase.wholeQ16;
	const rest = src.phase.remainder;
	let carry = v.remainder;
	const format = src.format;
	const direct = format === 1 && src.rom;
	const duty = (v.words[v.bank + 16] >>> 16) * 16;
	if (direct) {
		const bytes = src.bytes;
		const base = src.offset + origin * 2;
		for (let n = 0; n < count; ++n) {
			const pair = readLE32(bytes, base + ((pos >>> 16) << 1));
			samples[n] = interpolateVoice(lowSignedHalfword(pair), highSignedHalfword(pair), pos & 65535);
			last = pos;
			pos += step;
			carry += rest;
			if (carry >= 44100) {
				carry -= 44100;
				++pos;
			}
		}
	} else {
		for (let n = 0; n < count; ++n) {
			const i = origin + (pos >>> 16);
			const f = pos & 65535;
			let x: number;
			if (format === 2) {
				x = f < duty ? 32767 : -32768;
			} else {
				x = interpolateVoice(pcmTap(src, i, format), pcmTap(src, i + 1, format), f);
			}
			samples[n] = x;
			last = pos;
			pos += step;
			carry += rest;
			if (carry >= 44100) {
				carry -= 44100;
				++pos;
			}
		}
	}
	v.publishedPos = origin + (last >>> 16);
	v.publishedFrac = last & 65535;
	v.position = origin * 65536 + pos;
	v.remainder = carry;
}

function mixChannel(v: ApuVoiceState, mix: ApuMix, count: number, dry: boolean, sends: boolean): void {
	const { levels, samples, dry: out, a, b } = mix;
	if (v.fadeLeft) {
		for (let n = 0; n < count; ++n) {
			voiceLevels(levels, v);
			addVoice(levels, out, a, b, 2 * n, samples[n], dry, sends);
			advanceGain(v);
		}
		return;
	}
	voiceLevels(levels, v);
	// Only the per-voice products must fit i32. Accumulators stay wide.
	if (dry && sends && Math.max(Math.abs(levels.left), Math.abs(levels.right)) < 8192) {
		const left = levels.left | 0, right = levels.right | 0;
		const g = levels.a | 0, h = levels.b | 0;
		for (let n = 0; n < count; ++n) {
			const k = 2 * n;
			const l = Math.imul(samples[n], left);
			const r = Math.imul(samples[n], right);
			out[k] += l;
			out[k + 1] += r;
			a[k] += Math.imul(l >> 12, g) >> 14;
			a[k + 1] += Math.imul(r >> 12, g) >> 14;
			b[k] += Math.imul(l >> 12, h) >> 14;
			b[k + 1] += Math.imul(r >> 12, h) >> 14;
		}
		return;
	}
	for (let n = 0; n < count; ++n) {
		addVoice(levels, out, a, b, 2 * n, samples[n], dry, sends);
	}
}

export function renderBlock(s: AudioControllerState, sources: ApuSource[], mix: ApuMix,
	outputRing: ApuOutputRing, count: number): void {
	const { samples, dry, a, b } = mix;
	dry.fill(0, 0, 2 * count);
	a.fill(0, 0, 2 * count);
	b.fill(0, 0, 2 * count);
	let active = s.active & ~s.paused;
	while (active) {
		const slot = 31 - Math.clz32(active & -active);
		active &= active - 1;
		const v = s.voices[slot];
		const src = sources[slot];
		if (src.badp) readBadp(v, src, samples, count);
		else readSpan(v, src, samples, count);
		if (v.words[v.bank] & 0x40000000) filterVoice(v, samples, count);
		mixChannel(v, mix, count, (v.words[v.bank] >>> 31) !== 0, v.words[v.bank + 11] !== 0);
	}
	const ram = s.sampleRam;
	for (let n = 0; n < count; ++n) {
		const k = 2 * n;
		s.dac = renderEffects(s.effects, ram, dry[k], dry[k + 1], a[k], a[k + 1], b[k], b[k + 1]);
		if (n + 1 < count) {
			outputRing.writeFrame(s.dac, s.sampleSequence + n);
			if (s.effects.registers[16] & 3) publishEffects(s.effects, ram);
		}
	}
	s.raised = s.newEnd = s.newMark = 0;
}
