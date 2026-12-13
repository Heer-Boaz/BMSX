#pragma once

#include "common/primitives.h"

namespace bmsx {

// Host-only cumulative diagnostics. These are never reset or restored with
// machine state. Counts denote admitted semantic attempts, including faults.
struct DiagnosticOpcodeCounts {
	u64 newt = 0;
	u64 call = 0;
	u64 setfield = 0;
	u64 concat = 0;
	u64 concatn = 0;
};

} // namespace bmsx
