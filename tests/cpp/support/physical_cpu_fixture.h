#pragma once

#include "machine/cpu/cpu.h"
#include "machine/memory/memory.h"
#include "spec/bmsx/memory_map.h"

namespace bmsx::test {

// Registers are words in the RAM backing the CPU currently selects.
inline void writeRegister(CPU& cpu, u32 slot, u32 word) {
	const auto state = cpu.captureRuntimeState();
	cpu.memory().writeRamRecordWord(state.registerBacking - RAM_BASE
		+ (state.registerBase + slot) * THREAD_STACK_SLOT_BYTES, word);
}

inline u32 readRegister(CPU& cpu, u32 slot) {
	const auto state = cpu.captureRuntimeState();
	return cpu.memory().readRamRecordWord(state.registerBacking - RAM_BASE
		+ (state.registerBase + slot) * THREAD_STACK_SLOT_BYTES);
}

// Resume the running CPU at pc, keeping its backing and execution domain.
inline void enterAt(CPU& cpu, u32 pc) {
	auto state = cpu.captureRuntimeState();
	state.pc = pc;
	state.haltedUntilIrq = false;
	cpu.restoreRuntimeState(state);
}

} // namespace bmsx::test
