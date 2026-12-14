#include "machine/devices/audio/output.h"
#include "machine/devices/audio/effects.h"
#if defined(__ARM_NEON)
#include <arm_neon.h>
#endif

namespace bmsx {

// Stop before a command, interrupt, changing parameter or tap crossing.
// The edge datapath handles the boundary itself, including the loop neighbour.
u32 ApuOutputMixer::steadyFrames(const AudioControllerState& s, i64 frames) const {
	i64 count = std::min<i64>(frames, blockSize);
	const auto now = u32(s.sampleSequence);
	if (s.music.count) count = std::min<i64>(count, toSignedWord(s.musicWords[3 * s.music.head] - now));
	if (s.live.count) count = std::min<i64>(count, toSignedWord(s.liveWords[3 * s.live.head] - now));
	if (s.alarmArmed) count = std::min<i64>(count, toSignedWord(s.registers[12] - now));
	if (count < 2) return 1;
	auto active = s.active & ~s.paused;
	while (active) {
		const auto slot = std::countr_zero(active);
		active &= active - 1;
		const auto& v = s.voices[slot];
		const auto& src = sources[slot];
		const auto* w = v.words.data() + v.bank;
		if (v.stage != 3 || v.reflected || v.position < 0 || src.phase.wholeQ16 < 0
			|| src.phase.remainder < 0 || (w[23] & 64) || (!src.rom && (s.effects.registers[16] & 3))
			|| ((w[8] & 65535) && v.step != toSignedWord(w[7]))) return 1;
		if (v.fadeLeft) {
			// Leave the final contribution and END to the edge datapath.
			count = std::min<i64>(count, v.fadeLeft - 1);
			if (count < 2) return 1;
		} else if ((w[8] >> 16) && v.gain != toSignedWord(w[18])) return 1;
		auto end = i64(w[1]) << 16;
		const auto mode = (w[0] >> 27) & 3;
		if (!v.exitLoop && (mode == 1 || mode == 2)) {
			const auto high = (i64(w[4]) << 16) + (src.badp ? 0 : (w[22] & 4095) * 16);
			end = std::min(end, high);
		}
		const auto room = std::min<i64>(end - v.position - 65536, 0xffff0000u);
		if (room <= 0) return 1;
		const auto stride = src.phase.wholeQ16 + (src.phase.remainder != 0);
		if (count * stride > room) {
			count = room / stride;
			if (count < 2) return 1;
		}
	}
	return u32(count);
}

namespace {

// Decode the right tap once for all output frames in this interval. If
// the block reaches that tap, it becomes the next left tap. Only the final
// neighbour is speculative: the next block can observe a RAM write or SEEK.
void readBadp(ApuVoiceState& v, const ApuSource& src, i32* samples, u32 count) {
	const auto origin = u32(v.position >> 16);
	u32 pos = u32(v.position) & 65535;
	const auto step = u32(src.phase.wholeQ16);
	const auto rest = src.phase.remainder;
	auto carry = v.remainder;
	const auto last = pos + step * (count - 1) + (carry + rest * i32(count - 1)) / 44100;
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
			if (carry >= 44100) {
				carry -= 44100;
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

template<int format, bool direct = false>
void readSpan(ApuVoiceState& v, const ApuSource& src, i32* samples, u32 count) {
	// The span covers at most 65535 whole source frames, regardless of
	// the absolute ROM position. Only its origin needs the full 32.16 cursor.
	const auto origin = u32(v.position >> 16);
	u32 pos = u32(v.position) & 65535;
	u32 last = pos;
	const auto step = u32(src.phase.wholeQ16);
	const auto rest = src.phase.remainder;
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
		if (carry >= 44100) {
			carry -= 44100;
			++pos;
		}
	}
	// The last sample is computed but not published until the next edge.
	v.publishedPos = origin + (last >> 16);
	v.publishedFrac = last & 65535;
	v.position = (i64(origin) << 16) + pos;
	v.remainder = carry;
}

void readVoice(ApuVoiceState& v, const ApuSource& src, i32* samples, u32 count) {
	switch (src.badp ? 4 : src.format) {
		case 0: readSpan<0>(v, src, samples, count); break;
		case 1:
			if (src.rom) readSpan<1, true>(v, src, samples, count);
			else readSpan<1>(v, src, samples, count);
			break;
		case 2: readSpan<2>(v, src, samples, count); break;
		case 3: readSpan<3>(v, src, samples, count); break;
		case 4: readBadp(v, src, samples, count); break;
	}
	const auto* w = v.words.data() + v.bank;
	if (w[0] & 0x40000000) filterVoice(v, samples, count);
}

// Channel buffer and independent, interleaved stereo accumulators as in
// PCSX-ReARMed dfsound. Keep dry in Q12 and round each send separately.
template<class T>
void mixChannel(ApuVoiceState& v, VoiceLevels& levels, const i32* samples, u32 count,
	T* out, T* sendA, T* sendB, bool dry, bool sends) {
	if (v.fadeLeft) {
		// Magnitude only decreases, so the initial accumulator bound holds.
		for (u32 n = 0; n < count; ++n) {
			if (n) voiceLevels(levels, v);
			addVoice(levels, out, sendA, sendB, 2 * n, samples[n], dry, sends);
			advanceGain(v);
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
void ApuOutputMixer::renderBlock(AudioControllerState& s, u32 count) {
	std::array<i32, blockSize> samples;
	alignas(16) T dry[2 * blockSize], a[2 * blockSize], b[2 * blockSize];
	std::fill_n(dry, 2 * count, T{});
	std::fill_n(a, 2 * count, T{});
	std::fill_n(b, 2 * count, T{});
	auto active = s.active & ~s.paused;
#if defined(BMSX_DIAGNOSTIC_APU)
	timing.frames += count;
#endif
	while (active) {
		const auto slot = std::countr_zero(active);
		active &= active - 1;
		const auto& src = sources[slot];
		auto& v = s.voices[slot];
#if defined(BMSX_DIAGNOSTIC_APU)
		DiagnosticAudioBlock timer(src.badp ? timing.badpVoiceNs : timing.otherVoiceNs);
		timing.voiceFrames += count;
		timing.channelFrames += count;
		if (src.badp) timing.badpVoiceFrames += count;
		if (v.words[v.bank] & 0x40000000) timing.filteredVoiceFrames += count;
#endif
		readVoice(v, src, samples.data(), count);
		const auto* w = v.words.data() + v.bank;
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
	s.raised = s.newEnd = s.newMark = 0;
}

template void ApuOutputMixer::renderBlock<i32>(AudioControllerState&, u32);
template void ApuOutputMixer::renderBlock<i64>(AudioControllerState&, u32);

} // namespace bmsx
