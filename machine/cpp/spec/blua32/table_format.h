#pragma once

#include <algorithm>
#include <bit>
#include <cstddef>
#include <cstdint>
#include "spec/blua32/value.h"

namespace bmsx {

// lj_obj.h:Node. Both an array element and the first field of a node are
// complete Values, so a slot returned by newKey has the same layout in either
// vector. Node: value, key, next link, pad.
struct TableNode { Value value, key; int32_t next; };
enum class HashNodeField : uint32_t {
	ValueWord = offsetof(TableNode, value) + VALUE_LOW_WORD_BYTE_OFFSET, ValueTag = offsetof(TableNode, value) + VALUE_HEADER_BYTE_OFFSET,
	KeyWord = offsetof(TableNode, key) + VALUE_LOW_WORD_BYTE_OFFSET, KeyTag = offsetof(TableNode, key) + VALUE_HEADER_BYTE_OFFSET,
	Link = offsetof(TableNode, next),
};
inline constexpr int32_t TABLE_NODE_CHAIN_END = -1;
inline constexpr uint32_t HASH_NODE_BYTES = sizeof(TableNode);
static_assert(HASH_NODE_BYTES == BLUA32_TABLE_TEMPLATE_NODE_SIZE && VALUE_BYTES == BLUA32_TABLE_TEMPLATE_VALUE_SIZE);
static_assert(VALUE_BYTES == BLUA32_CONSTANT_RECORD_SIZE);

// Node count for a requested number of hash entries: lj_tab.h hsize2hbits.
// LuaJIT never creates a one-node hash part (hsize2hbits(1) is one bit, two
// nodes), for the parser's TNEW hint and for rehashtab growth alike, so `{}`
// then `t.a = ...; t.b = ...` grows 0 -> 2 -> 4 and the second field never
// rehashes. A one-node minimum costs a full resize per table that gets a
// second hash key. NEWT hints, rehash growth, JIT allocations, fixed-key
// records and linked templates all take their size from here; keep it the
// only place that rounds a hash size.
inline constexpr uint32_t tableHashCapacity(uint32_t size) {
	return size > 0 ? std::max<uint32_t>(2u, std::bit_ceil(size)) : 0u;
}

} // namespace bmsx
