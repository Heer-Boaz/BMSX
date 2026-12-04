#pragma once

#include <algorithm>
#include "machine/cpu/table.h"
#include "machine/cpu/string_pool.h"
#include "spec/blua32/opcode.h"

namespace bmsx {

// No work or effects have been committed for a deferred predicate. The CPU
// owns long byte scans, Lua method calls, faults and their continuations.
inline constexpr u32 DEFERRED_COMPARISON = 2;

inline u32 testValueEquality(const Value (&operands)[2], const u8* ram) {
	const auto [left, right] = operands;
	if (valuesEqual(left, right)) return true;
	if (valueIsTable(left) && valueIsTable(right)
		&& (TableRecord::metatableAddress(ram, valuePayload(left)) || TableRecord::metatableAddress(ram, valuePayload(right))))
		return DEFERRED_COMPARISON;
	return false;
}

template <OpCode op>
inline u32 testValueOrder(const Value (&operands)[2], const StringPool& strings, int& remainingCycles) {
	static_assert(op == OpCode::LT || op == OpCode::LE);
	const auto [left, right] = operands;
	if (valueIsNumber(left) && valueIsNumber(right)) {
		const auto order = compareNumbers(left, right);
		return op == OpCode::LT ? order == NumericOrder::Less : static_cast<int>(order) <= 0;
	}
	if (valueIsString(left) && valueIsString(right)) {
		const StringId a = asStringId(left), b = asStringId(right);
		const int an = strings.byteLength(a), bn = strings.byteLength(b), shared = std::min(an, bn);
		if (shared > INLINE_STRING_COMPARE_BYTES) return DEFERRED_COMPARISON;
		remainingCycles -= shared;
		const int order = strings.compareBytes(a, b, 0, shared);
		if (order == 0) return op == OpCode::LT ? an < bn : an <= bn;
		return order < 0;
	}
	return DEFERRED_COMPARISON;
}

} // namespace bmsx
