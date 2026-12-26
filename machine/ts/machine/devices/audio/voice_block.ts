import { readLE32 } from 'bmsx-common/endian';
import { APU_SAMPLE_RATE_HZ } from 'bmsx-spec/audio/apu';
import { highSignedHalfword, lowSignedHalfword } from '../../common/numeric';
import { publishEffects, renderEffects } from './effects';
import type { ApuOutputRing } from './output_ring';
import type { ApuVoiceState, AudioControllerState } from './save_state';
import { type ApuMix, type ApuSource, addVoice, advanceCursor, advanceGain, decodeThrough, filterVoice, interpolateVoice, loopEnd, loopStart, pcmTap, publishVoice, readCode, sampleVoice, voiceLevels } from './voice';

// Decode the right tap once for all output frames in this interval. If
// the block reaches that tap, it becomes the next left tap. Only the final
// neighbour is speculative: the next block can observe a RAM write or SEEK.
function readBadp(v: ApuVoiceState, src: ApuSource, samples: Int32Array, count: number): void {
	const origin = Math.trunc(v.position / 65536);
	let pos = v.position & 65535;
	const step = src.stepQ16;
	const rest = src.stepRest;
	let carry = v.remainder;
	const last = pos + step * (count - 1) + Math.trunc((carry + rest * (count - 1)) / APU_SAMPLE_RATE_HZ);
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
			if (carry >= APU_SAMPLE_RATE_HZ) {
				carry -= APU_SAMPLE_RATE_HZ;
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

// Only this channel needs the full cursor at a turn or wrap, or in reverse.
// Its final advance is still pending publication, including any change of direction.
function readCursor(v: ApuVoiceState, src: ApuSource, samples: Int32Array, count: number, wrap: boolean, ping: boolean): void {
	const low = loopStart(v, src);
	const high = loopEnd(v, src);
	for (let n = 0; n < count; ++n) {
		samples[n] = sampleVoice(v, src, low, high, wrap);
		if (n + 1 === count) publishVoice(v);
		advanceCursor(v, src, low, high, wrap, ping);
	}
}

// steadyFrames bounds the cursor relative to origin to one unsigned word.
function readSpan(v: ApuVoiceState, src: ApuSource, samples: Int32Array, count: number): void {
	const origin = Math.trunc(v.position / 65536);
	let pos = v.position & 65535;
	let last = pos;
	const step = src.stepQ16;
	const rest = src.stepRest;
	let carry = v.remainder;
	const format = src.format;
	const direct = format === 1 && src.rom;
	const duty = (v.words[v.bank + 16] >>> 16) * 16;
	for (let n = 0; n < count; ++n) {
		const i = origin + (pos >>> 16);
		const f = pos & 65535;
		let x: number;
		if (format === 2) {
			x = f < duty ? 32767 : -32768;
		} else if (direct) {
			const pair = readLE32(src.bytes, src.offset + i * 2);
			x = interpolateVoice(lowSignedHalfword(pair), highSignedHalfword(pair), f);
		} else {
			const x0 = pcmTap(src, i, format);
			const x1 = pcmTap(src, i + 1, format);
			x = interpolateVoice(x0, x1, f);
		}
		samples[n] = x;
		last = pos;
		pos += step;
		carry += rest;
		if (carry >= APU_SAMPLE_RATE_HZ) {
			carry -= APU_SAMPLE_RATE_HZ;
			++pos;
		}
	}
	v.publishedPos = origin + (last >>> 16);
	v.publishedFrac = last & 65535;
	v.position = origin * 65536 + pos;
	v.remainder = carry;
}

function mixChannel(v: ApuVoiceState, mix: ApuMix, count: number, dry: boolean, sends: boolean): void {
	const { levels, samples, dry: out, a, b } = mix;
	voiceLevels(levels, v, v.gain);
	if (v.fadeLeft) {
		for (let n = 0; n < count; ++n) {
			addVoice(levels, out, a, b, 2 * n, samples[n], dry, sends);
			const gain = v.gain;
			advanceGain(v);
			if (gain !== v.gain && n + 1 < count) voiceLevels(levels, v, v.gain);
		}
		return;
	}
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
		const mode = (v.words[v.bank] >>> 27) & 3;
		if (src.badp) readBadp(v, src, samples, count);
		else if (src.stepQ16 < 0 || src.stepRest < 0) readCursor(v, src, samples, count, false, false);
		else if (v.reflected || (!v.exitLoop && (mode === 1 || mode === 2)
			&& count * (src.stepQ16 + (src.stepRest ? 1 : 0)) >= loopEnd(v, src) - v.position - 65536)) {
			readCursor(v, src, samples, count, mode === 1, mode !== 1);
		} else readSpan(v, src, samples, count);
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
}
