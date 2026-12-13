#pragma once

#include <optional>

#include "machine/cpu/values/string_pool.h"
#include "machine/cpu/values/table.h"
#include "machine/cpu/values/value.h"

namespace bmsx {

// Dispatch owns metamethods and the fault for a non-String/non-Table.
inline std::optional<i32> measureValueLength(Value operand, const StringPool& strings, GcHeap* heap) noexcept {
	switch (valueTag(operand)) {
	case ValueTag::String:
		return strings.byteLength(asStringId(operand));
	case ValueTag::Table: {
		TableRecord table(*heap, valuePayload(operand));
		return TableRecord::length(&table);
	}
	case ValueTag::RomTable:
		return static_cast<i32>(heap->romTables.length(valuePayload(operand)));
	default:
		return std::nullopt;
	}
}

} // namespace bmsx
