#pragma once

#include "common/types.h"
#include <span>

namespace bmsx::CRTPipeline {
inline constexpr u32 NOISE_WIDTH = 512u;
inline constexpr u32 NOISE_HEIGHT = 256u;
inline constexpr u32 NOISE_PHASE_MASK = NOISE_WIDTH * NOISE_HEIGHT - 1u;

// A signal-linear byte per texel: 65% pixel grain, 35% shared scanline.
std::span<const u8> noiseTextureBytes();
}
