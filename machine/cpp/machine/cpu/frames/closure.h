#pragma once

#include "machine/cpu/heap/gc_object.h"

#include <cstddef>

#include "common/endian.h"
#include "common/primitives.h"
#include "machine/cpu/values/value.h"
#include "machine/memory/memory.h"
#include "spec/blua32/execution_domain.h"
#include "spec/blua32/image_format.h"
#include "spec/blua32/instruction_format.h"
#include "spec/bmsx/memory_map.h"

namespace bmsx {

// lj_obj.h GCproto, read in place. A function names its prototype by the
// guest address of bc[0] (GCfuncL.pc): the header lies BLUA32_PROTO_SIZE
// below it, in ROM or in the heap alike. `guest` is Memory::guestBase().
namespace Proto {
inline const u8* header(const u8* guest, u32 pc) { return guest + pc - BLUA32_PROTO_SIZE; }
inline u32 numParams(const u8* guest, u32 pc) { return header(guest, pc)[BLUA32_PROTO_NUMPARAMS_OFFSET]; }
inline u32 frameSize(const u8* guest, u32 pc) { return header(guest, pc)[BLUA32_PROTO_FRAMESIZE_OFFSET]; }
inline u32 flags(const u8* guest, u32 pc) { return header(guest, pc)[BLUA32_PROTO_FLAGS_OFFSET]; }
inline bool vararg(const u8* guest, u32 pc) { return (flags(guest, pc) & BLUA32_PROTO_VARARG) != 0u; }
inline u32 sizeUv(const u8* guest, u32 pc) { return header(guest, pc)[BLUA32_PROTO_SIZEUV_OFFSET]; }
inline u32 sizeKgc(const u8* guest, u32 pc) { return readLE32(header(guest, pc) + BLUA32_PROTO_SIZEKGC_OFFSET); }
inline u32 sizePt(const u8* guest, u32 pc) { return readLE32(header(guest, pc) + BLUA32_PROTO_SIZEPT_OFFSET); }
// KBASE: kgc entries lie below it, kn Values from it on.
inline const u8* k(const u8* guest, u32 pc) { return guest + readLE32(header(guest, pc) + BLUA32_PROTO_K_OFFSET); }
inline const u8* uv(const u8* guest, u32 pc) { return guest + readLE32(header(guest, pc) + BLUA32_PROTO_UV_OFFSET); }
inline u32 kgc(const u8* k, u32 index) { return readLE32(k - BLUA32_KGC_SIZE * (index + 1u)); }
inline Value kn(const u8* k, u32 index) { return reinterpret_cast<const Value*>(k)[index]; }
}

// lj_obj.h GCfuncL: header, upvalue count, pc, then the upvalue references.
inline constexpr u32 CLOSURE_COUNT_BEFORE = GC_OBJECT_PREFIX;
inline constexpr u32 CLOSURE_PC = 8;
inline constexpr u32 CLOSURE_CAPTURE_WORDS = 12;
inline constexpr u32 closureRecordBytes(u32 captures) { return CLOSURE_CAPTURE_WORDS + sizeof(u32) * captures; }

namespace ClosureRecord {
void initialize(Memory&, u32 address, u32 pc, u8 white, u32 count);
inline u32 captureCount(const Memory& memory, u32 address) { return memory.readRamRecordWord(address - CLOSURE_COUNT_BEFORE); }
inline u32 pc(const Memory& memory, u32 address) { return memory.readRamRecordWord(address + CLOSURE_PC); }
constexpr u32 captureWordAddress(u32 address, u32 index) {
	return address + CLOSURE_CAPTURE_WORDS + index * sizeof(u32);
}
inline u32 captureAddress(const Memory& memory, u32 address, u32 index) {
	return memory.readRamRecordWord(captureWordAddress(address, index));
}
void setCaptureAddress(Memory&, u32 address, u32 index, u32 reference);
}

// A Lua function value is a Closure record in RAM or a RomFunction: the pc of
// a ROM prototype without upvalues.
inline u32 functionPc(const Memory& memory, ValueTag tag, u32 word) {
	return tag == ValueTag::RomFunction ? word : ClosureRecord::pc(memory, word);
}
inline u32 functionPc(const Memory& memory, Value function) {
	return functionPc(memory, valueTag(function), valuePayload(function));
}
inline u32 functionCaptureCount(const Memory& memory, ValueTag tag, u32 word) {
	return tag == ValueTag::RomFunction ? 0u : ClosureRecord::captureCount(memory, word);
}
// Code executes in the domain of the memory it lies in: cart ROM is the
// cart's, system ROM and compiled code in RAM the system's.
constexpr ExecutionDomainId pcDomain(u32 pc) {
	return pc >= CART_ROM_BASE ? CART_EXECUTION_DOMAIN_ID : SYSTEM_EXECUTION_DOMAIN_ID;
}
} // namespace bmsx
