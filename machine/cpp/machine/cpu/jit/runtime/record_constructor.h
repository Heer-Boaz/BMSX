#pragma once

#include <array>

#include "machine/cpu/jit/record_recipe.h"
#include "spec/bmsx/cartridge.h"

namespace bmsx {

// A compiled fixed-key construction recipe. One placement serves every
// value combination; publication binds the continuation cells.
struct NativeTableConstructor : NativeRecordPlan {
	explicit NativeTableConstructor(const NativeRecordPlan& plan) : NativeRecordPlan(plan) {}

	std::array<void* const*, CARTRIDGE_SLOT_COUNT> continuation{};
};

} // namespace bmsx
