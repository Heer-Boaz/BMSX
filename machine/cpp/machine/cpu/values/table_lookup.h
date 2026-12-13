#pragma once

#include "common/primitives.h"
#include "machine/cpu/values/value.h"

namespace bmsx {
enum class TableLookupStatus : u32 { Resolved, ChainExhausted, Invoke, NonTable, Store };
inline constexpr i32 TABLE_HASH_UNPROBED = -2;

// Transient semantic result, not a guest allocation or a predicted-probe counter.
struct TableLookupResult {
	Value value;
	// For a String Store: unprobed, -1 for absent, or a matched hash node
	// (including a tombstone) in receiver. Consume before running guest code.
	i32 slot;
	TableLookupStatus status;
	u32 receiver = 0;
};

} // namespace bmsx
