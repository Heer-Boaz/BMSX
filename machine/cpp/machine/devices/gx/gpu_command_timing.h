#pragma once

#include "machine/devices/gx/gpu_packet.h"

namespace bmsx {

constexpr i64 GX_GPU_COMMAND_TICKS_PER_CPU_CYCLE = 2;
// The device accepts the next command while at most this much accepted work
// remains. Commands that raise an interrupt or start a readback wait for none.
constexpr i64 GX_GPU_COMMAND_RUN_AHEAD_TICKS = 128;
constexpr i64 GX_GPU_COMMAND_RUN_AHEAD_CYCLES = GX_GPU_COMMAND_RUN_AHEAD_TICKS / GX_GPU_COMMAND_TICKS_PER_CPU_CYCLE;

u32 gxGpuPacketTicks(const GxGpuPacket& packet);

} // namespace bmsx
