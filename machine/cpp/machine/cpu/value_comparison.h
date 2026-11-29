#pragma once

#include "machine/cpu/value.h"
#include "spec/blua32/opcode.h"

namespace bmsx {

template <OpCode op>
inline u32 testValueComparison(const Value (&operands)[2]) {
	static_assert(op == OpCode::EQ || op == OpCode::LT || op == OpCode::LE);
	const auto [left, right] = operands;
	if constexpr (op == OpCode::EQ) {
		return valuesEqual(left, right);
	} else {
		if (valueIsNumber(left) && valueIsNumber(right)) {
			const auto order = compareNumbers(left, right);
			return op == OpCode::LT ? order == NumericOrder::Less : static_cast<int>(order) <= 0;
		}
		return false;
	}
}

} // namespace bmsx
