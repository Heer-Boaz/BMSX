#pragma once

#include "machine/cpu/cpu.h"
#include "machine/memory/memory.h"
#include "spec/blua32/execution_domain.h"
#include "spec/blua32/image_format.h"
#include "spec/bmsx/memory_map.h"
#include "blua32_test_rom.h"
#include "bytecode_writer.h"

#include <span>
#include <stdexcept>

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

// A system image whose startup function returns at once, leaving the root thread to a host call into RAM code.
inline Blua32TestImage ramFunctionHostImage() {
	Blua32TestImage image;
	image.text.resize(INSTRUCTION_BYTES);
	writeAD(image.text, 0, Bc::RET, 0, 1);
	image.functions = {{.firstWord = 0, .wordCount = 1}};
	return image;
}

// The image's startup function returns; then a host call enters a system function as the root thread's only
// frame, at its first instruction.
inline void enterFunction(CPU& cpu, u32 functionAddress) {
	if (cpu.run(1000) != RunResult::Halted || cpu.getFrameDepth() != 0)
		throw std::runtime_error("the startup function has returned");
	cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, functionAddress);
}

// Enters the standard RAM function on the RAM-function host image (enterFunction).
inline void enterRamFunction(CPU& cpu) {
	enterFunction(cpu, TEST_RAM_FUNCTION);
}

// Installs `wordCount` words of `code` as the standard RAM function at DYNAMIC_RAM_BASE.
inline u32 installRamFunction(Memory& memory, std::span<const u8> code, u32 wordCount, TestRamFunction shape = {}) {
	writeRamFunction(memory, TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE, code.first(wordCount * INSTRUCTION_BYTES), shape);
	return TEST_RAM_FUNCTION;
}

} // namespace bmsx::test
