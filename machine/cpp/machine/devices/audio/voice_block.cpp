#include "machine/devices/audio/output.h"
#include "machine/devices/audio/effects.h"
#if defined(__ARM_NEON)
#include <arm_neon.h>
#endif

namespace bmsx {

namespace {

// Decode the right tap once for all output frames in this interval. If
// the block reaches that tap, it becomes the next left tap. Only the final
// neighbour is speculative: the next block can observe a RAM write or SEEK.
void readBadp(ApuVoiceState& v, const ApuSource& src, i32* samples, u32 count) {
	const auto origin = u32(v.position >> 16);
	u32 pos = u32(v.position) & 65535;
	const auto step = u32(src.stepQ16);
	const auto rest = src.stepRest;
	auto carry = v.remainder;
	const auto last = pos + step * (count - 1) + (carry + rest * i32(count - 1)) / i32(APU_SAMPLE_RATE_HZ);
	const auto finalTap = origin + (last >> 16);
	BadpDecoder decoder;
	decoder.load(v.decoder);
	auto next = v.nextCode;
	u32 n = 0;
	do {
		const auto i = origin + (pos >> 16);
		decodeThrough(decoder, src, next, i);
		const auto x = decoder.predictor;
		i32 y = x;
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
			if (carry >= i32(APU_SAMPLE_RATE_HZ)) {
				carry -= i32(APU_SAMPLE_RATE_HZ);
				++pos;
			}
		} while (n < count && origin + (pos >> 16) == i);
	} while (n < count);
	v.publishedPos = finalTap;
	v.publishedFrac = last & 65535;
	v.position = (i64(origin) << 16) + pos;
	v.remainder = carry;
	v.decoder = decoder.state();
	v.nextCode = next;
}

// Only this channel needs the full cursor at a turn or wrap, or in reverse.
// Its final advance is still pending publication, including any change of direction.
void readCursor(ApuVoiceState& v, ApuSource& src, i32* samples, u32 count, bool wrap, bool ping) {
	const auto low = loopStart(v, src);
	const auto high = loopEnd(v, src);
	for (u32 n = 0; n < count; ++n) {
		samples[n] = sampleVoice(v, src, low, high, wrap);
		if (n + 1 == count) publishVoice(v);
		advanceCursor(v, src, low, high, wrap, ping);
	}
}

template<int format, bool direct = false>
void readSpan(ApuVoiceState& v, const ApuSource& src, i32* samples, u32 count) {
	// The span covers at most 65535 whole source frames, regardless of
	// the absolute ROM position. Only its origin needs the full 32.16 cursor.
	const auto origin = u32(v.position >> 16);
	u32 pos = u32(v.position) & 65535;
	u32 last = pos;
	const auto step = u32(src.stepQ16);
	const auto rest = src.stepRest;
	auto carry = v.remainder;
	for (u32 n = 0; n < count; ++n) {
		const auto i = origin + (pos >> 16);
		const auto f = pos & 65535;
		i32 x;
		if constexpr (format == 2) {
			x = f < (v.words[v.bank + 16] >> 16) * 16 ? 32767 : -32768;
		} else if constexpr (direct) {
			const auto pair = readLE32(src.view.data_ + i * 2);
			x = interpolateVoice(lowSignedHalfword(pair), highSignedHalfword(pair), f);
		} else {
			x = pcmTap(src, i, format);
			const auto y = pcmTap(src, i + 1, format);
			x = interpolateVoice(x, y, f);
		}
		samples[n] = x;
		last = pos;
		pos += step;
		carry += rest;
		if (carry >= i32(APU_SAMPLE_RATE_HZ)) {
			carry -= i32(APU_SAMPLE_RATE_HZ);
			++pos;
		}
	}
	// The last sample is computed but not published until the next edge.
	v.publishedPos = origin + (last >> 16);
	v.publishedFrac = last & 65535;
	v.position = (i64(origin) << 16) + pos;
	v.remainder = carry;
}

// Channel buffer and independent, interleaved stereo accumulators as in
// PCSX-ReARMed dfsound. Keep dry in Q12 and round each send separately.
template<class T>
void mixChannel(ApuVoiceState& v, VoiceLevels& levels, const i32* samples, u32 count,
	T* out, T* sendA, T* sendB, bool dry, bool sends) {
	if (v.fadeLeft) {
		for (u32 n = 0; n < count; ++n) {
			addVoice(levels, out, sendA, sendB, 2 * n, samples[n], dry, sends);
			const auto gain = v.gain;
			advanceGain(v);
			if (gain != v.gain && n + 1 < count) voiceLevels(levels, v, v.gain);
		}
		return;
	}
	u32 n = 0;
#if defined(__ARM_NEON)
	if constexpr (std::is_same_v<T, i32>) {
		const int32x4_t lr = {i32(levels.left), i32(levels.right), i32(levels.left), i32(levels.right)};
		for (; n + 4 <= count; n += 4) {
			const auto x = vld1q_s32(samples + n);
			const auto pairs = vzipq_s32(x, x);
			for (u32 j = 0; j < 2; ++j) {
				const auto p = vmulq_s32(lr, pairs.val[j]);
				const u32 k = 2 * n + 4 * j;
				if (dry) vst1q_s32(out + k, vaddq_s32(vld1q_s32(out + k), p));
				if (sends) {
					const auto y = vshrq_n_s32(p, 12);
					vst1q_s32(sendA + k, vsraq_n_s32(vld1q_s32(sendA + k), vmulq_n_s32(y, levels.a), 14));
					vst1q_s32(sendB + k, vsraq_n_s32(vld1q_s32(sendB + k), vmulq_n_s32(y, levels.b), 14));
				}
			}
		}
	}
#endif
	for (; n < count; ++n)
		addVoice(levels, out, sendA, sendB, 2 * n, samples[n], dry, sends);
}

} // namespace

template<class T>
void ApuOutputMixer::mixBlock(AudioControllerState& s, u32 count) {
	std::array<i32, blockSize> samples;
	alignas(16) T dry[2 * blockSize], a[2 * blockSize], b[2 * blockSize];
	std::fill_n(dry, 2 * count, T{});
	std::fill_n(a, 2 * count, T{});
	std::fill_n(b, 2 * count, T{});
	auto active = s.active & ~s.paused;
	while (active) {
		const auto slot = std::countr_zero(active);
		active &= active - 1;
		auto& src = sources[slot];
		auto& v = s.voices[slot];
#if defined(BMSX_DIAGNOSTIC_APU)
		DiagnosticAudioBlock timer(src.badp ? timing.badpVoiceNs : timing.otherVoiceNs);
		timing.voiceFrames += count;
		timing.channelFrames += count;
		if (src.badp) timing.badpVoiceFrames += count;
		if (v.words[v.bank] & 0x40000000) timing.filteredVoiceFrames += count;
#endif
		const auto* w = v.words.data() + v.bank;
		const auto mode = (w[0] >> 27) & 3;
		if (src.badp) readBadp(v, src, samples.data(), count);
		else if (src.stepQ16 < 0 || src.stepRest < 0) readCursor(v, src, samples.data(), count, false, false);
		else if (v.reflected || (!v.exitLoop && (mode == 1 || mode == 2)
			&& count * (src.stepQ16 + (src.stepRest != 0)) >= loopEnd(v, src) - v.position - 65536)) {
			readCursor(v, src, samples.data(), count, mode == 1, mode != 1);
		} else switch (src.format) {
			case 0: readSpan<0>(v, src, samples.data(), count); break;
			case 1:
				if (src.rom) readSpan<1, true>(v, src, samples.data(), count);
				else readSpan<1>(v, src, samples.data(), count);
				break;
			case 2: readSpan<2>(v, src, samples.data(), count); break;
			case 3: readSpan<3>(v, src, samples.data(), count); break;
		}
		if (w[0] & 0x40000000) filterVoice(v, samples.data(), count);
		mixChannel(v, levels[slot], samples.data(), count, dry, a, b, w[0] >> 31, w[11] != 0);
	}
#if defined(BMSX_DIAGNOSTIC_APU)
	DiagnosticAudioBlock timer(timing.outputNs);
#endif
	auto* ram = s.sampleRam.data();
	for (u32 n = 0; n < count; ++n) {
		const auto k = 2 * n;
		s.dac = renderEffects(s.effects, ram, dry[k], dry[k + 1], a[k], a[k + 1], b[k], b[k + 1]);
		if (n + 1 < count) {
			outputRing.writeFrame(s.dac, s.sampleSequence + n);
			if (s.effects.registers[16] & 3) publishEffects(s.effects, ram);
		}
	}
}

void ApuOutputMixer::renderBlock(AudioControllerState& s, u32 count) {
	i64 sum = 0;
	i64 peak = 0;
	auto slots = s.active & ~s.paused;
	while (slots) {
		const auto slot = std::countr_zero(slots);
		slots &= slots - 1;
		const auto& v = s.voices[slot];
		auto& level = levels[slot];
		voiceLevels(level, v, v.gain);
		auto magnitude = std::max(std::abs(level.left), std::abs(level.right));
		// A ramp may grow or cross zero. The two endpoints bound the
		// entire block because the envelope and pan are constant here.
		if (v.fadeLeft && v.fadeToTarget) {
			VoiceLevels target;
			voiceLevels(target, v, toSignedWord(v.words[v.bank + 18]));
			magnitude = std::max({magnitude, std::abs(target.left), std::abs(target.right)});
		}
		sum += magnitude;
		peak = std::max(peak, magnitude);
	}
	// |x| <= 32768. Dry needs 32768 * sum; a send product before
	// shifting needs at most 8 * peak * 32768. No clipping in either path.
	if (sum < 65536 && peak < 8192) mixBlock<i32>(s, count);
	else mixBlock<i64>(s, count);
}

} // namespace bmsx
