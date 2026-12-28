#pragma once

#include "common/primitives.h"

namespace bmsx {

// The libretro host's settings that differ per target platform, chosen when
// the core is built. The option table offers the defaults as option values.
#if defined(BMSX_PLATFORM_SNESMINI)
// Rewind keeps a shorter history in the Mini's memory.
inline constexpr size_t PLATFORM_REWIND_CHECKPOINT_CAPACITY = 3;
inline constexpr i64 PLATFORM_REWIND_CHECKPOINT_INTERVAL_MS = 7500;
inline constexpr size_t PLATFORM_REWIND_INPUT_JOURNAL_CAPACITY = 2048;
// The Mali-400 shades the CRT at two target pixels per source pixel in about
// four times its 1:1 time, which exceeds the frame.
inline constexpr i32 PLATFORM_PRESENTATION_SCALE = 1;
#else
inline constexpr size_t PLATFORM_REWIND_CHECKPOINT_CAPACITY = 6;
inline constexpr i64 PLATFORM_REWIND_CHECKPOINT_INTERVAL_MS = 6000;
inline constexpr size_t PLATFORM_REWIND_INPUT_JOURNAL_CAPACITY = 4096;
inline constexpr i32 PLATFORM_PRESENTATION_SCALE = 2;
#endif

} // namespace bmsx
