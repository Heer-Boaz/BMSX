#pragma once

#include "machine/devices/audio/save_state.h"
#include "spec/audio/apu.h"
#include "common/badp_decoder.h"
#include "machine/memory/memory.h"
#include "machine/common/numeric.h"
#include "common/endian.h"
#include <algorithm>
#include <cstdlib>

namespace bmsx {

// Derived on binding, never serialized.
struct ApuSource {
	Span<const u8> view;
	i64 stepQ16 = 0;
	i32 stepRest = 0;
	u32 offset = 0, mask = 0, address = 0, format = 0;
	bool badp = false, rom = false;
};

struct ApuMix {
	i64 dry[2]{}, a[2]{}, b[2]{};
};

inline void configureRate(const ApuVoiceState& v, ApuSource& source) {
	const auto rate = source.badp ? std::max(0, v.step) : v.step;
	const auto hz = v.words[v.bank + 19];
	const auto product = i64(rate) * hz;
	source.stepQ16 = product / APU_SAMPLE_RATE_HZ;
	source.stepRest = product % APU_SAMPLE_RATE_HZ;
	if (source.badp && source.stepQ16 >= APU_BADP_MAX_STEP_Q16) {
		source.stepQ16 = APU_BADP_MAX_STEP_Q16;
		source.stepRest = 0;
	}
}

inline void seekVoice(ApuVoiceState& v) {
	v.position = i64(v.words[v.bank + 2]) * 65536 + (v.words[v.bank + 21] & 4095) * 16;
	v.remainder = 0;
	v.reflected = 0;
	v.nextCode = v.words[v.bank + 2];
	v.decoder = v.words[v.bank + 24];
}

inline bool bindSource(Memory& memory, const u8* ram, ApuVoiceState& v, ApuSource& source, bool restore) {
	const auto control = v.words[v.bank + 0];
	const auto ext = v.words[v.bank + 23];
	const auto badp = (ext & 128) != 0;
	const auto format = (control >> 25) & 3;
	const auto rom = (control & 0x1000000) != 0;
	const auto address = (control & 0xffffff) | ((ext & 31) << 24) | ((ext & 256) << 21);
	const auto base = address & (badp ? ~15 : (format == 1 ? ~1 : -1));
	if (!restore && badp && (!source.badp || source.address != base || source.rom != rom)) seekVoice(v);
	source.address = base;
	source.badp = badp;
	source.rom = rom;
	source.format = format;
	configureRate(v, source);
	if (!badp && format == 2) return true;
	if (!rom) {
		source.view.data_ = ram;
		source.offset = base & APU_SAMPLE_RAM_ADDRESS_MASK;
		source.mask = APU_SAMPLE_RAM_ADDRESS_MASK;
		return true;
	}
	const auto frames = i64(v.words[v.bank + 1]);
	const auto bytes = badp ? ((frames + 1) / 2) : frames * (format == 1 ? 2 : 1);
	if (bytes > 0xffffffffu || !memory.bindRomByteView(base, bytes, source.view)) return false;
	source.offset = 0;
	source.mask = 0xffffffffu;
	return true;
}

inline u32 readCode(const ApuSource& source, u32 frame) {
	const auto offset = (source.offset + (frame >> 1)) & source.mask;
	const auto byte = source.view.data_[offset];
	return (frame & 1) ? byte & 15 : byte >> 4;
}

inline void decodeThrough(BadpDecoder& decoder, const ApuSource& src, u32& next, u32 frame) {
	if (next > frame) return;
	if (next & 1) decoder.advance(readCode(src, next++));
	// Consume complete bytes directly up to the tap or local RAM wrap.
	while (next < frame) {
		const auto offset = (src.offset + (next >> 1)) & src.mask;
		const auto bytes = 1 + std::min((frame - next - 1) >> 1, src.mask - offset);
		decoder.decodeBytes(src.view.data_, offset, offset + bytes);
		next += bytes * 2;
	}
	if (next == frame) decoder.advance(readCode(src, next++));
}

inline i32 interpolateVoice(i32 x, i32 y, i32 f) {
	// The weights sum to 65536, so even -32768 at both taps fits s32.
	return (x * (65536 - f) + y * f) >> 16;
}

inline i32 pcmTap(const ApuSource& source, u32 frame, u32 format) {
	if (format == 1) {
		const auto offset = (source.offset + frame * 2) & source.mask;
		return readI16LE(source.view.data_ + offset);
	}
	const auto byte = source.view.data_[(source.offset + frame) & source.mask];
	return ((byte ^ (format == 3 ? 128 : 0)) - 128) * 256;
}

inline void publishVoice(ApuVoiceState& v) {
	v.publishedPos = u32(v.position >> 16);
	v.publishedFrac = v.position & 65535;
	v.publishedStep = v.step;
	v.publishedEnv = v.level | (v.stage << 24) | (v.reflected << 27);
}

inline i64 loopStart(const ApuVoiceState& v, const ApuSource& source) {
	return i64(v.words[v.bank + 3]) * 65536 + (source.badp ? 0 : ((v.words[v.bank + 21] >> 16) & 4095) * 16);
}

inline i64 loopEnd(const ApuVoiceState& v, const ApuSource& source) {
	return i64(v.words[v.bank + 4]) * 65536 + (source.badp ? 0 : (v.words[v.bank + 22] & 4095) * 16);
}

inline i32 sampleVoice(ApuVoiceState& v, const ApuSource& source, i64 low, i64 high, bool wrap) {
	const auto f = u32(v.position) & 65535;
	if (!source.badp && source.format == 2) return f < (v.words[v.bank + 16] >> 16) * 16 ? 32767 : -32768;
	const auto i = u32(v.position >> 16);
	const auto seam = wrap && low < i64(v.words[v.bank + 1]) * 65536 && (source.badp || (v.words[v.bank + 23] & 32) != 0) && v.position - f + 65536 >= high
		&& (source.badp || v.position < high);
	const auto j = seam ? u32(low >> 16) : (i + 1 < v.words[v.bank + 1] ? i + 1 : i);
	i32 x = 0;
	i32 y = 0;
	if (source.badp) {
		BadpDecoder decoder;
		decoder.load(v.decoder);
		decodeThrough(decoder, source, v.nextCode, i);
		v.decoder = decoder.state();
		x = decoder.predictor;
		if (f == 0 || (!seam && i == j)) return x;
		y = badpPredictor(stepBadp(seam ? v.words[v.bank + 25] : v.decoder, readCode(source, j)));
	} else {
		x = pcmTap(source, i, source.format);
		if (f == 0 || i == j) return x;
		y = pcmTap(source, j, source.format);
	}
	return interpolateVoice(x, y, f);
}

// FADE stops at zero. RAMP holds GAIN_TARGET, including a silent target.
inline void configureFade(ApuVoiceState& v, u32 length, bool toTarget) {
	v.fadeLeft = length;
	v.fadeLength = length;
	v.fadeToTarget = toTarget;
	const auto target = toTarget ? toSignedWord(v.words[v.bank + 18]) : 0;
	if (length == 0) {
		v.gain = target;
		return;
	}
	// Divide only on setup. For a falling ramp, split the negative
	// distance into a floor step and a nonnegative remainder too.
	const auto falling = target < v.gain;
	const auto distance = u32(std::abs(i64(target) - v.gain));
	const auto step = distance / length;
	const auto rest = distance % length;
	v.fadeStep = falling ? -step - (rest != 0) : step;
	v.fadeRest = falling && rest ? length - rest : rest;
	// Round towards the target: complementary ramps sum to unity.
	v.fadeError = falling ? 0 : length - 1;
}

inline void advanceEnvelope(ApuVoiceState& v) {
	if (v.stage == 3) return;
	const auto attack = v.stage == 1;
	const auto decay = v.stage == 2;
	const auto code = attack ? v.words[v.bank + 12] & 65535 : (decay ? v.words[v.bank + 12] : v.words[v.bank + 13]) >> 16;
	const auto amount = code == 0 ? 8388608 : (code & 4095) << (code >> 12);
	const auto target = attack ? 8388608 : (decay ? std::min<i64>(v.words[v.bank + 13] & 65535, 32768) * 256 : 0);
	v.level = v.level < target ? std::min<i64>(target, v.level + amount) : std::max<i64>(target, i64(v.level) - amount);
	if (v.level == target) v.stage = v.stage == 4 ? 0 : v.stage + 1;
}

inline bool advanceGain(ApuVoiceState& v) {
	if (!v.fadeLeft) return true;
	const auto error = i64(v.fadeError) + v.fadeRest;
	const auto carry = error >= v.fadeLength;
	v.fadeError = carry ? error - v.fadeLength : error;
	v.gain = toSignedWord(v.gain + v.fadeStep + carry);
	return --v.fadeLeft != 0 || v.fadeToTarget;
}

inline bool advanceCursor(ApuVoiceState& v, ApuSource& source, i64 low, i64 high, bool wrap, bool ping) {
	i64 step = source.stepQ16;
	v.remainder += source.stepRest;
	if (v.remainder >= i32(APU_SAMPLE_RATE_HZ)) {
		v.remainder -= i32(APU_SAMPLE_RATE_HZ);
		++step;
	} else if (v.remainder <= -i32(APU_SAMPLE_RATE_HZ)) {
		v.remainder += i32(APU_SAMPLE_RATE_HZ);
		--step;
	}
	const auto slew = v.words[v.bank + 8] & 65535;
	if (slew != 0 && v.step != toSignedWord(v.words[v.bank + 7])) {
		v.step += std::clamp<i64>(i64(toSignedWord(v.words[v.bank + 7])) - v.step, -i64(slew), i64(slew));
		configureRate(v, source);
	}
	if (step == 0) return false;
	const auto from = v.position;
	if (v.reflected) step = -step;
	const auto forward = step > 0;
	const auto next = from + step;
	const auto end = source.badp && from >= high ? from - from % 65536 + 65536 : high;
	const auto mark = i64(v.words[v.bank + 5]) * 65536 + ((v.words[v.bank + 22] >> 16) & 4095) * 16;
	bool hit = forward ? from < mark && mark <= next : next <= mark && mark < from;
	const auto distance = high - low;
	if (wrap && (forward ? next >= end : next < low)) {
		const auto over = forward ? next - end : low - next;
		const auto residue = over % distance;
		v.position = forward || residue == 0 ? low + residue : high - residue;
		hit = (forward ? from < mark && mark < end : low <= mark && mark < from)
			|| (low <= mark && mark < high && (over >= distance || (forward ? mark <= v.position : mark >= v.position)));
		if (source.badp) {
			v.nextCode = (low / 65536);
			v.decoder = v.words[v.bank + 25];
		}
	} else if (ping && (forward ? next > high : next < low)) {
		const auto over = forward ? next - high : low - next;
		const auto residue = 1 + (over - 1) % distance;
		const auto even = (((over - residue) / distance) & 1) == 0;
		v.position = forward == even ? high - residue : low + residue;
		if (even) v.reflected ^= 1;
		hit = (forward ? from < mark && mark <= high : low <= mark && mark < from)
			|| (low <= mark && mark <= high && (over >= distance || (forward ? mark >= v.position : mark <= v.position)));
	} else {
		v.position = next;
	}
	return hit && (v.words[v.bank + 23] & 64) != 0;
}

inline void filterVoice(ApuVoiceState& v, i32* samples, u32 count) {
	const auto* w = v.words.data() + v.bank;
	const auto b0 = lowSignedHalfword(w[14]), b1 = highSignedHalfword(w[14]);
	const auto b2 = lowSignedHalfword(w[15]), a1 = highSignedHalfword(w[15]), a2 = lowSignedHalfword(w[16]);
	auto z1 = v.z1, z2 = v.z2;
	for (u32 n = 0; n < count; ++n) {
		const auto x = samples[n];
		const i32 y = (i64(x * b0) + z1) >> 14;
		// The feedback registers wrap, but y is not clipped until the output.
		z1 = toSignedWord(u32(x * b1) - u32(a1) * u32(y) + u32(z2));
		z2 = toSignedWord(u32(x * b2) - u32(a2) * u32(y));
		samples[n] = saturateI16(y);
	}
	v.z1 = z1;
	v.z2 = z2;
}

struct VoiceLevels {
	i64 left, right;
	i32 a, b;
};

inline void voiceLevels(VoiceLevels& levels, const ApuVoiceState& v, i32 rawGain) {
	const auto* w = v.words.data() + v.bank;
	const auto gain = (i64(rawGain) * (v.level >> 8)) >> 15;
	levels.left = (gain * lowSignedHalfword(w[10])) >> 14;
	levels.right = (gain * highSignedHalfword(w[10])) >> 14;
	levels.a = lowSignedHalfword(w[11]);
	levels.b = highSignedHalfword(w[11]);
}

template<class T>
inline void addVoice(const VoiceLevels& levels, T* out, T* sendA, T* sendB, u32 k, i32 x, bool dry, bool sends) {
	const auto l = x * T(levels.left);
	const auto r = x * T(levels.right);
	if (dry) {
		out[k] += l;
		out[k + 1] += r;
	}
	if (sends) {
		sendA[k] += ((l >> 12) * levels.a) >> 14;
		sendA[k + 1] += ((r >> 12) * levels.a) >> 14;
		sendB[k] += ((l >> 12) * levels.b) >> 14;
		sendB[k + 1] += ((r >> 12) * levels.b) >> 14;
	}
}

inline void renderVoice(AudioControllerState& s, ApuVoiceState& v, ApuSource& source, u32 bit, ApuMix& mix) {
	const auto limit = i64(v.words[v.bank + 1]) * 65536;
	if (v.position < 0 || v.position >= limit) {
		s.ended |= bit;
		return;
	}
	const auto low = loopStart(v, source);
	const auto high = loopEnd(v, source);
	const auto mode = low < high && !v.exitLoop ? (v.words[v.bank + 0] >> 27) & 3 : 0;
	const auto wrap = mode == 1;
	i32 x = sampleVoice(v, source, low, high, wrap);
	const auto* w = v.words.data() + v.bank;
	if (w[0] & 0x40000000) filterVoice(v, &x, 1);
	advanceEnvelope(v);
	VoiceLevels levels;
	voiceLevels(levels, v, v.gain);
	addVoice(levels, mix.dry, mix.a, mix.b, 0, x, w[0] >> 31, w[11] != 0);
	if (advanceCursor(v, source, low, high, wrap, mode == 2 && !source.badp)) s.marked |= bit;
	if (!advanceGain(v) || v.stage == 0 || v.position < 0 || v.position >= limit) s.ended |= bit;
}

} // namespace bmsx
