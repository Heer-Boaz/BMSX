#pragma once

#include "machine/memory/memory.h"
#include "spec/bmsx/model.h"

namespace bmsx {

struct RuntimeOptions {
	MemoryInit memory;
	const MachineModelSpec& machineModel;
};

} // namespace bmsx
