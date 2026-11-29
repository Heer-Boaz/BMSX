#pragma once

#include "common/endian.h"
#include "common/primitives.h"
#include "machine/cpu/value.h"
#include "machine/memory/memory.h"
#include "spec/blua32/execution_domain.h"
#include "spec/blua32/image_format.h"
#include "spec/bmsx/memory_map.h"

namespace bmsx {

// The entry portion of a function record. Activation does not consume the
// upvalue descriptors used to construct and identify the closure.
struct FunctionEntry {
	u32 codeAddress, numParams, maxStack, flags;

	static FunctionEntry fromRom(const u8* bytes) {
		return {
			readLE32(bytes + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET),
			readLE32(bytes + BLUA32_FUNCTION_NUM_PARAMS_OFFSET),
			readLE32(bytes + BLUA32_FUNCTION_MAX_STACK_OFFSET),
			readLE32(bytes + BLUA32_FUNCTION_FLAGS_OFFSET),
		};
	}
	bool operator==(const FunctionEntry&) const = default;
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
inline constexpr u32 CLOSURE_COUNT_HIGH_BYTE = 3;
inline constexpr u32 CLOSURE_COUNT_WORD = 4;
inline constexpr u32 CLOSURE_COUNT_SHIFT = 19;
inline constexpr u32 CLOSURE_COUNT_LOW_BITS = 32 - CLOSURE_COUNT_SHIFT;
inline constexpr u32 CLOSURE_PROTOTYPE_ADDRESS = 8;
inline constexpr u32 CLOSURE_CAPTURE_WORDS = 12;
inline constexpr u32 CLOSURE_LATCHED_PROTOTYPE_BYTES = 6 * sizeof(u32);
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
constexpr u32 captureWordAddress(u32 address, u32 index) {
	return address + CLOSURE_CAPTURE_WORDS + index * sizeof(u32);
}
inline u32 captureCount(const Memory& memory, u32 address) {
	const u32 low = memory.readRamRecordWord(address + CLOSURE_COUNT_WORD) >> CLOSURE_COUNT_SHIFT;
	const u32 high = memory.readRamRecordByte(address + CLOSURE_COUNT_HIGH_BYTE) & 0x7fu;
	return low | (high << CLOSURE_COUNT_LOW_BITS);
}

inline u32 captureAddress(const Memory& memory, u32 address, u32 index) {
	return memory.readRamRecordWord(captureWordAddress(address, index));
}

}
namespace test {
inline FunctionPrototype readStockClosureBinding(const Memory& memory, u32 address) {
	const ClosureRecord::BindingFlags binding{memory.readRamRecordByte(address + CLOSURE_BINDING_FLAGS)};
	FunctionPrototype record{};
	record.functionAddress = memory.readRamRecordWord(address + CLOSURE_PROTOTYPE_ADDRESS);
	record.executionDomainId = binding.domain();
	if (binding.latched()) {
		const u32 tail = ClosureRecord::captureWordAddress(address, ClosureRecord::captureCount(memory, address));
		record.entry = {memory.readRamRecordWord(tail), memory.readRamRecordWord(tail + 4),
			memory.readRamRecordWord(tail + 8), memory.readRamRecordWord(tail + 12)};
		record.upvalueTableAddress = memory.readRamRecordWord(tail + 16u);
		record.recordUpvalueCount = memory.readRamRecordWord(tail + 20u);
	} else {
		Span<const u8> view;
		// The ROM port does not clock the bus. An undriven binding has zero data lanes.
		if (memory.bindRomByteView(record.functionAddress, BLUA32_FUNCTION_RECORD_SIZE, binding.domain() == 1, view)) {
			const auto* bytes = view.data();
			record.entry = FunctionEntry::fromRom(bytes);
			record.upvalueTableAddress = readLE32(bytes + BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET);
			record.recordUpvalueCount = readLE32(bytes + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET);
		}
	}
	return record;
}
}
} // namespace bmsx
