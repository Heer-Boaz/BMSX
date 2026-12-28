#pragma once

namespace bmsx {

// All hardware GX targets store RGB5_A1. Small modes cache two regions,
// optionally using the Mali-400 hardware blend profile.
enum class GxGpuDrawTargetMode { FullVram, SmallRgb5, SmallRgb5Mali };

} // namespace bmsx
