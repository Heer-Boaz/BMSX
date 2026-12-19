#pragma once

#include "common/primitives.h"
#include "machine/runtime/frame/state.h"

namespace bmsx {

class Runtime;
enum class CpuExecutionResult;

struct FrameLoopStateSnapshot {
	FrameState frameState;
	bool frameActive = false;
};

class FrameLoopState {
public:
	void reset();
	FrameLoopStateSnapshot captureState() const;
	void restoreState(const FrameLoopStateSnapshot& state);
	void resetFrameState(Runtime& runtime);
	void beginFrameState(Runtime& runtime, i64 budget, i64 carry);
	bool tickUpdate(Runtime& runtime);
	InstructionStepResult tickInstruction(Runtime& runtime);
	// Advance by at most `cycles` outside the frame's budget, for a host that began a completion
	// call or waits for the guest. It ends where a completion frame returns, so the frame below
	// does not continue. A VBlank on the way retires the interrupted frame without presenting it.
	// Clock owned by scheduled ticks, and a CPU the system controller holds, are the frame
	// owner's: the host gets control back at once.
	CpuExecutionResult advanceOutsideFrame(Runtime& runtime, i64 cycles);
	void abandonFrameState(Runtime& runtime);

	FrameState frameState;
	bool frameActive = false;

private:
	bool prepareScheduledFrame(Runtime& runtime);
	bool runActiveFrameState(Runtime& runtime);
	InstructionStepResult runActiveFrameInstruction(Runtime& runtime);
	bool runUpdatePhase(Runtime& runtime);
	InstructionStepResult runUpdateInstruction(Runtime& runtime);
	bool consumeSystemReset(Runtime& runtime);
	void finalizeUpdateSlice(Runtime& runtime);

	FrameState m_hostGrant;
};

} // namespace bmsx
