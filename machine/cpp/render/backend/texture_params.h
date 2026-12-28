#pragma once

#include "common/primitives.h"

namespace bmsx {

inline constexpr i32 TEXTURE_WRAP_CLAMP_TO_EDGE = 0x812f;
inline constexpr i32 TEXTURE_FILTER_NEAREST = 0x2600;

inline constexpr i32 TEXTURE_FORMAT_RGBA = 0x1908;

struct TextureParams {
	i32 wrapS = TEXTURE_WRAP_CLAMP_TO_EDGE;
	i32 wrapT = TEXTURE_WRAP_CLAMP_TO_EDGE;
	i32 minFilter = TEXTURE_FILTER_NEAREST;
	i32 magFilter = TEXTURE_FILTER_NEAREST;
	i32 format = TEXTURE_FORMAT_RGBA;
};

inline constexpr TextureParams RGBA8_LINEAR_TEXTURE_PARAMS{};

} // namespace bmsx
