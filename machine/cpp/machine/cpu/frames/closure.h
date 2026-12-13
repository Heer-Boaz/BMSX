#pragma once

#include "machine/cpu/heap/gc_object.h"

#include <algorithm>
#include <cstddef>

#include "common/endian.h"
#include "common/primitives.h"
#include "machine/cpu/values/value.h"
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
	u32 codeAddress, codeByteCount, numParams, maxStack, flags, constantBase, constantCount;

	constexpr u32 registerCapacity() const { return std::max({1u, numParams, maxStack}); }

	static FunctionEntry fromRecord(const u8* bytes) {
		return {
			readLE32(bytes + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET),
			readLE32(bytes + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET),
			readLE32(bytes + BLUA32_FUNCTION_NUM_PARAMS_OFFSET),
			readLE32(bytes + BLUA32_FUNCTION_MAX_STACK_OFFSET),
			readLE32(bytes + BLUA32_FUNCTION_FLAGS_OFFSET),
			readLE32(bytes + BLUA32_FUNCTION_CONSTANT_BASE_OFFSET),
			readLE32(bytes + BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET),
		};
	}
	bool operator==(const FunctionEntry&) const = default;
};

// The final capture owns the dense, immutable K array of a RAM chunk.
// It stays a regular GC edge even when a child is its sole remaining user.
struct LatchedEntry {
	FunctionEntry entry;
	u32 poolCell;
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
inline constexpr u32 CLOSURE_LATCHED_PROTOTYPE = 8;
inline constexpr u32 CLOSURE_COUNT_BEFORE = GC_OBJECT_PREFIX;
inline constexpr u32 CLOSURE_PROTOTYPE_ADDRESS = 8;
inline constexpr u32 CLOSURE_CAPTURE_WORDS = 12;
inline constexpr u32 CLOSURE_LATCHED_PROTOTYPE_BYTES = 9 * sizeof(u32);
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
void initialize(Memory&, u32 address, const FunctionPrototype&, u8 white, u32 count, bool latched);
FunctionPrototype readBinding(const Memory&, u32 address, BindingFlags, const Blua32RomFunctionDirectory&);
LatchedEntry readLatchedEntry(const Memory&, u32 address);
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
// A Lua function value is a Closure record in RAM or a RomFunction: the published record of a
// function without captures (TS closure.ts functionDomain).
// A RomFunction runs in the domain of the ROM its record lies in.
constexpr ExecutionDomainId romFunctionDomain(u32 record) {
	return record >= CART_ROM_BASE ? CART_EXECUTION_DOMAIN_ID : SYSTEM_EXECUTION_DOMAIN_ID;
}
inline ExecutionDomainId functionDomain(const Memory& memory, ValueTag tag, u32 word) {
	return tag == ValueTag::RomFunction ? romFunctionDomain(word) : ClosureRecord::domain(memory, word);
}
inline u32 functionPrototype(const Memory& memory, ValueTag tag, u32 word) {
	return tag == ValueTag::RomFunction ? word : ClosureRecord::prototype(memory, word);
}
inline u32 functionCaptureCount(const Memory& memory, ValueTag tag, u32 word) {
	return tag == ValueTag::RomFunction ? 0u : ClosureRecord::captureCount(memory, word);
}
} // namespace bmsx
