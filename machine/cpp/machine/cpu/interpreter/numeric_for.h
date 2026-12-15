#pragma once

#include "machine/cpu/values/value_slots.h"

namespace bmsx {
bool prepareNumericFor(ValueSpan& registers, int a, const StringPool& strings);

// Unlike a wrapping generic ADD, FORLOOP stops on overflow (BC_IFORL).
inline Value nextNumericFor(ValueSpan r, int a) {
	if (r.tag(a) == ValueTag::Integer) {
		const i32 step = static_cast<i32>(r.payload(a + 2)), limit = static_cast<i32>(r.payload(a + 1));
		const i32 index = static_cast<i32>(r.payload(a));
#if defined(__GNUC__) || defined(__clang__)
		i32 next;
		if (__builtin_add_overflow(index, step, &next)) return valueNil(); // ARM: ADDS/BVS.
#else
		const i64 next = i64(index) + step;
#endif
		if (step > 0 ? next <= limit : next >= limit) return valueInteger(static_cast<i32>(next));
	} else {
		const float step = f32BitsToNumber(r.payload(a + 2)), limit = f32BitsToNumber(r.payload(a + 1));
		const float next = f32BitsToNumber(r.payload(a)) + step;
		if (step > 0 ? next <= limit : next >= limit) return valueFloat(next);
	}
	return valueNil();
}
} // namespace bmsx
