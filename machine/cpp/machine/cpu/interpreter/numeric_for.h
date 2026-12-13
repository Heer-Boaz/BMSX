#pragma once

#include <cmath>
#include "machine/cpu/errors.h"
#include "machine/cpu/values/numeral.h"
#include "machine/cpu/values/value_slots.h"
#include "spec/blua32/cop0.h"

namespace bmsx {
inline Value forNumber(Value v, const StringPool& strings) {
	if (valueIsString(v)) v = scanNumeral(strings.bytes(asStringId(v)));
	if (!valueIsNumber(v)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	return v;
}

// Preserve the actual limit for the recorder. Unlike a wrapping generic ADD,
// FORLOOP terminates at the integer boundary (LuaJIT vm_arm.dasc BC_IFORL).
inline bool prepareNumericFor(ValueSpan r, int a, const StringPool& strings) {
	const Value init = r.get(a), bound = r.get(a + 1), stride = r.get(a + 2);
	if (valueIsInteger(init) && valueIsInteger(stride)) {
		const i32 i = asInteger(init), step = asInteger(stride);
		if (!step) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		if (valueIsInteger(bound)) return step > 0 ? i <= asInteger(bound) : i >= asInteger(bound);
		const Value numeric = forNumber(bound, strings);
		i32 limit;
		if (valueIsInteger(numeric)) limit = asInteger(numeric);
		else {
			const float f = asFloat(numeric);
			if (f >= -0x1p31f && f < 0x1p31f) limit = static_cast<i32>(step > 0 ? std::floor(f) : std::ceil(f));
			else if (f > 0) { if (step < 0) return false; limit = INT32_MAX; }
			else { if (step > 0) return false; limit = INT32_MIN; }
		}
		r.set(a + 1, valueInteger(limit));
		return step > 0 ? i <= limit : i >= limit;
	}
	const float limit = numberAsFloat(forNumber(bound, strings)), step = numberAsFloat(forNumber(stride, strings));
	const float i = numberAsFloat(forNumber(init, strings));
	if (step == 0) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	if (step > 0 ? limit < i : i < limit) return false;
	if (!valueIsFloat(init)) r.set(a, valueFloat(i));
	if (!valueIsFloat(bound)) r.set(a + 1, valueFloat(limit));
	if (!valueIsFloat(stride)) r.set(a + 2, valueFloat(step));
	return true;
}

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
