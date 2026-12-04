#pragma once

#include <algorithm>
#include "machine/cpu/table.h"
#include "machine/cpu/string_pool.h"
#include "spec/blua32/opcode.h"

namespace bmsx {

// No work or effects have been committed for a deferred predicate. The CPU
// owns Lua method calls, faults and their continuations.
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
inline u32 testValueOrder(const Value (&operands)[2], const StringPool& strings) {
	static_assert(op == OpCode::LT || op == OpCode::LE);
	const auto [left, right] = operands;
	if (valueIsNumber(left) && valueIsNumber(right)) {
		const auto order = compareNumbers(left, right);
		return op == OpCode::LT ? order == NumericOrder::Less : static_cast<int>(order) <= 0;
	}
	if (valueIsString(left) && valueIsString(right)) {
		const int order = strings.compare(asStringId(left), asStringId(right));
		return op == OpCode::LT ? order < 0 : order <= 0;
	}
	return DEFERRED_COMPARISON;
}

} // namespace bmsx
