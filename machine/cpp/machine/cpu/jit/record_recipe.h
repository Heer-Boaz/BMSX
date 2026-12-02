#pragma once

#include <array>

#include "common/primitives.h"
#include "machine/cpu/table_constructor_layout.h"

namespace bmsx {

using NativeRecordId = u16;

// Immutable fixed-key allocation plan. The allocation and fields form one
// bounded group; each original field keeps an entry for other predecessors.
struct NativeRecordPlan {
	std::array<u16, TABLE_RECORD_FIELDS_MAX> keySelectors{};
	std::array<i16, TABLE_RECORD_FIELDS_MAX> operands{};
	u32 count = 0;
	u32 requiredSlots = 0;
	u32 nextPc = 0;
	u32 lastInstructionPc = 0;
	u32 lastWordPc = 0;
};

} // namespace bmsx
