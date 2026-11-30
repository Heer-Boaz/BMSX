#pragma once

#include <array>

#include "machine/cpu/jit/exit_contract.h"

namespace bmsx {

// CPU-thread lifetime measurements, independent of guest state and rewind.
// Returns counts actual null dispatch results; exceptions are a subset.
struct NativeGateExitProfile {
	u64 entries = 0;
	u64 resumes = 0;
	u64 returns = 0;
	u64 exceptions = 0;
};

struct NativeGateProfile {
	std::array<NativeGateExitProfile, static_cast<size_t>(NativeBlockExit::Count)> exits{};
	u64 directRegisterJumpResumes = 0;
};

inline constexpr auto NATIVE_GATE_EXIT_NAMES = std::to_array<const char*>({
	"Continue", "ScalarBoundary", "Halt",
	"ReadMemory", "WriteMemory", "SkipInstruction",
	"InvalidConstant", "InvalidOperand",
	"ControlFault",
	"ExceptionReturn",
	"WriteWords", "WriteControl",
	"SupervisorCall", "RegisterJump", "ReservedInstruction", "HardwareTrap",
});
static_assert(NATIVE_GATE_EXIT_NAMES.size() == static_cast<size_t>(NativeBlockExit::Count));

} // namespace bmsx
