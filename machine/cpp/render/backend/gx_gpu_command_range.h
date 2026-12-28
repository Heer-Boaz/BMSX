#pragma once

#include "machine/devices/gx/gpu_command_storage.h"

namespace bmsx {

// The producer owns all cursors. A renderer sees only this sealed interval,
// including its arena generation; it never consults a live command count.
struct GxGpuCommandRange {
	const GxGpuCommandStorage* storage;
	size_t first;
	size_t end;
	u32 serial;

	GxGpuCommandRange() = default;
	GxGpuCommandRange(const GxGpuCommandStorage& source, size_t count)
		: storage(&source), first(source.commandHead), end(first + count), serial(source.serial) {}
};

} // namespace bmsx
