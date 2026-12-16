#pragma once

#include "machine/cpu/heap/gc_object.h"
#include "machine/cpu/values/value.h"
#include "machine/memory/memory.h"

namespace bmsx {
class Memory;
class GcHeap;

inline constexpr u32 UPVALUE_HEAP_BYTES = 16; // logical charge
// LuaJIT's GCupval (lj_obj.h): `v` names the 8-byte value, a stack slot while
// open and the cell's own `tv` once closed. One reference, one Value.
inline constexpr u32 UPVALUE_RECORD_BYTES = 24;
inline constexpr u32 UPVALUE_ADDRESS_MASK = GC_RECORD_MASK;
inline constexpr u8 UPVALUE_RECORD_KIND = 11;
inline constexpr u32 UPVALUE_FLAGS = 2;
inline constexpr u8 UPVALUE_OPEN = 1;
inline constexpr u8 UPVALUE_IMMUTABLE = 2;
inline constexpr u32 UPVALUE_OWNER = 4; // the open cell's thread
inline constexpr u32 UPVALUE_REF = 8; // RAM offset of the Value
inline constexpr u32 UPVALUE_NEXT = 12;
inline constexpr u32 UPVALUE_VALUE = 16; // the closed Value (record-aligned)

// The spare word before the census link names the incoming open-list link.
inline constexpr u32 UPVALUE_PREV_LINK_BEFORE = GC_OBJECT_PREFIX;

namespace Upvalue {
void unlinkOpen(Memory&, u32 cell);
u32 capture(GcHeap& heap, u32 thread, u32 slot, bool immutable, u32 closure);
u32 closed(GcHeap& heap, Value value, Value root);
bool isOpen(const Memory& memory, u32 address);
void close(GcHeap& heap, u32 address);
// The reference is a RAM offset: a stack slot when open, the cell's own
// Value when closed.
inline Value load(const Memory& memory, u32 address) {
	const auto* ram = memory.ramData();
	return *reinterpret_cast<const Value*>(ram + readLE32(ram + (address & UPVALUE_ADDRESS_MASK) + UPVALUE_REF));
}
void store(GcHeap& heap, u32 address, Value value);
} // namespace Upvalue
} // namespace bmsx
