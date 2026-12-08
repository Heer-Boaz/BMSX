#pragma once

#include <cstdint>

namespace bmsx {

enum class RunResult {
	Halted,
	Yielded,
	ExecutionStopped,
	ParkedAllocation,
	// A completion frame returned to a live caller.
	Returned,
};

enum class CpuRunKind : uint8_t { Idle, Direct, Scheduled };

} // namespace bmsx
