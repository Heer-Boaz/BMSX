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
// The Mali-400 shades the CRT at two target pixels per source pixel in about
// four times its 1:1 time, which exceeds the frame.
inline constexpr i32 PLATFORM_PRESENTATION_SCALE = 1;
#else
inline constexpr RewindStorage PLATFORM_REWIND_SOFTWARE{64, 112u << 20};
inline constexpr RewindStorage PLATFORM_REWIND_RESIDENT{64, 192u << 20};
inline constexpr size_t PLATFORM_REWIND_INPUT_JOURNAL_CAPACITY = 4096;
inline constexpr i32 PLATFORM_PRESENTATION_SCALE = 2;
#endif

} // namespace bmsx
