#pragma once


#include "common/primitives.h"
#include "spec/blua32/table_format.h"

namespace bmsx {

enum class TableHeader : u32 {
	Kind = 0, Gray = 4, Metatable = 8, HashStorage = 12, Array = 16, Hash = 20, ArrayStorage = 24, Free = 28,
};
// Method absence belongs to the table holding the own mapping. Byte +1
// is the GC color, and byte +3 belongs to the collector visit list.
inline constexpr u32 TABLE_NOMM_OFFSET = 2u;
inline constexpr u8 MM_INDEX = 1u << 0, MM_NEW_INDEX = 1u << 1, MM_EQUAL = 1u << 4, MM_LENGTH = 1u << 5;

// A constructor template (lj_bcread.c bcread_ktab): views of a linked ROM
// record in table storage layout, node positions following the final String
// ids. TDUP copies both parts into a new table (lj_tab_dup).
struct TableTemplate {
	const Value* array = nullptr;
	const TableNode* nodes = nullptr;
	u32 arraySize = 0, hashSize = 0;
	i32 free = -1;
};

} // namespace bmsx
