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
	// Runs until the budget, a halt, an execution stop or the return of a
	// completion frame. A host that began a completion call passes
	// CpuRunKind::Direct: its allocations are settled inside the run instead
	// of parking for the frame owner.
	CpuExecutionResult runWithBudget(Runtime& runtime, FrameState& frameState, CpuRunKind kind = CpuRunKind::Scheduled);
	InstructionStepResult runInstruction(Runtime& runtime, FrameState& frameState);

private:
	enum class CpuSliceResult : uint8_t {
		Blocked,
		Advanced,
		InstructionYielded,
		InstructionHalted,
		ParkedAllocation,
		ExecutionStopped,
		Halted,
		Returned,
	};

	CpuSliceResult runSlice(
		Runtime& runtime,
		FrameState& frameState,
		int maximumCpuCycles,
		CpuRunKind kind = CpuRunKind::Scheduled
	);
};

bool advanceRuntimeTime(Runtime& runtime, int cycles);
bool settleAcceptedCpuTime(Runtime& runtime);
bool runDueRuntimeTimers(Runtime& runtime);

} // namespace bmsx
