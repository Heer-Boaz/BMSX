#pragma once

#include <cstddef>

#include "common/primitives.h"
#include "machine/memory/mapped_page.h"
#include "spec/blua32/instruction_format.h"

namespace bmsx {

inline constexpr u8 NATIVE_BLOCK_COMPILATION_THRESHOLD = 64u;
inline constexpr u8 NATIVE_SIDE_EXIT_THRESHOLD = 10u;
// One execution group starts with positive credit and pays its complete
// fixed charge before the next group. This also bounds the proof workspace.
inline constexpr u32 NATIVE_BLOCK_MAX_INSTRUCTIONS = 64u;
// Shared native-frame homes for loop-invariant Value lanes. Edges between
// distinct loops (and all independent public entries) initialize them anew.
inline constexpr u8 NATIVE_LOOP_CAPTURE_HOMES = 4;
inline constexpr u8 NATIVE_LOOP_FIELD_HOMES = 4;
// Local intervals and live-through field parameters share the value allocator.
// The latter have independent spill slots for the duration of a native edge.
inline constexpr u8 NATIVE_LOCAL_VALUE_HOMES = 4;
inline constexpr u8 NATIVE_REGION_FIELD_HOMES = 4;
inline constexpr u8 NATIVE_FORWARDED_VALUE_HOMES = NATIVE_LOCAL_VALUE_HOMES + NATIVE_REGION_FIELD_HOMES;
inline constexpr u8 NATIVE_OWN_FIELD_TEMPORARIES = 2u;
// Limit code duplication per callsite and per request, independently of
// the number of functions in the image. No recursive clone of a prototype.
inline constexpr u16 NATIVE_INLINE_FUNCTION_WORDS = 2 * NATIVE_BLOCK_MAX_INSTRUCTIONS;
inline constexpr u16 NATIVE_INLINE_REGION_WORDS = 2 * NATIVE_INLINE_FUNCTION_WORDS;
inline constexpr u16 NATIVE_INLINE_DEPTH = 4;
inline constexpr u32 NATIVE_IMAGE_WARMUP_MAX_PAGES = 32u;
inline constexpr u32 NATIVE_VERSION_REGION_MAX_PAGES = 4u;
// The preparation window, including immutable functions, bounds both input
// snapshots and the proportional IR/emitter workspace before allocation.
inline constexpr size_t NATIVE_REGION_MAX_INSTRUCTIONS =
	NATIVE_VERSION_REGION_MAX_PAGES * (MAPPED_PAGE_BYTE_SIZE / INSTRUCTION_BYTES);
inline constexpr u32 NATIVE_IMAGE_WARMUP_MAX_HINTS = 256u;
inline constexpr size_t NATIVE_CODE_CACHE_MAX_BYTES = 32u * 1024u * 1024u;

} // namespace bmsx
