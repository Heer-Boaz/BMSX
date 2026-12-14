#pragma once

#include "machine/devices/audio/save_state.h"
#include "machine/devices/audio/playback.h"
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
	ApuPhaseStep phase;
	u32 offset = 0, mask = 0, address = 0, format = 0;
	bool badp = false, rom = false;
};

struct ApuMix {
	i64 dryL = 0, dryR = 0, sendAL = 0, sendAR = 0, sendBL = 0, sendBR = 0;
};

inline void configureRate(const ApuVoiceState& v, ApuSource& source) {
	const auto rate = source.badp ? std::max<i64>(0, v.step) : v.step;
	resolveApuPhaseStep(source.phase, rate, v.words[v.bank + 19]);
	if (source.badp && source.phase.wholeQ16 >= 2097152) {
		source.phase.wholeQ16 = 2097152;
		source.phase.remainder = 0;
	}
}

inline void seekVoice(ApuVoiceState& v) {
	v.position = i64(v.words[v.bank + 2]) * 65536 + (v.words[v.bank + 21] & 4095) * 16;
	v.remainder = 0;
	v.reflected = 0;
	v.nextCode = v.words[v.bank + 2];
	v.decoder = v.words[v.bank + 24];
}

inline bool bindSource(Memory& memory, const u8* ram, u32 slot, ApuVoiceState& v, ApuSource& source, bool restore) {
	const auto control = v.words[v.bank + 0];
	const auto ext = v.words[v.bank + 23];
	const auto badp = (slot & 3) == 0 && (ext & 128) != 0;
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
		source.offset = base & 0xfffff;
		source.mask = 0xfffff;
		return true;
	}
	const auto frames = i64(v.words[v.bank + 1]);
	const auto bytes = badp ? ((frames + 1) / 2) : frames * (format == 1 ? 2 : 1);
	if (bytes > 0xffffffffu || !memory.bindRomByteView(base, bytes, source.view)) return false;
	source.offset = 0;
	source.mask = 0xffffffffu;
	return true;
}

inline u32 readCode(const ApuSource& source, u32 frame, u32 state) {
	const auto offset = (source.offset + (frame >> 1)) & source.mask;
	const auto byte = source.view.data_[offset];
	return stepBadp(state, (frame & 1) ? byte & 15 : byte >> 4);
}

inline i32 pcmTap(const ApuSource& source, u32 frame) {
	if (source.format == 1) {
		const auto offset = (source.offset + frame * 2) & source.mask;
		return readI16LE(source.view.data_ + offset);
	}
	const auto byte = source.view.data_[(source.offset + frame) & source.mask];
	return ((byte ^ (source.format == 3 ? 128 : 0)) - 128) * 256;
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
		while (v.nextCode <= i) {
			v.decoder = readCode(source, v.nextCode, v.decoder);
			++v.nextCode;
		}
		x = badpPredictor(v.decoder);
		if (f == 0 || (!seam && i == j)) return x;
		y = badpPredictor(readCode(source, j, seam ? v.words[v.bank + 25] : v.decoder));
	} else {
		x = pcmTap(source, i);
		if (f == 0 || i == j) return x;
		y = pcmTap(source, j);
	}
	return x + shiftRightSigned(i64(y - x) * f, 16);
}

inline void configureFade(ApuVoiceState& v, u32 length) {
	v.fadeLeft = length;
	v.fadeLength = length;
	if (length != 0) {
		v.fadeStep = (i64(v.gain) / length);
		v.fadeRest = i64(v.gain) % length;
		v.fadeError = length - 1;
	}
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
	if (v.fadeLeft != 0) {
		if (--v.fadeLeft == 0) return false;
		const auto error = i64(v.fadeError) + std::abs(i64(v.fadeRest));
		const auto carry = error >= v.fadeLength;
		v.fadeError = carry ? error - v.fadeLength : error;
		v.gain = wrapI32(i64(v.gain) - v.fadeStep - (carry ? (v.fadeRest < 0 ? -1 : 1) : 0));
	} else {
		const auto slew = v.words[v.bank + 8] >> 16;
		if (slew != 0) v.gain += std::clamp<i64>(i64(toSignedWord(v.words[v.bank + 18])) - v.gain, -i64(slew), i64(slew));
	}
	return true;
}

inline bool advanceCursor(ApuVoiceState& v, ApuSource& source, i64 low, i64 high, bool wrap, bool ping) {
	i64 step = source.phase.wholeQ16;
	v.remainder += source.phase.remainder;
	if (v.remainder >= 44100) {
		v.remainder -= 44100;
		++step;
	} else if (v.remainder <= -44100) {
		v.remainder += 44100;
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

inline void renderVoice(AudioControllerState& s, ApuVoiceState& v, ApuSource& source, u32 bit, ApuMix& mix) {
	const auto limit = i64(v.words[v.bank + 1]) * 65536;
	if (v.position < 0 || v.position >= limit) {
		s.ended |= bit;
		return;
	}
	const auto low = i64(v.words[v.bank + 3]) * 65536 + (source.badp ? 0 : ((v.words[v.bank + 21] >> 16) & 4095) * 16);
	const auto high = i64(v.words[v.bank + 4]) * 65536 + (source.badp ? 0 : ((v.words[v.bank + 22]) & 4095) * 16);
	const auto mode = low < high && !v.exitLoop ? (v.words[v.bank + 0] >> 27) & 3 : 0;
	const auto wrap = mode == 1;
	i32 x = sampleVoice(v, source, low, high, wrap);
	if (v.words[v.bank + 0] & 0x40000000) {
		const auto y = shiftRightSigned(i64(x) * lowSignedHalfword(v.words[v.bank + 14]) + v.z1, 14);
		v.z1 = wrapI32(highSignedHalfword(v.words[v.bank + 14]) * x - highSignedHalfword(v.words[v.bank + 15]) * y + v.z2);
		v.z2 = wrapI32(lowSignedHalfword(v.words[v.bank + 15]) * x - lowSignedHalfword(v.words[v.bank + 16]) * y);
		x = std::clamp<i64>(y, -32768, 32767);
	}
	advanceEnvelope(v);
	const auto gain = shiftRightSigned(i64(v.gain) * (v.level >> 8), 15);
	const auto left = x * shiftRightSigned(gain * lowSignedHalfword(v.words[v.bank + 10]), 14);
	const auto right = x * shiftRightSigned(gain * highSignedHalfword(v.words[v.bank + 10]), 14);
	if (v.words[v.bank + 0] & 0x80000000u) {
		mix.dryL += left;
		mix.dryR += right;
	}
	if (v.words[v.bank + 11] != 0) {
		const auto a = lowSignedHalfword(v.words[v.bank + 11]);
		const auto b = highSignedHalfword(v.words[v.bank + 11]);
		const auto l = shiftRightSigned(left, 12);
		const auto r = shiftRightSigned(right, 12);
		mix.sendAL += shiftRightSigned(l * a, 14);
		mix.sendAR += shiftRightSigned(r * a, 14);
		mix.sendBL += shiftRightSigned(l * b, 14);
		mix.sendBR += shiftRightSigned(r * b, 14);
	}
	if (advanceCursor(v, source, low, high, wrap, mode == 2 && !source.badp)) s.marked |= bit;
	if (!advanceGain(v) || v.stage == 0 || v.position < 0 || v.position >= limit) s.ended |= bit;
}

} // namespace bmsx
