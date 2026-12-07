#pragma once

#include <stdexcept>
#include "machine/cpu/cpu.h"
#include "blua32_test_rom.h"
#include "cartridge_fixture.h"
#include "bytecode_writer.h"

namespace bmsx::test {

// The standalone emitter tests need a real closed cell. Run a guest factory
// (return function() return x end) instead of fabricating its heap records.
inline const Blua32TestRom& closedCaptureRom() {
	static const Blua32TestRom rom = [] {
		Blua32TestImage image; image.text.resize(6 * INSTRUCTION_BYTES);
		writeInstruction(image.text, 0, u8(OpCode::WIDE), 0, 0, 0);
		writeAD(image.text, 1, Bc::CLOSURE, 1, 0);
		writeAJ(image.text, 2, Bc::JMP, 1, 0);
		writeAD(image.text, 3, Bc::RET, 1, 2);
		writeAD(image.text, 4, Bc::GETUP, 0, 0);
		writeAD(image.text, 5, Bc::RET, 0, 2);
		image.functions = {{.firstWord=0,.wordCount=4,.maxStack=2},
			{.firstWord=4,.wordCount=2,.maxStack=1,.staticClosure=false,.upvalues={{true,0}}}};
		image.closureRelocations = {{1, blua32TestFunctionAddress(RomImageDomain::System, 1)}};
		return encodeBlua32TestRom(RomImageDomain::System, image);
	}();
	return rom;
}

inline u32 makeClosedCapture(CPU& cpu) {
	const int depth = cpu.getFrameDepth();
	cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, closedCaptureRom().functionAddresses.front());
	if (cpu.runUntilDepth(depth, 100000) != RunResult::Halted || cpu.readLuaFaultReasonWord() != 0)
		throw std::runtime_error("capture factory did not return");
	return asClosure(cpu.readCompletionValues().get(0), cpu.gcHeap());
}

} // namespace bmsx::test
