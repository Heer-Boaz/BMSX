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
};

enum class CpuSuspendedRunResult {
	Completed,
	Yielded,
	Halted,
	ExecutionStopped,
};

class CpuExecutionState {
public:
	bool runStoppedCpu(Runtime& runtime, FrameState& frameState);
	CpuExecutionResult runWithBudget(Runtime& runtime, FrameState& frameState);
	InstructionStepResult runInstruction(Runtime& runtime, FrameState& frameState);
	// Run a thread while its running frame lies above `floor`: the base of the
	// frame a completion call was begun in (0: until the thread has no frame).
	// The call's completion frame ends the run where it returns (CPU::run), and
	// nothing can replace it meanwhile: it blocks unwinding.
	CpuSuspendedRunResult runSuspendedUntilReturn(Runtime& runtime, u32 floor, int cycleBudget = MAX_CPU_SLICE_CYCLES, u32 targetThread = 0u);

private:
	enum class CpuSliceResult : uint8_t {
		Blocked,
		Advanced,
		InstructionYielded,
		InstructionHalted,
		ParkedAllocation,
		ExecutionStopped,
		Halted,
	};

	CpuSliceResult runSlice(
		Runtime& runtime,
		FrameState& frameState,
		int maximumCpuCycles
	);
};

bool advanceRuntimeTime(Runtime& runtime, int cycles);
bool settleAcceptedCpuTime(Runtime& runtime);
bool runDueRuntimeTimers(Runtime& runtime);

} // namespace bmsx
