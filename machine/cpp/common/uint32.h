#pragma once
#include "common/types.h"

namespace bmsx {
inline auto multiplyHighU32(u32 lhs, u32 rhs) -> u32 {
	return static_cast<u32>((static_cast<u64>(lhs) * rhs) >> 32u);
}
} // namespace bmsx
