#pragma once

#include "machine/cpu/gc_object.h"
#include "machine/cpu/value.h"

namespace bmsx {
class Memory;
class GcHeap;

inline constexpr u32 UPVALUE_HEAP_BYTES = 16;
inline constexpr u32 UPVALUE_ADDRESS_MASK = GC_RECORD_MASK;
inline constexpr u8 UPVALUE_RECORD_KIND = 11;
inline constexpr u32 UPVALUE_FLAGS = 2;
inline constexpr u8 UPVALUE_OPEN = 1;
inline constexpr u8 UPVALUE_IMMUTABLE = 2;
inline constexpr u32 UPVALUE_VALUE_TAG = 3;
inline constexpr u32 UPVALUE_VALUE_WORD = 4;
inline constexpr u32 UPVALUE_OWNER = 8;
inline constexpr u32 UPVALUE_NEXT = 12;

// The spare word before the census link names the incoming open-list link.
inline constexpr u32 UPVALUE_PREV_LINK_BEFORE = GC_OBJECT_PREFIX;

namespace Upvalue {
void unlinkOpen(Memory&, u32 cell);
u32 capture(GcHeap& heap, u32 thread, u32 slot, bool immutable, u32 closure);
bool isOpen(const Memory& memory, u32 address);
void forgetImmutable(Memory& memory, u32 address);
void close(GcHeap& heap, u32 address, Value captured);
Value load(const Memory& memory, u32 address);
void store(GcHeap& heap, u32 address, Value value);
} // namespace Upvalue
} // namespace bmsx
