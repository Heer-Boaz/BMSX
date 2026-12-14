#pragma once
#include "common/primitives.h"
#include "common/clamp.h"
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

// The low 12 bits address the next 16-code row. The signed delta occupies the high bits.
inline constexpr auto BADP_TRANSITIONS = [] {
	std::array<i32, 89 * 16> table{};
	for (i32 index = 0; index < 89; ++index) {
		const i32 step = BADP_STEP_TABLE[index];
		for (i32 code = 0; code < 16; ++code) {
			i32 delta = (step >> 3) + ((code & 4) ? step : 0)
				+ ((code & 2) ? step >> 1 : 0) + ((code & 1) ? step >> 2 : 0);
			if (code & 8) delta = -delta;
			table[index * 16 + code] = delta * 4096 + 16 * std::clamp(index + BADP_INDEX_TABLE[code], 0, 88);
		}
	}
	return table;
}();

inline i32 badpPredictor(u32 state) {
	return static_cast<i16>(state);
}

// Keep the index and predictor live between successive codes. The register
// index byte only enters the step table when loading the stream state.
struct BadpDecoder {
	i32 predictor;
	u32 row;

	void load(u32 state) {
		predictor = badpPredictor(state);
		row = 16 * std::min(88u, (state >> 16) & 255);
	}

	void advance(u32 code) {
		const auto transition = BADP_TRANSITIONS[row + code];
		predictor = saturateI16(predictor + (transition >> 12));
		row = transition & 0x7f0;
	}

	void decodeBytes(const u8* data, u32 start, u32 end) {
		const auto* p = data + start;
		const auto* limit = data + end;
		while (p != limit) {
			const auto byte = *p++;
			advance(byte >> 4);
			advance(byte & 15);
		}
	}

	i32 neighbour(u32 code) const {
		return saturateI16(predictor + (BADP_TRANSITIONS[row + code] >> 12));
	}

	u32 state() const { return (row << 12) | static_cast<u16>(predictor); }
};

inline u32 stepBadp(u32 state, u32 code) {
	BadpDecoder decoder;
	decoder.load(state);
	decoder.advance(code);
	return decoder.state();
}
} // namespace bmsx
