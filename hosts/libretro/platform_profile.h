#pragma once

#include "common/primitives.h"

namespace bmsx {

// The libretro host's settings that differ per target platform, chosen when
// the core is built. The option table offers the defaults as option values.
struct RewindStorage {
	size_t checkpoints;
	size_t bankBudget;
};

// The budget includes the capture image, shared pages, their maps and
// (on resident renderers) a packed GPU image per slot.
#if defined(BMSX_PLATFORM_SNESMINI)
inline constexpr RewindStorage PLATFORM_REWIND_SOFTWARE{32, 80u << 20};
inline constexpr RewindStorage PLATFORM_REWIND_RESIDENT{16, 80u << 20};
inline constexpr size_t PLATFORM_REWIND_INPUT_JOURNAL_CAPACITY = 2048;
#else
inline constexpr RewindStorage PLATFORM_REWIND_SOFTWARE{64, 112u << 20};
inline constexpr RewindStorage PLATFORM_REWIND_RESIDENT{64, 192u << 20};
inline constexpr size_t PLATFORM_REWIND_INPUT_JOURNAL_CAPACITY = 4096;
#endif

} // namespace bmsx
