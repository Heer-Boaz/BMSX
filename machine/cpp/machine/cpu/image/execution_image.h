#pragma once

#include "common/primitives.h"
#include "spec/blua32/execution_domain.h"

namespace bmsx {

/** The first failed check of an image: the ROM address of the failing record and a host message. */
struct ExecutionImageFault {
	u32 address = 0;
	const char* reason = "";
};

/**
 * A published image: what the CPU keeps of a validated ROM image. Code and
 * constants are read in place through the prototypes.
 */
struct Blua32ExecutionImage {
	ExecutionDomainId executionDomainId = SYSTEM_EXECUTION_DOMAIN_ID;
	u32 irqFunctionAddress = 0;
	u32 staticEnd = 0;
	// The image's own global name records, naming the slots from globalNameBase on.
	const u8* globalNames = nullptr;
	u32 globalNameBase = 0, globalNameCount = 0;
};

} // namespace bmsx
