#pragma once

#include "common/primitives.h"
#include "machine/runtime/save_state.h"
#include <cstddef>
#include <span>
#include <vector>

namespace bmsx {

// BMS3 stores a GPUREAD port cursor, not a queued render fence.
constexpr u32 kSaveStateSignature = 0x33534d42u;

std::vector<u8> encodeRuntimeSaveState(const RuntimeSaveState& state);
// Returns zero without writing when the output cannot hold the complete state.
size_t encodeRuntimeSaveState(const RuntimeSaveState& state, std::span<u8> output);
RuntimeSaveState decodeRuntimeSaveState(
	std::span<const u8> data,
	size_t ramByteCount,
	size_t gxGpuVramByteCount
);

} // namespace bmsx
