#pragma once

#include "common/primitives.h"
#include "render/backend/gles2/gx_gpu_draw_target_mode.h"

namespace bmsx {

// The libretro host's settings that differ per target platform, chosen when
// the core is built. The option table offers the defaults as option values.
#if defined(BMSX_PLATFORM_SNESMINI)
// Rewind is opt-in and keeps a shorter history in the Mini's memory. Its four
// cores and memory-bound rasterizer favour GX submission on the frontend
// thread, overlapping the guest, and drawing into small cached targets. The
// Mali-400 blend profile's constants are specific to the Mini's driver.
inline constexpr bool PLATFORM_REWIND_RECORDING = false;
inline constexpr size_t PLATFORM_REWIND_CHECKPOINT_CAPACITY = 3;
inline constexpr i64 PLATFORM_REWIND_CHECKPOINT_INTERVAL_MS = 7500;
inline constexpr size_t PLATFORM_REWIND_INPUT_JOURNAL_CAPACITY = 2048;
inline constexpr bool PLATFORM_GLES_THREADED_SUBMISSION = true;
inline constexpr GxGpuDrawTargetMode PLATFORM_GLES_DRAW_TARGETS = GxGpuDrawTargetMode::SmallNibbles;
inline constexpr bool PLATFORM_GLES_MALI_BLENDING = true;
// The SNES-mini host differs from the browser in that CRT blur is disabled by default (because the Mini's GPU cannot handle it efficiently with the current algorithm).
inline constexpr bool PLATFORM_CRT_COLOR_BLEED = true;
inline constexpr bool PLATFORM_CRT_SCANLINES = true;
inline constexpr bool PLATFORM_CRT_BLUR = false;
inline constexpr bool PLATFORM_CRT_GLOW = true;
inline constexpr bool PLATFORM_CRT_FRINGING = true;
// The Mali-400 shades the CRT at two target pixels per source pixel in about
// four times its 1:1 time, which exceeds the frame.
inline constexpr i32 PLATFORM_PRESENTATION_SCALE = 1;
#else
inline constexpr bool PLATFORM_REWIND_RECORDING = true;
inline constexpr size_t PLATFORM_REWIND_CHECKPOINT_CAPACITY = 6;
inline constexpr i64 PLATFORM_REWIND_CHECKPOINT_INTERVAL_MS = 6000;
inline constexpr size_t PLATFORM_REWIND_INPUT_JOURNAL_CAPACITY = 4096;
inline constexpr bool PLATFORM_GLES_THREADED_SUBMISSION = false;
inline constexpr GxGpuDrawTargetMode PLATFORM_GLES_DRAW_TARGETS = GxGpuDrawTargetMode::FullVram;
inline constexpr bool PLATFORM_GLES_MALI_BLENDING = false;
// Every CRT effect except the aperture mask is on, as in the browser.
inline constexpr bool PLATFORM_CRT_COLOR_BLEED = true;
inline constexpr bool PLATFORM_CRT_SCANLINES = true;
inline constexpr bool PLATFORM_CRT_BLUR = true;
inline constexpr bool PLATFORM_CRT_GLOW = true;
inline constexpr bool PLATFORM_CRT_FRINGING = true;
inline constexpr i32 PLATFORM_PRESENTATION_SCALE = 2;
#endif

} // namespace bmsx
