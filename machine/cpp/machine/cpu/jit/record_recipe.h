#pragma once

#include <array>

#include "common/primitives.h"
#include "machine/cpu/jit/limits.h"

namespace bmsx {

// TDUP and the consecutive string-key stores after it. Each key has its
// fixed node in the template (lj_opt_mem.c lj_opt_fwd_hrefk: "key location
// unchanged for HREFK of TDUP"), so a store needs no probe or guard. The
// TDUP itself takes one instruction of the block.
inline constexpr u32 NATIVE_RECORD_FIELDS_MAX = NATIVE_BLOCK_MAX_INSTRUCTIONS - 1u;
struct NativeRecordPlan {
	std::array<i32, NATIVE_RECORD_FIELDS_MAX> operands{};
	std::array<u32, NATIVE_RECORD_FIELDS_MAX> nodes{};
	u32 count = 0;
	u32 requiredSlots = 0;
	u32 nextPc = 0;
	u32 lastInstructionPc = 0;
};

} // namespace bmsx
