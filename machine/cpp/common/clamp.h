/*
 * clamp.h - Clamp utility
 */

#ifndef BMSX_CLAMP_H
#define BMSX_CLAMP_H

#include <algorithm>
#include "common/types.h"
#if defined(__ARM_FEATURE_SAT)
#include <arm_acle.h>
#endif

namespace bmsx {

inline i32 saturateI16(i32 value) {
#if defined(__ARM_FEATURE_SAT)
	return __ssat(value, 16);
#else
	return std::clamp(value, -32768, 32767);
#endif
}

// start numeric-sanitization-acceptable -- clamp implementation is the primitive that owns this bounds operation.
template<typename T>
constexpr T clamp(T value, T min, T max) {
	return std::max(min, std::min(value, max));
}
// end numeric-sanitization-acceptable

} // namespace bmsx

#endif // BMSX_CLAMP_H
