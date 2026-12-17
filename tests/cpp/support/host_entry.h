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

// Issues the bc[0] of the function the running frame has just entered: the
// frame then stands at its first authored word, with its registers. The entry
// word costs no cycles.
inline void completeEntry(CPU& cpu) {
	u32 body = cpu.activeThread()->currentFrame->pc() + INSTRUCTION_BYTES;
	cpu.setExecutionHook({[](void* at, ExecutionDomainId, u32 pc) { return pc == *static_cast<u32*>(at); }, &body,
		ALL_EXECUTION_DOMAINS_MASK, 0u});
	if (cpu.run(1) != RunResult::ExecutionStopped) throw std::runtime_error("the entry word issues");
	cpu.setExecutionHook({nullptr, nullptr, 0u, 0u});
}

// Runs the startup function and takes the closure it returns; then a host call
// enters the closure as the root thread's only frame, at its first authored
// word. Returns the closure.
inline Value enterFunction(CPU& cpu) {
	if (cpu.run(1000) != RunResult::Halted || cpu.getFrameDepth() != 0)
		throw std::runtime_error("the startup function has returned");
	const auto results = cpu.readCompletionValues();
	if (results.size() != 1) throw std::runtime_error("the startup function returns one closure");
	const Value closure = results.get(0);
	cpu.beginCompletionCall(closure);
	completeEntry(cpu);
	return closure;
}

} // namespace bmsx::test
