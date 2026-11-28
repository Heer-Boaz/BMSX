#pragma once

#include <bit>
#include "machine/cpu/value.h"
#include "spec/blua32/image_format.h"

namespace bmsx {
inline Value canonicalTableKey(Value value) {
	if (valueTag(value) <= ValueTag::True) return valueFromTag(valueTag(value));
	if (!valueIsFloat(value)) return value;
	int32_t integer;
	if (luaFloatToInteger(valuePayload(value), integer)) return valueInteger(integer);
	return value;
}
struct ValueEq {
	bool operator()(Value left, Value right) const { return canonicalTableKey(left) == canonicalTableKey(right); }
};
// A table operation normalizes its key before selecting the array or hash.
inline constexpr int TABLE_HASH_ROTATE = 14, TABLE_HASH_SHIFT = 13;
inline constexpr u32 TABLE_HASH_MULTIPLIER = 0x85ebca6bu;
inline uint32_t hashCanonicalTableKey(Value value) {
	switch (valueTag(value)) {
		case ValueTag::Integer:
		case ValueTag::Float:
		case ValueTag::Table: case ValueTag::Closure: case ValueTag::Thread: case ValueTag::CodeFunction: {
			uint32_t bits = valuePayload(value);
			bits ^= std::rotl(bits, TABLE_HASH_ROTATE); bits *= TABLE_HASH_MULTIPLIER; bits ^= bits >> TABLE_HASH_SHIFT;
			return bits;
		}
		case ValueTag::Nil: return 0x27d4eb2du;
		case ValueTag::False: return 0x85ebca6bu;
		case ValueTag::True: return 0x9e3779b9u;
		// The payload is an interned record address, not a byte offset key.
		case ValueTag::String: return valuePayload(value) >> BLUA32_STRING_RECORD_ALIGNMENT_SHIFT;
		case ValueTag::BuiltinFunction: return (valuePayload(value) + 1u) * 0x27d4eb2du;
		default: BMSX_UNREACHABLE();
	}
}

} // namespace bmsx
