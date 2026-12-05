#pragma once

#include <cstddef>

#include "common/primitives.h"
#include "machine/memory/mapped_page.h"
#include "spec/blua32/instruction_format.h"

namespace bmsx {

inline constexpr u8 NATIVE_BLOCK_COMPILATION_THRESHOLD = 64u;
// func_newL / rec_call_specialize: specialize on the prototype from its third allocation.
inline constexpr u8 NATIVE_POLYMORPHIC_CLOSURES = 3;
inline constexpr u8 NATIVE_SIDE_EXIT_THRESHOLD = 10u;
inline constexpr u8 NATIVE_SIDE_EXIT_TRIES = 4, NATIVE_MAX_SIDE_TRACES = 100; // LuaJIT tryside, maxside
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
// Host-word spill locations in the common linked native frame. The first
// slots are block-local node temporaries; unused regional node slots can
// also hold array operands. There is no per-table or per-loop cache.
inline constexpr u8 NATIVE_TABLE_REF_HOMES = NATIVE_OWN_FIELD_TEMPORARIES + 2 * NATIVE_REGION_FIELD_HOMES;
static_assert(NATIVE_TABLE_REF_HOMES <= 16); // NativeIrBlock's edge masks.
// Charge inlined instruction heads actually issued, not prototype lengths.
inline constexpr u16 NATIVE_INLINE_REGION_WORDS = 4 * NATIVE_BLOCK_MAX_INSTRUCTIONS;
inline constexpr u16 NATIVE_INLINE_DEPTH = 4;
inline constexpr u16 NATIVE_TRACE_MAX_RESULT_REFS = 250; // LJ_MAX_JSLOTS: bounded virtual result references.
inline constexpr u32 NATIVE_IMAGE_WARMUP_MAX_PAGES = 32u;
inline constexpr u32 NATIVE_VERSION_REGION_MAX_PAGES = 4u;
// The preparation window, including immutable functions, bounds both input
// snapshots and the proportional IR/emitter workspace before allocation.
inline constexpr size_t NATIVE_REGION_MAX_INSTRUCTIONS =
	NATIVE_VERSION_REGION_MAX_PAGES * (MAPPED_PAGE_BYTE_SIZE / INSTRUCTION_BYTES);
// A self-linked trace has one pre-roll and one substituted loop body.
inline constexpr size_t NATIVE_IR_MAX_INSTRUCTIONS = 2 * NATIVE_REGION_MAX_INSTRUCTIONS;
inline constexpr u32 NATIVE_IMAGE_WARMUP_MAX_HINTS = 256u;
inline constexpr size_t NATIVE_CODE_CACHE_MAX_BYTES = 32u * 1024u * 1024u;

} // namespace bmsx
