#pragma once

#include "machine/cpu/cpu.h"
#include "machine/runtime/frame/state.h"

#include <cstdint>

namespace bmsx {

class Runtime;

constexpr int MAX_CPU_SLICE_CYCLES = 0x7fffffff;

enum class CpuExecutionResult {
	Halted,
	Yielded,
	ExecutionStopped,
	// A completion frame returned to a live caller (RunResult::Returned): the host call is over.
	Returned,
};

class CpuExecutionState {
public:
	bool runStoppedCpu(Runtime& runtime, FrameState& frameState);
	// Runs the CPU on the budget, or lets time pass while it waits for an interrupt or is held,
	// until the budget, a VBlank, a halt, an execution stop or the return of a completion frame.
	CpuExecutionResult run(Runtime& runtime, FrameState& frameState);
	InstructionStepResult runInstruction(Runtime& runtime, FrameState& frameState);

private:
	enum class CpuSliceResult : uint8_t {
		Blocked,
		Advanced,
		InstructionYielded,
		InstructionHalted,
		ExecutionStopped,
		Halted,
		Returned,
	};

	CpuSliceResult runSlice(
		Runtime& runtime,
		FrameState& frameState,
		bool singleStep
	);
};

bool advanceRuntimeTime(Runtime& runtime, int cycles);
bool settleAcceptedCpuTime(Runtime& runtime);
bool runDueRuntimeTimers(Runtime& runtime);

} // namespace bmsx
