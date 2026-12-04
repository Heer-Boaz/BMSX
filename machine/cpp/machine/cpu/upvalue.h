#pragma once

#include "machine/cpu/gc_object.h"
#include "machine/cpu/value.h"
#include "spec/bmsx/memory_map.h"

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
inline constexpr u32 UPVALUE_CHAIN_LIMIT = MAIN_RAM_SIZE / UPVALUE_HEAP_BYTES;

namespace Upvalue {
void initialize(Memory& memory, u32 address, u8 white);
bool isOpen(const Memory& memory, u32 address);
void forgetImmutable(Memory& memory, u32 address);
void bindOpen(Memory& memory, u32 address, u32 owner, u32 slot, u32 next, bool immutable);
void close(GcHeap& heap, u32 address, Value captured);
Value load(const Memory& memory, u32 address);
void store(GcHeap& heap, u32 address, Value value);
} // namespace Upvalue
} // namespace bmsx
