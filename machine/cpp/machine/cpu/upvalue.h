#pragma once

#include "machine/cpu/gc_object.h"
#include "machine/cpu/value.h"
#include "machine/memory/memory.h"

namespace bmsx {
class Memory;
class GcHeap;

inline constexpr u32 UPVALUE_HEAP_BYTES = 16; // logical charge
inline constexpr u32 UPVALUE_RECORD_BYTES = 20;
inline constexpr u32 UPVALUE_ADDRESS_MASK = GC_RECORD_MASK;
inline constexpr u8 UPVALUE_RECORD_KIND = 11;
inline constexpr u32 UPVALUE_FLAGS = 2;
inline constexpr u8 UPVALUE_OPEN = 1;
inline constexpr u8 UPVALUE_IMMUTABLE = 2;
inline constexpr u32 UPVALUE_VALUE_TAG = 3;
inline constexpr u32 UPVALUE_VALUE_WORD = 4;
inline constexpr u32 UPVALUE_OWNER = UPVALUE_VALUE_WORD; // open owner or closed payload
inline constexpr u32 UPVALUE_NEXT = 16;
inline constexpr u32 UPVALUE_WORD_REF = 8;
inline constexpr u32 UPVALUE_TAG_REF = 12;

// The spare word before the census link names the incoming open-list link.
inline constexpr u32 UPVALUE_PREV_LINK_BEFORE = GC_OBJECT_PREFIX;

namespace Upvalue {
void unlinkOpen(Memory&, u32 cell);
u32 capture(GcHeap& heap, u32 thread, u32 slot, bool immutable, u32 closure);
bool isOpen(const Memory& memory, u32 address);
void forgetImmutable(Memory& memory, u32 address);
void close(GcHeap& heap, u32 address);
// Both references are RAM offsets: stack lanes when open, in-cell lanes when closed.
inline Value load(const Memory& memory, u32 address) {
	const auto* ram = memory.ramData();
	const auto* cell = ram + (address & UPVALUE_ADDRESS_MASK);
	return valueFromTag(static_cast<ValueTag>(ram[readLE32(cell + UPVALUE_TAG_REF)]),
		readLE32(ram + readLE32(cell + UPVALUE_WORD_REF)));
}
void store(GcHeap& heap, u32 address, Value value);
} // namespace Upvalue
} // namespace bmsx
