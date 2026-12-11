#pragma once

namespace bmsx {

// Where hardware GX drawing keeps its targets: the full nibble VRAM texture,
// or two cached regions as nibbles or RGB5_A1, the last optionally with the
// Mali-400 hardware blend profile.
enum class GxGpuDrawTargetMode { FullVram, SmallNibbles, SmallRgb5, SmallRgb5Mali };

} // namespace bmsx
