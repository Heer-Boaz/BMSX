#pragma once

#include <cstdint>
#include "spec/blua32/table_format.h"
#include "spec/blua32/value.h"

namespace bmsx {

// The read side of a static table record (image_format): lookup and border over
// its array part and nodes. The validator that admits a record and the machine
// that reads a RomTable in place share these (spec/blua32/static_table.ts for
// the linker and the TS machine), so a record means the same to all of them.

// The node holding a canonical key, or -1 (lj_tab.c hashkey and the chain walk).
inline int32_t staticTableNode(const TableNode* nodes, uint32_t hashSize, Value key) {
	if (hashSize == 0u) return TABLE_NODE_CHAIN_END;
	int32_t slot = static_cast<int32_t>(hashCanonicalTableKey(key) & (hashSize - 1u));
	do {
		if (nodes[slot].key == key) return slot;
		slot = nodes[slot].next;
	} while (slot >= 0);
	return TABLE_NODE_CHAIN_END;
}

// The value of a canonical, non-nil key: the array part for 1..arraySize, else the nodes.
inline Value staticTableGet(const Value* array, uint32_t arraySize, const TableNode* nodes, uint32_t hashSize, Value key) {
	if (valueTag(key) == ValueTag::Integer && valuePayload(key) - 1u < arraySize) return array[valuePayload(key) - 1u];
	const int32_t node = staticTableNode(nodes, hashSize, key);
	return node < 0 ? valueFromTag(ValueTag::Nil) : nodes[node].value;
}

// The border `#t` gives a table with these parts: the runtime's length search
// (lj_tab.c lj_tab_len and its unbound search), so a record and its copy agree.
inline uint32_t staticTableBorder(const Value* array, uint32_t arraySize, const TableNode* nodes, uint32_t hashSize) {
	constexpr uint32_t MAX_ARRAY_INDEX = 0x7fffffffu;
	const auto absent = [&](uint32_t index) {
		return valueTag(staticTableGet(array, arraySize, nodes, hashSize, valueFromTag(ValueTag::Integer, index))) == ValueTag::Nil;
	};
	uint32_t high = arraySize, low = 0;
	if (high != 0u && valueTag(array[high - 1u]) == ValueTag::Nil) {
		while (high - low > 1u) {
			const uint32_t mid = low + ((high - low) >> 1);
			if (valueTag(array[mid - 1u]) == ValueTag::Nil) high = mid; else low = mid;
		}
		return low;
	}
	if (hashSize == 0u) return high;
	low = high++;
	while (!absent(high)) {
		low = high;
		if (high > (MAX_ARRAY_INDEX - 2u) / 2u) {
			for (uint32_t index = 1; index < MAX_ARRAY_INDEX; ++index) if (absent(index)) return index - 1u;
			return absent(MAX_ARRAY_INDEX) ? MAX_ARRAY_INDEX - 1u : MAX_ARRAY_INDEX;
		}
		high += high;
	}
	while (high - low > 1u) {
		const uint32_t mid = low + ((high - low) >> 1);
		if (absent(mid)) high = mid; else low = mid;
	}
	return low;
}

} // namespace bmsx
