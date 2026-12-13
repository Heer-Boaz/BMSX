#pragma once

#include <bit>
#include "common/compiler.h"
#include "common/endian.h"

namespace bmsx::LuaRandom {

// PUC Lua 5.5 lmathlib.c:nextrand/setseed. Four little-endian lanes in
// firmware RAM. A round never calls guest code or allocates.
constexpr unsigned stateBytes = 32;
struct State {
	u64 a, b, c, d;
	void advance() {
		c ^= a; d ^= b; a ^= d;
		const u64 shifted = b << 17;
		b ^= c; c ^= shifted; d = std::rotl(d, 45);
	}
	void store(u8* p) const {
		writeLE64(p, a); writeLE64(p + 8, b); writeLE64(p + 16, c); writeLE64(p + 24, d);
	}
};

inline u64 draw(u8* p) {
	State s{readLE64(p), readLE64(p + 8), readLE64(p + 16), readLE64(p + 24)};
	const u64 bits = std::rotl(s.b * 5, 7) * 9;
	s.advance(); s.store(p);
	return bits;
}

// Keep the infrequent sixteen-round warmup out of the bytecode CALL dispatcher.
BMSX_NOINLINE inline void seed(u8* p, u32 x, u32 y) {
	State s{x, 0xff, y, 0};
	for (int i = 0; i < 16; ++i) s.advance();
	s.store(p);
}

}
