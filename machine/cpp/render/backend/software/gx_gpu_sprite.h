#pragma once

#include <cstddef>

namespace bmsx {

struct GxGpuCommandStorage;
struct GxGpuSoftwareState;

void drawGxGpuSoftwareSprite(GxGpuSoftwareState& software, const GxGpuCommandStorage& commands, size_t index);

} // namespace bmsx
