#pragma once

#include "common/primitives.h"

#include <cstddef>

namespace bmsx {

struct GxGpuCommandStorage;
struct GxGpuSoftwareState;

template<bool Textured>
void drawGxGpuSoftwareSprite(GxGpuSoftwareState& software, const GxGpuCommandStorage& commands, size_t index,
	i32 x, i32 y, u32 size, u32 texture, u32 mode);

} // namespace bmsx
