import type { AudioMeta, PackedAudioMeta } from '../../toolchain/ts/rompack/assets';
import { decodeWavToPcm } from '../../machine/ts/common/wav';
import { OggVorbisDecoder } from '@wasm-audio-decoders/ogg-vorbis';

import { BADP_STEP_TABLE, badpPredictor, stepBadp } from '../../machine/ts/common/badp_decoder';

type PcmData = {
	samples: Int16Array;
	sampleRate: number;
	channels: number;
	frames: number;
};

let oggDecoderPromise: Promise<OggVorbisDecoder> | null = null;

function clampToInt16(value: number): number {
	if (value < -32768) return -32768;
	if (value > 32767) return 32767;
	return value | 0;
}

function isWavBuffer(bytes: Uint8Array): boolean {
	return (
		bytes.byteLength >= 12
		&& bytes[0] === 0x52
		&& bytes[1] === 0x49
		&& bytes[2] === 0x46
		&& bytes[3] === 0x46
		&& bytes[8] === 0x57
		&& bytes[9] === 0x41
		&& bytes[10] === 0x56
		&& bytes[11] === 0x45
	);
}

function isOggBuffer(bytes: Uint8Array): boolean {
	return (
		bytes.byteLength >= 4
		&& bytes[0] === 0x4f
		&& bytes[1] === 0x67
		&& bytes[2] === 0x67
		&& bytes[3] === 0x53
	);
}

async function getOggDecoder(): Promise<OggVorbisDecoder> {
	if (oggDecoderPromise === null) {
		oggDecoderPromise = (async () => {
			const decoder = new OggVorbisDecoder();
			await decoder.ready;
			return decoder;
		})();
	}
	return oggDecoderPromise;
}

async function decodeOggToPcm(bytes: Uint8Array): Promise<PcmData> {
	const decoder = await getOggDecoder();
	const decoded = await decoder.decodeFile(bytes);
	const channels = decoded.channelData.length;
	const sampleRate = decoded.sampleRate | 0;
	const frames = decoded.samplesDecoded | 0;
	if (channels <= 0 || channels > 2) {
		throw new Error('[ADPCM] OGG source must decode to mono or stereo.');
	}
	if (sampleRate <= 0 || frames <= 0) {
		throw new Error('[ADPCM] OGG decode produced invalid metadata.');
	}
	const samples = new Int16Array(frames * channels);
	let cursor = 0;
	for (let frame = 0; frame < frames; frame += 1) {
		for (let channel = 0; channel < channels; channel += 1) {
			const channelData = decoded.channelData[channel];
			const value = channelData[frame];
			const clamped = value < -1 ? -1 : (value > 1 ? 1 : value);
			const scaled = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
			samples[cursor] = clampToInt16(scaled);
			cursor += 1;
		}
	}
	await decoder.reset();
	return {
		samples,
		sampleRate,
		channels,
		frames,
	};
}

async function decodeSourceToPcm(input: Buffer): Promise<PcmData> {
	const bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
	if (isWavBuffer(bytes)) {
		const buffer = input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) as ArrayBuffer;
		const decoded = decodeWavToPcm(buffer);
		return {
			samples: decoded.samples,
			sampleRate: decoded.sampleRate,
			channels: decoded.channels,
			frames: decoded.frames,
		};
	}
	if (isOggBuffer(bytes)) {
		return decodeOggToPcm(bytes);
	}
	throw new Error('[ADPCM] Unsupported source audio format. Expected WAV or OGG.');
}

function trimTrailingSilenceFrames(samples: Int16Array, channels: number): number {
	const silenceThreshold = 40;
	const minSilenceFrames = 200;
	const totalFrames = Math.floor(samples.length / channels);
	let firstNonSilentFromEnd = totalFrames;
	for (let frame = totalFrames - 1; frame >= 0; frame -= 1) {
		const base = frame * channels;
		let silent = true;
		for (let channel = 0; channel < channels; channel += 1) {
			if (Math.abs(samples[base + channel]) >= silenceThreshold) {
				silent = false;
				break;
			}
		}
		if (!silent) {
			firstNonSilentFromEnd = frame + 1;
			break;
		}
	}
	const trimmedFrames = totalFrames - firstNonSilentFromEnd;
	if (trimmedFrames >= minSilenceFrames) {
		return firstNonSilentFromEnd > 0 ? firstNonSilentFromEnd : 1;
	}
	return totalFrames;
}

function detectLoopFrames(samples: Int16Array, channels: number, sampleRate: number, totalFrames: number): { start: number; end: number } | null {
	const windowFrames = Math.min(sampleRate * 2, Math.floor(totalFrames / 2));
	if (windowFrames < Math.floor(sampleRate / 2)) {
		return null;
	}
	const tailStart = totalFrames - windowFrames;
	const strideFrames = Math.max(1, Math.floor(windowFrames / 2048));
	const searchStep = Math.max(64, Math.floor(sampleRate / 8));
	let bestStart = -1;
	let bestError = Number.POSITIVE_INFINITY;
	for (let candidate = Math.floor(sampleRate / 2); candidate < tailStart; candidate += searchStep) {
		const available = tailStart - candidate;
		if (available < windowFrames) {
			break;
		}
		let error = 0;
		let count = 0;
		for (let frame = 0; frame < windowFrames; frame += strideFrames) {
			const leftBase = (candidate + frame) * channels;
			const rightBase = (tailStart + frame) * channels;
			for (let channel = 0; channel < channels; channel += 1) {
				const diff = samples[leftBase + channel] - samples[rightBase + channel];
				error += diff * diff;
				count += 1;
			}
		}
		const normalized = error / (count * 32768 * 32768);
		if (normalized < bestError) {
			bestError = normalized;
			bestStart = candidate;
		}
	}
	if (bestStart < 0 || bestError > 0.0008) {
		return null;
	}
	return {
		start: bestStart,
		end: tailStart,
	};
}

function encodeNibble(sample: number, state: number): number {
	let delta = sample - badpPredictor(state);
	let code = 0;
	if (delta < 0) {
		code = 8;
		delta = -delta;
	}
	const step = BADP_STEP_TABLE[state >>> 16];

	if (delta >= step) {
		code |= 4;
		delta -= step;
	}
	if (delta >= (step >> 1)) {
		code |= 2;
		delta -= step >> 1;
	}
	if (delta >= (step >> 2)) {
		code |= 1;
	}
	return code;
}

function normalizeLoopFrames(meta: AudioMeta, sampleRate: number, totalFrames: number): { start: number; end: number } | null {
	if (meta.loop === undefined || meta.loop === null) {
		return null;
	}
	let start = Math.floor(meta.loop * sampleRate);
	let end = meta.loopEnd !== undefined && meta.loopEnd !== null ? Math.floor(meta.loopEnd * sampleRate) : totalFrames;
	if (start < 0) start = 0;
	if (start > totalFrames) start = totalFrames;
	if (end < 0) end = 0;
	if (end > totalFrames) end = totalFrames;
	if (end <= start) {
		return null;
	}
	return { start, end };
}

/** One plane per oscillator. Only the linked source record carries playback metadata. */
export async function encodeAudioAsset(input: Buffer, meta: AudioMeta, format: 'badp' | 's16' = 'badp'): Promise<{
	buffer: Buffer;
	audiometa: PackedAudioMeta;
}> {
	const { samples, channels, sampleRate } = await decodeSourceToPcm(input);
	const frames = trimTrailingSilenceFrames(samples, channels);
	let loop = normalizeLoopFrames(meta, sampleRate, frames);
	if (!loop && meta.audiotype === 'music') loop = detectLoopFrames(samples, channels, sampleRate, frames);
	const start = loop ? loop.start : 0;
	const end = loop ? loop.end : 0;
	const pcm = format === 's16';
	const planeBytes = pcm ? frames * 2 : ((frames + 31) >>> 5) * 16;
	const buffer = Buffer.alloc(planeBytes * channels);
	const anchors = [0, 0];
	for (let c = 0; c < channels; ++c) {
		const base = c * planeBytes;
		if (pcm) {
			for (let i = 0; i < frames; ++i) buffer.writeInt16LE(samples[i * channels + c], base + 2 * i);
			continue;
		}
		let state = 0;
		for (let i = 0; i < frames; ++i) {
			if (i === start) anchors[c] = state;
			const code = encodeNibble(samples[i * channels + c], state);
			buffer[base + (i >>> 1)] |= i & 1 ? code : code << 4;
			state = stepBadp(state, code);
		}
	}
	return {
		buffer,
		audiometa: {
			...meta, sampleRate, channels, frames, planeBytes, format,
			loopStartFrame: start, loopEndFrame: end, loopLeft: anchors[0], loopRight: anchors[1],
			loop: loop ? start / sampleRate : undefined,
			loopEnd: loop ? end / sampleRate : undefined,
		},
	};
}
