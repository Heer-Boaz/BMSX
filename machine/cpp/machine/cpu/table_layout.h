#pragma once


#include "common/primitives.h"
#include "spec/blua32/table_format.h"

namespace bmsx {

enum class TableHeader : u32 {
	Kind = 0, Gray = 4, Metatable = 8, HashStorage = 12, Array = 16, Hash = 20, ArrayStorage = 24, Free = 28,
};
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
