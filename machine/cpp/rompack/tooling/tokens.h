#pragma once

#include "common/primitives.h"
#include <string>
#include <string_view>

namespace bmsx {

struct AssetToken {
	u32 lo = 0;
	u32 hi = 0;
};

inline i32 compareAssetTokens(AssetToken a, AssetToken b) {
	if (a.hi != b.hi) return a.hi < b.hi ? -1 : 1;
	return (a.lo > b.lo) - (a.lo < b.lo);
}

AssetToken hashAssetId(std::string_view id);
std::string tokenKey(u32 lo, u32 hi);
std::string tokenKeyFromId(std::string_view id);

} // namespace bmsx
