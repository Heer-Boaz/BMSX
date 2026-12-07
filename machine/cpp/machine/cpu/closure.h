#pragma once

#include "machine/cpu/gc_object.h"

#include <algorithm>
#include <cstddef>

#include "common/endian.h"
#include "common/primitives.h"
#include "machine/cpu/value.h"
#include "machine/memory/memory.h"
#include "spec/blua32/execution_domain.h"
#include "spec/blua32/image_format.h"
#include "spec/bmsx/memory_map.h"

namespace bmsx {

class Memory;
struct Blua32RomFunctionDirectory;
// The entry portion of a function record. Activation does not consume the
// upvalue descriptors used to construct and identify the closure.
struct FunctionEntry {
	u32 codeAddress, codeByteCount, numParams, maxStack, flags;

	constexpr u32 registerCapacity() const { return std::max({1u, numParams, maxStack}); }

	static FunctionEntry fromRom(const u8* bytes) {
		return {
			readLE32(bytes + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET),
			readLE32(bytes + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET),
			readLE32(bytes + BLUA32_FUNCTION_NUM_PARAMS_OFFSET),
			readLE32(bytes + BLUA32_FUNCTION_MAX_STACK_OFFSET),
			readLE32(bytes + BLUA32_FUNCTION_FLAGS_OFFSET),
		};
	}
	bool operator==(const FunctionEntry&) const = default;
};

struct FunctionCallEntry {
	u32 functionAddress;
	FunctionEntry entry;
};

// A complete function-record sample at the closure's binding.
struct FunctionPrototype {
	u32 functionAddress = 0;
	FunctionEntry entry{};
	u32 upvalueTableAddress = 0;
	u32 recordUpvalueCount = 0;
	i32 executionDomainId = 0;
	bool operator==(const FunctionPrototype&) const = default;
};

inline constexpr u32 CLOSURE_BINDING_FLAGS = 2;
inline constexpr u32 CLOSURE_BINDING_DOMAIN_MASK = 3;
inline constexpr u32 CLOSURE_CANONICAL = 4;
inline constexpr u32 CLOSURE_LATCHED_PROTOTYPE = 8;
inline constexpr u32 CLOSURE_COUNT_BEFORE = GC_OBJECT_PREFIX;
inline constexpr u32 CLOSURE_PROTOTYPE_ADDRESS = 8;
inline constexpr u32 CLOSURE_CAPTURE_WORDS = 12;
inline constexpr u32 CLOSURE_LATCHED_PROTOTYPE_BYTES = 7 * sizeof(u32);
inline constexpr u32 maxClosureCaptures(bool latched) {
	return (MAIN_RAM_SIZE - CLOSURE_CAPTURE_WORDS - (latched ? CLOSURE_LATCHED_PROTOTYPE_BYTES : 0u)) / sizeof(u32);
}
inline constexpr u32 closureRecordBytes(u32 captures, bool latched = false) {
	return CLOSURE_CAPTURE_WORDS + sizeof(u32) * captures + (latched ? CLOSURE_LATCHED_PROTOTYPE_BYTES : 0u);
}

namespace ClosureRecord {
constexpr u32 domainBits(ExecutionDomainId domain) {
	return static_cast<u32>(domain + 1);
}

struct BindingFlags {
	u8 bits;
	constexpr ExecutionDomainId domain() const {
		const u32 bank = bits & CLOSURE_BINDING_DOMAIN_MASK;
		return bank >= 2u ? 1 : static_cast<ExecutionDomainId>(bank) - 1;
	}
	constexpr bool latched() const { return (bits & CLOSURE_LATCHED_PROTOTYPE) != 0u; }
};
void initialize(Memory&, u32 address, const FunctionPrototype&, u8 white, u32 count, bool canonical, bool latched);
FunctionPrototype readBinding(const Memory&, u32 address, BindingFlags, const Blua32RomFunctionDirectory&);
FunctionEntry readLatchedEntry(const Memory&, u32 address);
inline u32 captureCount(const Memory& memory, u32 address) { return memory.readRamRecordWord(address - CLOSURE_COUNT_BEFORE); }
// The closure's execution domain: a frame's domain, never stored per frame.
inline ExecutionDomainId domain(const Memory& memory, u32 address) { return BindingFlags{memory.readRamRecordByte(address + CLOSURE_BINDING_FLAGS)}.domain(); }
// The closure's function record: a frame's function, never stored per frame.
inline u32 prototype(const Memory& memory, u32 address) { return memory.readRamRecordWord(address + CLOSURE_PROTOTYPE_ADDRESS); }
constexpr u32 captureWordAddress(u32 address, u32 index) {
	return address + CLOSURE_CAPTURE_WORDS + index * sizeof(u32);
}
inline u32 captureAddress(const Memory& memory, u32 address, u32 index) {
	return memory.readRamRecordWord(captureWordAddress(address, index));
}
void setCaptureAddress(Memory&, u32 address, u32 index, u32 reference);
}
} // namespace bmsx
