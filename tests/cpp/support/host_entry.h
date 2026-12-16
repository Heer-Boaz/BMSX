#pragma once

#include "machine/cpu/cpu.h"
#include "blua32_test_rom.h"
#include "bytecode_writer.h"

#include <span>
#include <stdexcept>

namespace bmsx::test {

// A system image of one function body that the host enters: function 0 is the
// body, the startup function returns its closure (FNEW, RET) to the host.
inline Blua32TestImage hostEnteredImage(std::span<const u8> body, u32 maxStack) {
	const u32 words = static_cast<u32>(body.size() / INSTRUCTION_BYTES);
	Blua32TestImage image;
	image.text.assign(body.begin(), body.end());
	image.text.resize((words + 2u) * INSTRUCTION_BYTES);
	writeAD(image.text, words, Bc::FNEW, 0, 0);
	writeAD(image.text, words + 1u, Bc::RET, 0, 2);
	image.functions = {{.firstWord = 0, .wordCount = words, .maxStack = maxStack}, {.firstWord = words, .wordCount = 2}};
	image.closureRelocations = {{.wordIndex = words, .functionIndex = 0}};
	image.startupFunctionIndex = 1;
	return image;
}

// Runs the startup function and takes the closure it returns; then a host call
// enters the closure as the root thread's only frame. Returns the closure.
inline Value enterFunction(CPU& cpu) {
	if (cpu.run(1000) != RunResult::Halted || cpu.getFrameDepth() != 0)
		throw std::runtime_error("the startup function has returned");
	const auto results = cpu.readCompletionValues();
	if (results.size() != 1) throw std::runtime_error("the startup function returns one closure");
	const Value closure = results.get(0);
	cpu.beginCompletionCall(closure);
	return closure;
}

} // namespace bmsx::test
