#pragma once
#include "common/primitives.h"
#include <algorithm>
#include <array>

namespace bmsx {
inline constexpr i32 BADP_STEP_TABLE[89] = {
	7, 8, 9, 10, 11, 12, 13, 14, 16, 17,
	19, 21, 23, 25, 28, 31, 34, 37, 41, 45,
	50, 55, 60, 66, 73, 80, 88, 97, 107, 118,
	130, 143, 157, 173, 190, 209, 230, 253, 279, 307,
	337, 371, 408, 449, 494, 544, 598, 658, 724, 796,
	876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066,
	2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358,
	5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899,
	15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
};

inline constexpr i32 BADP_INDEX_TABLE[16] = {
	-1, -1, -1, -1, 2, 4, 6, 8,
	-1, -1, -1, -1, 2, 4, 6, 8,
};

// Signed predictor delta in the upper bits, next step index in the low byte.
inline constexpr auto BADP_TRANSITIONS = [] {
	std::array<i32, 89 * 16> table{};
	for (i32 index = 0; index < 89; ++index) {
		const i32 step = BADP_STEP_TABLE[index];
		for (i32 code = 0; code < 16; ++code) {
			i32 delta = (step >> 3) + ((code & 4) ? step : 0)
				+ ((code & 2) ? step >> 1 : 0) + ((code & 1) ? step >> 2 : 0);
			if (code & 8) delta = -delta;
			table[index * 16 + code] = delta * 256 + std::clamp(index + BADP_INDEX_TABLE[code], 0, 88);
		}
	}
	return table;
}();

inline i32 badpPredictor(u32 state) {
	return static_cast<i16>(state);
}

inline u32 stepBadp(u32 state, u32 code) {
	const auto transition = BADP_TRANSITIONS[std::min(88u, (state >> 16) & 255) * 16 + code];
	const auto predictor = std::clamp(badpPredictor(state) + (transition >> 8), -32768, 32767);
	return ((transition & 255) << 16) | static_cast<u16>(predictor);
}
} // namespace bmsx
