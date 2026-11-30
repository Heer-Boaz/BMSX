#pragma once

#include <optional>

#include "common/primitives.h"
#include "machine/cpu/value.h"
#include "spec/blua32/memory_access_kind.h"

namespace bmsx {

enum class NativeBlockExit : u8 {
	Continue,
	ScalarBoundary,
	Halt,
	ReadMemory,
	WriteMemory,
	SkipInstruction,
	InvalidConstant,
	InvalidOperand,
	ControlFault,
	ExceptionReturn,
	WriteWords,
	WriteControl,
	SupervisorCall,
	RegisterJump,
	ReservedInstruction,
	HardwareTrap,
	Count,
};

union NativeExitOperands {
	struct Replay {
		bool hasCompletedInstruction;
	} replay;
	struct Memory {
		u16 slot;
		i16 address;
		u16 wordCount;
		MemoryAccessKind format;
		u8 displacementWords;
	} memory;
	u32 trapCause;
	struct Control { u16 slot, field; } control;
	struct SupervisorCall { u16 source, width; } supervisorCall;
	struct RegisterJump { u16 target; i16 link; } registerJump;
};

} // namespace bmsx
