#pragma once

#include "machine/cpu/cpu.h"
#include "machine/memory/memory.h"
#include "spec/blua32/image_format.h"
#include "spec/bmsx/memory_map.h"
#include "blua32_test_rom.h"
#include "bytecode_writer.h"

#include <span>
#include <stdexcept>
#include <vector>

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

// Words of a startup function that returns a closure to the host (enterFunction): CLOSURE r0, whose closure
// relocation names the target, then RET r0.
constexpr u32 HOST_ENTRY_WORD_COUNT = 2;

inline void writeHostEntry(std::vector<u8>& text, u32 wordIndex = 0) {
	writeAD(text, wordIndex, Bc::CLOSURE, 0, 0);
	writeAD(text, wordIndex + 1, Bc::RET, 0, 2);
}

// A system image whose startup function hands the host the closure of a RAM function (enterFunction).
inline Blua32TestImage ramFunctionHostImage(u32 functionAddress = TEST_RAM_FUNCTION) {
	Blua32TestImage image;
	image.text.resize(HOST_ENTRY_WORD_COUNT * INSTRUCTION_BYTES);
	writeHostEntry(image.text);
	image.functions = {{.firstWord = 0, .wordCount = HOST_ENTRY_WORD_COUNT}};
	image.closureRelocations = {{.wordIndex = 0, .functionAddress = functionAddress}};
	return image;
}

// Runs the startup function (writeHostEntry) and takes the closure it returns; then a host call enters the
// closure as the root thread's only frame, at its first instruction. Returns the closure.
inline u32 enterFunction(CPU& cpu) {
	if (cpu.run(1000) != RunResult::Halted || cpu.getFrameDepth() != 0)
		throw std::runtime_error("the startup function has returned");
	const auto results = cpu.readCompletionValues();
	if (results.size() != 1) throw std::runtime_error("the startup function returns one closure");
	const u32 closure = asClosure(results.get(0));
	cpu.beginCompletionCall(closure);
	return closure;
}

// Installs `wordCount` words of `code` as the standard RAM function at DYNAMIC_RAM_BASE.
inline u32 installRamFunction(Memory& memory, std::span<const u8> code, u32 wordCount, TestRamFunction shape = {}) {
	writeRamFunction(memory, TEST_RAM_FUNCTION, DYNAMIC_RAM_BASE, code.first(wordCount * INSTRUCTION_BYTES), shape);
	return TEST_RAM_FUNCTION;
}

} // namespace bmsx::test
