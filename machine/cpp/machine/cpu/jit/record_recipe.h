#pragma once

#include <array>

#include "common/primitives.h"
#include "machine/cpu/string_pool.h"
#include "machine/cpu/table_constructor_layout.h"

namespace bmsx {

// Image-owned constructor template. Frozen compilation inputs determine the
// keys and layout once; execution supplies only the varying field values.
struct NativeRecordTemplate {
	std::array<StringId, TABLE_RECORD_FIELDS_MAX> keys{};
	TableConstructorLayout layout;
	u32 count = 0;
};

struct NativeRecordPlan : NativeRecordTemplate {
	std::array<i16, TABLE_RECORD_FIELDS_MAX> operands{};
	u32 requiredSlots = 0;
	u32 nextPc = 0;
	u32 lastInstructionPc = 0;
	u32 lastWordPc = 0;
};

} // namespace bmsx
