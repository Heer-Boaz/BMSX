#pragma once

namespace bmsx {

enum class RunResult {
	Halted,
	Yielded,
	ExecutionStopped,
	// A completion frame returned to a live caller.
	Returned,
};

} // namespace bmsx
