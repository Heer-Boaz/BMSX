#pragma once

#include <algorithm>
#include "common/number_format.h"
#include "machine/cpu/builtins/builtin_values.h"
#include "machine/cpu/errors.h"
#include "machine/cpu/values/numeral.h"
#include "machine/cpu/values/string_pool.h"

namespace bmsx {

// Lua library arguments accept numbers as strings and numeric strings as
// integers. This is not a property of raw table keys or hardware operands.
inline StringId libraryString(Value value, StringPool& strings) {
	if (valueIsString(value)) return asStringId(value);
	if (!valueIsNumber(value)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	char number[MAX_NUMBER_TEXT_BYTES];
	return strings.intern(writeNumberText(number, value));
}

inline bool libraryToInteger(Value value, const StringPool& strings, i32& integer) {
	return valueToInteger(valueIsString(value) ? scanNumeral(strings.bytes(asStringId(value))) : value, integer);
}

inline i32 libraryInteger(Value value, const StringPool& strings) {
	i32 n;
	if (!libraryToInteger(value, strings, n)) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	return n;
}

// A single position outside the string produces no values (not one nil).
inline i32 singleByteIndex(i32 length, i32 position) {
	const i32 index = position < 0 ? length + position : position - 1;
	return static_cast<u32>(index) < static_cast<u32>(length) ? index : -1;
}

struct StringRange {
	const StringPool& strings;
	StringId id;
	i32 length, first, count;

	// byte defaults its end to the *unclipped* start; sub requires a start
	// and defaults its end to -1. Never negate INT32_MIN.
	static StringRange select(StringPool& strings, BuiltinArgsView args, bool byte, bool discard = false) {
		const StringId id = libraryString(args[0], strings);
		const Value i = args[1], j = args[2];
		const i32 start = byte && isNil(i) ? 1 : libraryInteger(i, strings);
		const i32 end = isNil(j) ? (byte ? start : -1) : libraryInteger(j, strings);
		if (discard) return {strings, id, 0, 0, 0};
		const i32 length = strings.byteLength(id);
		if (byte && start == end) {
			const i32 index = singleByteIndex(length, start);
			return {strings, id, length, index, index >= 0 ? 1 : 0};
		}
		const i32 first = start > 0 ? start - 1 : start == 0 ? 0 : std::max(0, length + start);
		const i32 stop = end < 0 ? length + end + 1 : std::min(length, end);
		return stop > first ? StringRange{strings, id, length, first, stop - first} : StringRange{strings, id, length, 0, 0};
	}

	size_t size() const { return count; }
	Value operator[](size_t i) const {
		return valueInteger(strings.byteAt(id, first + i));
	}
	void placeInto(ValueSpan& registers, size_t base, size_t copied, size_t padded) const {
		if (copied > 1) registers.placeByteIntegers(base, strings.readBytes(id, first, copied), padded);
		else {
			if (copied) registers.set(base, valueInteger(strings.byteAt(id, first)));
			registers.clear(base + copied, padded);
		}
	}
};

} // namespace bmsx
