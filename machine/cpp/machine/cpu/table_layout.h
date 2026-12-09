#pragma once

#include <cstddef>

#include "common/primitives.h"
#include "machine/cpu/value.h"

namespace bmsx {

enum class TableHeader : u32 {
	Kind = 0, Gray = 4, Metatable = 8, HashStorage = 12, Array = 16, Hash = 20, ArrayStorage = 24, Free = 28,
};
// lj_obj.h:Node. Both an array element and the first field of a node
// are complete Values. newKey returns either address to the same caller.
struct TableNode { Value value, key; i32 next; };
enum class HashNodeField : u32 {
	ValueWord = offsetof(TableNode, value) + VALUE_LOW_WORD_BYTE_OFFSET, ValueTag = offsetof(TableNode, value) + VALUE_HEADER_BYTE_OFFSET,
	KeyWord = offsetof(TableNode, key) + VALUE_LOW_WORD_BYTE_OFFSET, KeyTag = offsetof(TableNode, key) + VALUE_HEADER_BYTE_OFFSET,
	Link = offsetof(TableNode, next),
};
inline constexpr i32 TABLE_NODE_CHAIN_END = -1;
inline constexpr u32 HASH_NODE_BYTES = sizeof(TableNode);
static_assert(HASH_NODE_BYTES == 24);
// Method absence belongs to the table holding the own mapping. Byte +1
// is the GC color, and byte +3 belongs to the collector visit list.
inline constexpr u32 TABLE_NEW_INDEX_ABSENT_BYTE = 2u;

// A constructor template (lj_bcread.c bcread_ktab), rebuilt when its image is
// activated: node positions follow the string identities resolved then. TDUP
// copies both parts into a new table (lj_tab_dup). Image-owned and immutable,
// like the prepared code; the parts live in the image's template storage.
struct TableTemplate {
	const Value* array = nullptr;
	const TableNode* nodes = nullptr;
	u32 arraySize = 0, hashSize = 0;
	i32 free = -1;
	u8 newIndexAbsent = 1;
};

} // namespace bmsx
