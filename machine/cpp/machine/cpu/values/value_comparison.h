#pragma once

#include <algorithm>
#include "common/compiler.h"
#include "machine/cpu/values/table.h"
#include "machine/cpu/values/string_pool.h"
#include "spec/blua32/opcode.h"

namespace bmsx {

// No work or effects have been committed for a deferred predicate. The CPU
// owns Lua method calls, faults and their continuations.
inline constexpr u32 DEFERRED_COMPARISON = 2;

inline u32 testValueEquality(const Value (&operands)[2], const u8* ram) {
	const auto [left, right] = operands;
	if (valuesEqual(left, right)) return true;
	if (valueIsTable(left) && valueIsTable(right)
		&& (TableRecord::fastMetatable(ram, valuePayload(left), MM_EQUAL) || TableRecord::fastMetatable(ram, valuePayload(right), MM_EQUAL)))
		return DEFERRED_COMPARISON;
	return false;
}

// Strings and deferred operands leave the handler, like LuaJIT's BC_ISLT
// (vm_arm.dasc), which compares numbers inline and calls vmeta_comp ->
// lj_meta_comp for everything else.
template <OpCode op>
BMSX_NOINLINE u32 testNonNumericValueOrder(Value left, Value right, const StringPool& strings) {
	if (valueIsString(left) && valueIsString(right)) {
		const int order = strings.compare(asStringId(left), asStringId(right));
		return op == OpCode::LT ? order < 0 : order <= 0;
	}
	return DEFERRED_COMPARISON;
}

template <OpCode op>
BMSX_ALWAYS_INLINE u32 testValueOrder(const Value (&operands)[2], const StringPool& strings) {
	static_assert(op == OpCode::LT || op == OpCode::LE);
	const auto [left, right] = operands;
	if (valueIsInteger(left) && valueIsInteger(right))
		return op == OpCode::LT ? asInteger(left) < asInteger(right) : asInteger(left) <= asInteger(right);
	if (valueIsNumber(left) && valueIsNumber(right)) {
		const auto order = compareNumbers(left, right);
		return op == OpCode::LT ? order == NumericOrder::Less : static_cast<int>(order) <= 0;
	}
	return testNonNumericValueOrder<op>(left, right, strings);
}

} // namespace bmsx
