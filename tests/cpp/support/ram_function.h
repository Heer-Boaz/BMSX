#pragma once

#include "machine/memory/memory.h"
#include "spec/blua32/image_format.h"
#include "spec/bmsx/memory_map.h"
#include "blua32_test_rom.h"

#include <span>

namespace bmsx::test {

struct TestRamFunction {
	u32 numParams = 0;
	u32 maxStack = 1;
	u32 flags = BLUA32_FUNCTION_STATIC;
};

// Writes a function record and its code to main RAM. A RAM function owns no constants.
inline void writeRamFunction(Memory& memory, u32 recordAddress, u32 codeAddress, std::span<const u8> code,
	TestRamFunction shape = {}) {
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, codeAddress);
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_CODE_BYTE_COUNT_OFFSET, static_cast<u32>(code.size()));
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_NUM_PARAMS_OFFSET, shape.numParams);
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_MAX_STACK_OFFSET, shape.maxStack);
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_FLAGS_OFFSET, shape.flags);
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET, 0u);
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET, 0u);
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_SLOT_LIMIT_COUNT_OFFSET, 0u);
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_CONSTANT_BASE_OFFSET, 0u);
	memory.writeMappedU32LE(recordAddress + BLUA32_FUNCTION_CONSTANT_COUNT_OFFSET, 0u);
	memory.writeBytes(codeAddress, code.data(), code.size());
}

// The function record of the standard RAM-code fixture: code at DYNAMIC_RAM_BASE, record at the fixture's end.
constexpr u32 TEST_RAM_FUNCTION = DYNAMIC_RAM_BASE + RAM_CODE_FIXTURE_BYTES - 0x40u;

// Installs `wordCount` words of `code` as the standard RAM function at DYNAMIC_RAM_BASE.
inline u32 installRamFunction(Memory& memory, std::span<const u8> code, u32 wordCount, TestRamFunction shape = {}) {
	writeRamFunction(memory, TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE, code.first(wordCount * INSTRUCTION_BYTES), shape);
	return TEST_RAM_FUNCTION;
}

} // namespace bmsx::test
