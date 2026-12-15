import { clamp } from '../../../common/clamp';
import { BadpDecoder, badpPredictor, stepBadp } from '../../../common/badp_decoder';
import { readI16LE } from '../../../common/endian';
import { lowSignedHalfword, highSignedHalfword, shiftRightSigned, toSignedWord, wrapI32 } from '../../common/numeric';
import type { Memory } from '../../memory/memory';
import { APU_BADP_MAX_STEP_Q16 } from '../../../spec/audio/apu';
import { resolveApuPhaseStep } from './playback';
import type { ApuVoiceState, AudioControllerState } from './save_state';

// Derived on binding, never serialized.
export class ApuSource {
	public bytes: Uint8Array;
	public byteOffset = 0;
	public byteLength = 0;
	public readonly phase = { wholeQ16: 0, remainder: 0 };
	public offset = 0;
	public mask = 0;
	public address = 0;
	public format = 0;
	public readonly decoder = new BadpDecoder();
	public badp = false;
	public rom = false;
}

export class VoiceLevels {
	public left = 0;
	public right = 0;
	public a = 0;
	public b = 0;
}

// Both the single edge and the block path use the same fixed mixer storage.
// Signed sums are exact in Float64, even with 32 full-scale voices.
export class ApuMix {
	public readonly levels = new VoiceLevels();
	public readonly samples = new Int32Array(128);
	public readonly dry = new Float64Array(256);
	public readonly a = new Float64Array(256);
	public readonly b = new Float64Array(256);
}

export function configureRate(v: ApuVoiceState, source: ApuSource): void {
	const rate = source.badp ? Math.max(0, v.step) : v.step;
	resolveApuPhaseStep(source.phase, rate, v.words[v.bank + 19]);
	if (source.badp && source.phase.wholeQ16 >= APU_BADP_MAX_STEP_Q16) {
		source.phase.wholeQ16 = APU_BADP_MAX_STEP_Q16;
		source.phase.remainder = 0;
	}
}

export function seekVoice(v: ApuVoiceState): void {
	v.position = v.words[v.bank + 2] * 65536 + (v.words[v.bank + 21] & 4095) * 16;
	v.remainder = 0;
	v.reflected = 0;
	v.nextCode = v.words[v.bank + 2];
	v.decoder = v.words[v.bank + 24];
}

export function bindSource(memory: Memory, ram: Uint8Array, v: ApuVoiceState, source: ApuSource, restore: boolean): boolean {
	const control = v.words[v.bank + 0];
	const ext = v.words[v.bank + 23];
	const badp = (ext & 128) !== 0;
	const format = (control >>> 25) & 3;
	const rom = (control & 0x1000000) !== 0;
	const address = (control & 0xffffff) | ((ext & 31) << 24) | ((ext & 256) << 21);
	const base = address & (badp ? ~15 : (format === 1 ? ~1 : -1));
	if (!restore && badp && (!source.badp || source.address !== base || source.rom !== rom)) seekVoice(v);
	source.address = base;
	source.badp = badp;
	source.rom = rom;
	source.format = format;
	configureRate(v, source);
	if (!badp && format === 2) return true;
	if (!rom) {
		source.bytes = ram;
		source.offset = base & 0xfffff;
		source.mask = 0xfffff;
		return true;
	}
	const frames = v.words[v.bank + 1];
	const bytes = badp ? Math.trunc((frames + 1) / 2) : frames * (format === 1 ? 2 : 1);
	if (!memory.bindRomByteView(base, bytes, source)) return false;
	source.offset = source.byteOffset;
	source.mask = 0xffffffff;
	return true;
}

export function readCode(source: ApuSource, frame: number): number {
	const offset = (source.offset + (frame >>> 1)) & source.mask;
	const byte = source.bytes[offset];
	return (frame & 1) ? byte & 15 : byte >>> 4;
}

export function decodeThrough(decoder: BadpDecoder, src: ApuSource, next: number, frame: number): number {
	if (next >= frame) {
		if (next === frame) decoder.advance(readCode(src, next++));
		return next;
	}
	if (next & 1) decoder.advance(readCode(src, next++));
	while (next < frame) {
		const p = (src.offset + (next >>> 1)) & src.mask;
		const bytes = 1 + Math.min((frame - next - 1) >>> 1, src.mask - p);
		decoder.decodeBytes(src.bytes, p, p + bytes);
		next += bytes * 2;
	}
	if (next === frame) decoder.advance(readCode(src, next++));
	return next;
}

export function interpolateVoice(x: number, y: number, f: number): number {
	return (Math.imul(x, 65536 - f) + Math.imul(y, f)) >> 16;
}

export function pcmTap(source: ApuSource, frame: number, format: number): number {
	if (format === 1) {
		const offset = (source.offset + frame * 2) & source.mask;
		return readI16LE(source.bytes, offset);
	}
	const byte = source.bytes[(source.offset + frame) & source.mask];
	return ((byte ^ (format === 3 ? 128 : 0)) - 128) * 256;
}

export function sampleVoice(v: ApuVoiceState, source: ApuSource, low: number, high: number, wrap: boolean): number {
	const f = v.position & 65535;
	if (!source.badp && source.format === 2) return f < (v.words[v.bank + 16] >>> 16) * 16 ? 32767 : -32768;
	const i = (v.position - f) / 65536;
	const seam = wrap && low < v.words[v.bank + 1] * 65536 && (source.badp || (v.words[v.bank + 23] & 32) !== 0) && v.position - f + 65536 >= high
		&& (source.badp || v.position < high);
	const j = seam ? Math.trunc(low / 65536) : (i + 1 < v.words[v.bank + 1] ? i + 1 : i);
	let x = 0;
	let y = 0;
	if (source.badp) {
		const decoder = source.decoder;
		decoder.load(v.decoder);
		v.nextCode = decodeThrough(decoder, source, v.nextCode, i);
		v.decoder = decoder.state();
		x = decoder.predictor;
		if (f === 0 || (!seam && i === j)) return x;
		y = badpPredictor(stepBadp(seam ? v.words[v.bank + 25] : v.decoder, readCode(source, j)));
	} else {
		x = pcmTap(source, i, source.format);
		if (f === 0 || i === j) return x;
		y = pcmTap(source, j, source.format);
	}
	return interpolateVoice(x, y, f);
}

// FADE stops at zero. RAMP holds GAIN_TARGET, including a silent target.
// Both use the same divider and error accumulator. The distance between
// two signed gain words needs all 32 unsigned bits.
export function configureFade(v: ApuVoiceState, length: number, toTarget: boolean): void {
	v.fadeLeft = length;
	v.fadeLength = length;
	v.fadeToTarget = toTarget;
	const target = toTarget ? toSignedWord(v.words[v.bank + 18]) : 0;
	if (length === 0) {
		v.gain = target;
		return;
	}
	const distance = Math.abs(target - v.gain);
	v.fadeStep = Math.trunc(distance / length);
	v.fadeRest = distance % length;
	v.fadeError = length - 1;
}

export function advanceEnvelope(v: ApuVoiceState): void {
	if (v.stage === 3) return;
	const attack = v.stage === 1;
	const decay = v.stage === 2;
	const code = attack ? v.words[v.bank + 12] & 65535 : (decay ? v.words[v.bank + 12] : v.words[v.bank + 13]) >>> 16;
	const amount = code === 0 ? 8388608 : (code & 4095) << (code >>> 12);
	const target = attack ? 8388608 : (decay ? Math.min(v.words[v.bank + 13] & 65535, 32768) * 256 : 0);
	v.level = v.level < target ? Math.min(target, v.level + amount) : Math.max(target, v.level - amount);
	if (v.level === target) v.stage = v.stage === 4 ? 0 : v.stage + 1;
}

export function advanceGain(v: ApuVoiceState): boolean {
	if (v.fadeLeft !== 0) {
		const target = v.fadeToTarget ? toSignedWord(v.words[v.bank + 18]) : 0;
		if (--v.fadeLeft === 0) {
			v.gain = target;
			return v.fadeToTarget;
		}
		const error = v.fadeError + v.fadeRest;
		const carry = error >= v.fadeLength;
		v.fadeError = carry ? error - v.fadeLength : error;
		const step = v.fadeStep + (carry ? 1 : 0);
		v.gain = wrapI32(v.gain + (v.gain < target ? step : -step));
	} else {
		const slew = v.words[v.bank + 8] >>> 16;
		if (slew !== 0) v.gain += clamp((toSignedWord(v.words[v.bank + 18])) - v.gain, -slew, slew);
	}
	return true;
}

export function advanceCursor(v: ApuVoiceState, source: ApuSource, low: number, high: number, wrap: boolean, ping: boolean): boolean {
	let step = source.phase.wholeQ16;
	v.remainder += source.phase.remainder;
	if (v.remainder >= 44100) {
		v.remainder -= 44100;
		++step;
	} else if (v.remainder <= -44100) {
		v.remainder += 44100;
		--step;
	}
	const slew = v.words[v.bank + 8] & 65535;
	if (slew !== 0 && v.step !== toSignedWord(v.words[v.bank + 7])) {
		v.step += clamp((toSignedWord(v.words[v.bank + 7])) - v.step, -slew, slew);
		configureRate(v, source);
	}
	if (step === 0) return false;
	const from = v.position;
	if (v.reflected) step = -step;
	const forward = step > 0;
	const next = from + step;
	const end = source.badp && from >= high ? from - from % 65536 + 65536 : high;
	const mark = v.words[v.bank + 5] * 65536 + ((v.words[v.bank + 22] >>> 16) & 4095) * 16;
	let hit = forward ? from < mark && mark <= next : next <= mark && mark < from;
	const distance = high - low;
	if (wrap && (forward ? next >= end : next < low)) {
		const over = forward ? next - end : low - next;
		const residue = over % distance;
		v.position = forward || residue === 0 ? low + residue : high - residue;
		hit = (forward ? from < mark && mark < end : low <= mark && mark < from)
			|| (low <= mark && mark < high && (over >= distance || (forward ? mark <= v.position : mark >= v.position)));
		if (source.badp) {
			v.nextCode = Math.trunc(low / 65536);
			v.decoder = v.words[v.bank + 25];
		}
	} else if (ping && (forward ? next > high : next < low)) {
		const over = forward ? next - high : low - next;
		const residue = 1 + (over - 1) % distance;
		const even = (Math.trunc((over - residue) / distance) & 1) === 0;
		v.position = forward === even ? high - residue : low + residue;
		if (even) v.reflected ^= 1;
		hit = (forward ? from < mark && mark <= high : low <= mark && mark < from)
			|| (low <= mark && mark <= high && (over >= distance || (forward ? mark >= v.position : mark <= v.position)));
	} else {
		v.position = next;
	}
	return hit && (v.words[v.bank + 23] & 64) !== 0;
}

export function filterVoice(v: ApuVoiceState, samples: Int32Array, count: number): void {
	const w = v.words;
	const base = v.bank;
	const b0 = lowSignedHalfword(w[base + 14]), b1 = highSignedHalfword(w[base + 14]);
	const b2 = lowSignedHalfword(w[base + 15]), a1 = highSignedHalfword(w[base + 15]), a2 = lowSignedHalfword(w[base + 16]);
	let z1 = v.z1 | 0, z2 = v.z2 | 0;
	for (let n = 0; n < count; ++n) {
		const x = samples[n];
		// The sum has 33 bits. Add the high halves and the low carry so
		// the feedback loop stays in integer registers, even on overflow.
		const p = Math.imul(x, b0);
		const y = (p >> 14) + (z1 >> 14) + (((p & 16383) + (z1 & 16383)) >> 14);
		z1 = (Math.imul(x, b1) - Math.imul(a1, y) + z2) | 0;
		z2 = (Math.imul(x, b2) - Math.imul(a2, y)) | 0;
		samples[n] = Math.min(32767, Math.max(-32768, y));
	}
	v.z1 = z1;
	v.z2 = z2;
}

export function voiceLevels(levels: VoiceLevels, v: ApuVoiceState): void {
	const gain = shiftRightSigned(v.gain * (v.level >>> 8), 15);
	levels.left = shiftRightSigned(gain * lowSignedHalfword(v.words[v.bank + 10]), 14);
	levels.right = shiftRightSigned(gain * highSignedHalfword(v.words[v.bank + 10]), 14);
	levels.a = lowSignedHalfword(v.words[v.bank + 11]);
	levels.b = highSignedHalfword(v.words[v.bank + 11]);
}

export function addVoice(levels: VoiceLevels, out: Float64Array, sendA: Float64Array, sendB: Float64Array,
	k: number, x: number, dry: boolean, sends: boolean): void {
	const l = x * levels.left;
	const r = x * levels.right;
	if (dry) {
		out[k] += l;
		out[k + 1] += r;
	}
	if (sends) {
		const left = shiftRightSigned(l, 12);
		const right = shiftRightSigned(r, 12);
		sendA[k] += shiftRightSigned(left * levels.a, 14);
		sendA[k + 1] += shiftRightSigned(right * levels.a, 14);
		sendB[k] += shiftRightSigned(left * levels.b, 14);
		sendB[k + 1] += shiftRightSigned(right * levels.b, 14);
	}
}

export function renderVoice(s: AudioControllerState, v: ApuVoiceState, source: ApuSource, bit: number, mix: ApuMix): void {
	const limit = v.words[v.bank + 1] * 65536;
	if (v.position < 0 || v.position >= limit) {
		s.ended |= bit;
		return;
	}
	const low = v.words[v.bank + 3] * 65536 + (source.badp ? 0 : ((v.words[v.bank + 21] >>> 16) & 4095) * 16);
	const high = v.words[v.bank + 4] * 65536 + (source.badp ? 0 : ((v.words[v.bank + 22]) & 4095) * 16);
	const mode = low < high && !v.exitLoop ? (v.words[v.bank + 0] >>> 27) & 3 : 0;
	const wrap = mode === 1;
	mix.samples[0] = sampleVoice(v, source, low, high, wrap);
	if (v.words[v.bank] & 0x40000000) filterVoice(v, mix.samples, 1);
	advanceEnvelope(v);
	voiceLevels(mix.levels, v);
	addVoice(mix.levels, mix.dry, mix.a, mix.b, 0, mix.samples[0], (v.words[v.bank] >>> 31) !== 0, v.words[v.bank + 11] !== 0);
	if (advanceCursor(v, source, low, high, wrap, mode === 2 && !source.badp)) s.marked |= bit;
	if (!advanceGain(v) || v.stage === 0 || v.position < 0 || v.position >= limit) s.ended |= bit;
}
