#pragma once

#include "machine/devices/gx/device_output.h"

namespace bmsx {

// The producer owns all cursors. A renderer sees only this sealed interval,
// including its arena generation; it never consults a live command count.
struct GxGpuCommandRange {
	const GxGpuCommandStorage* storage;
	size_t first;
	size_t end;
	u32 serial;
	std::span<u16> vram;
	u64 vramSerial;

	GxGpuCommandRange() = default;
	GxGpuCommandRange(const GxGpuDeviceOutput& output, size_t count)
		: storage(&output.commandBuffer), first(storage->commandHead), end(first + count),
		  serial(storage->serial), vram(output.vram), vramSerial(output.vramSerial) {}
};

} // namespace bmsx
