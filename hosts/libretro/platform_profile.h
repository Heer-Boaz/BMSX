#pragma once

#include "common/primitives.h"

namespace bmsx {

// The libretro host's settings that differ per target platform, chosen when
// the core is built. The option table offers the defaults as option values.
#if defined(BMSX_PLATFORM_SNESMINI)
// Rewind is opt-in and keeps a shorter history in the Mini's memory. Its four
// cores and memory-bound rasterizer favour GX submission on the frontend
// thread, overlapping the guest.
inline constexpr bool PLATFORM_REWIND_RECORDING = false;
inline constexpr size_t PLATFORM_REWIND_CHECKPOINT_CAPACITY = 3;
inline constexpr i64 PLATFORM_REWIND_CHECKPOINT_INTERVAL_MS = 7500;
inline constexpr size_t PLATFORM_REWIND_INPUT_JOURNAL_CAPACITY = 2048;
inline constexpr bool PLATFORM_GLES_THREADED_SUBMISSION = true;
#else
inline constexpr bool PLATFORM_REWIND_RECORDING = true;
inline constexpr size_t PLATFORM_REWIND_CHECKPOINT_CAPACITY = 6;
inline constexpr i64 PLATFORM_REWIND_CHECKPOINT_INTERVAL_MS = 6000;
inline constexpr size_t PLATFORM_REWIND_INPUT_JOURNAL_CAPACITY = 4096;
inline constexpr bool PLATFORM_GLES_THREADED_SUBMISSION = false;
#endif

} // namespace bmsx
