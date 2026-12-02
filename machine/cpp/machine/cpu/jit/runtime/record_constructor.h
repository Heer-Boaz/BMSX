#pragma once

#include <array>

#include "machine/cpu/jit/record_recipe.h"
#include "machine/cpu/value_slots.h"
#include "spec/bmsx/cartridge.h"

namespace bmsx {

// A compiled fixed-key construction recipe. One full placement and the key
// homes serve all executions; publication binds the continuation cells.
struct NativeTableConstructor : NativeRecordPlan {
	explicit NativeTableConstructor(const NativeRecordPlan& plan) : NativeRecordPlan(plan) {}
	bool bindKeys(ConstValueSpan constants);

	std::array<void* const*, CARTRIDGE_SLOT_COUNT> continuation{};
	std::array<StringId, TABLE_RECORD_FIELDS_MAX> keys{};
	TableConstructorLayout layout;
	bool keysBound = false;
};

} // namespace bmsx
