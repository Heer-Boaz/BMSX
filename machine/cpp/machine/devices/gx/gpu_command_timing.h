#pragma once

#include "machine/devices/gx/gpu_packet.h"

#include <cstddef>

namespace bmsx {

constexpr i64 GX_GPU_COMMAND_TICKS_PER_CPU_CYCLE = 2;
// The device accepts the next command while at most this much accepted work
// remains. Commands that raise an interrupt or start a readback wait for none.
constexpr i64 GX_GPU_COMMAND_RUN_AHEAD_TICKS = 128;
constexpr i64 GX_GPU_COMMAND_RUN_AHEAD_CYCLES = GX_GPU_COMMAND_RUN_AHEAD_TICKS / GX_GPU_COMMAND_TICKS_PER_CPU_CYCLE;

void prepareGpuPacket(GxGpuPacket& packet, u32 wordCount, GxGpuDrawState& projectedState, u8 kindOverride = 0u, u8 opcodeOverride = 0u);
void retimeGpuPacket(GxGpuPacket& packet, GxGpuDrawState& projectedState);
i64 gxGpuPacketTicks(u8 kind, u8 opcode, const u32* words, size_t wordStart,
	u32 vertexCount, u8 positionStride, u32 rectangleSize, const GxGpuDrawState& state);

} // namespace bmsx
