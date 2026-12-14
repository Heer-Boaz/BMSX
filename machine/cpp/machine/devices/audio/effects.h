#pragma once
#include "machine/devices/audio/save_state.h"
#include "machine/common/numeric.h"
#include "common/endian.h"
#include <algorithm>

namespace bmsx {

inline void writeTap(u8* ram, u32 offset, i32 value) {
	writeLE16(ram + offset, std::clamp(value, -32768, 32767));
}

inline i32 delayTap(const u8* ram, u32 base, u32 head, u32 delay) {
	const auto index = head - (delay >> 10);
	const auto first = readI16LE(ram + base + (index & 16383) * 2);
	const auto second = readI16LE(ram + base + ((index - 1) & 16383) * 2);
	return first + (((second - first) * i32(delay & 1023)) >> 10);
}

// Both networks read the previous frame. Only publication drives the RAM write port.
inline u32 renderEffects(ApuEffectsState& s, const u8* ram, i64 dryL, i64 dryR,
	i64 sendAL, i64 sendAR, i64 sendBL, i64 sendBR) {
	const auto& g = s.registers;
	const auto run = g[16];
	i32 aL = 0;
	i32 aR = 0;
	i32 rL = 0;
	i32 rR = 0;
	if (run & 1) {
		const auto phase = s.phase;
		const auto triangle = 2 * std::min<i64>(phase, 65535 - phase) - 32768;
		const auto mod = (triangle * (g[7] >> 16)) >> 15;
		s.phase = (phase + g[7]) & 65535;
		aL = delayTap(ram, 0xe0000, s.headA, (g[5] + mod) & 0xffffff);
		aR = delayTap(ram, 0xe8000, s.headA, (g[6] - mod) & 0xffffff);
		const auto feedback = lowSignedHalfword(g[3]);
		const auto cross = highSignedHalfword(g[3]);
		s.writes[0] = std::clamp<i64>(sendAL, -8388608, 8388607) + ((aL * feedback) >> 14) + ((aR * cross) >> 14);
		s.writes[1] = std::clamp<i64>(sendAR, -8388608, 8388607) + ((aR * feedback) >> 14) + ((aL * cross) >> 14);
	}
	if (run & 2) {
		const auto h = s.headB;
		const auto feed = lowSignedHalfword(g[4]);
		const auto ap = highSignedHalfword(g[4]);
		for (u32 c = 0; c < 2; ++c) {
			const auto input = c == 0 ? sendBL : sendBR;
			const auto u = std::clamp<i64>(std::clamp<i64>(input, -8388608, 8388607) + (((c == 0 ? aL : aR) * feed) >> 14), -8388608, 8388607);
			const auto b = std::clamp<i64>(shiftRightSigned(u * lowSignedHalfword(g[15]), 14)
				+ shiftRightSigned(i64(s.previous[c]) * highSignedHalfword(g[15]), 14), -8388608, 8388607);
			s.previous[c] = u;
			i32 sum = 0;
			for (u32 i = c; i < 4; i += 2) {
				const auto shift = c * 16;
				const auto delay = g[8 + (i >> 1)] >> shift;
				const auto k = readI16LE(ram + 0xf0000 + i * 8192 + ((h - delay) & 4095) * 2);
				const auto damp = lowSignedHalfword(g[13 + (i >> 1)] >> shift);
				const auto feedback = lowSignedHalfword(g[11 + (i >> 1)] >> shift);
				const auto z = s.damped[i];
				s.damped[i] = std::clamp<i64>(z + ((damp * (k - z)) >> 14), -32768, 32767);
				s.writes[2 + i] = b + ((feedback * s.damped[i]) >> 14);
				sum += k;
			}
			const auto w = sum >> 1;
			const auto t = readI16LE(ram + 0xf8000 + c * 16384 + ((h - (g[10] >> (c * 16))) & 8191) * 2);
			const auto r = t - ((ap * w) >> 14);
			s.writes[6 + c] = w + shiftRightSigned(i64(ap) * r, 14);
			if (c == 0) rL = r;
			else rR = r;
		}
	}
	const auto mixL = std::clamp<i64>(shiftRightSigned(dryL, 12) + ((aL * lowSignedHalfword(g[1])) >> 14)
		+ shiftRightSigned(i64(rL) * lowSignedHalfword(g[2]), 14), -8388608, 8388607);
	const auto mixR = std::clamp<i64>(shiftRightSigned(dryR, 12) + ((aR * highSignedHalfword(g[1])) >> 14)
		+ shiftRightSigned(i64(rR) * highSignedHalfword(g[2]), 14), -8388608, 8388607);
	const auto left = std::clamp<i64>(shiftRightSigned(mixL * lowSignedHalfword(g[0]), 14), -32768, 32767);
	const auto right = std::clamp<i64>(shiftRightSigned(mixR * highSignedHalfword(g[0]), 14), -32768, 32767);
	return (left & 65535) | ((right & 65535) << 16);
}

inline void publishEffects(ApuEffectsState& s, u8* ram) {
	if (s.registers[16] & 1) {
		const auto offset = (s.headA & 16383) * 2;
		writeTap(ram, 0xe0000 + offset, s.writes[0]);
		writeTap(ram, 0xe8000 + offset, s.writes[1]);
		s.headA = (s.headA + 1) & 65535;
	}
	if (s.registers[16] & 2) {
		for (u32 i = 0; i < 4; ++i) {
			writeTap(ram, 0xf0000 + i * 8192 + (s.headB & 4095) * 2, s.writes[2 + i]);
		}
		const auto offset = (s.headB & 8191) * 2;
		writeTap(ram, 0xf8000 + offset, s.writes[6]);
		writeTap(ram, 0xfc000 + offset, s.writes[7]);
		s.headB = (s.headB + 1) & 65535;
	}
}

} // namespace bmsx
