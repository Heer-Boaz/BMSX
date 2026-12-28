#pragma once

#include <cstddef>

namespace bmsx {

struct GxGpuCommandStorage;
struct GxGpuSoftwareState;

void drawGxGpuSoftwareLine(GxGpuSoftwareState& software, const GxGpuCommandStorage& commandBuffer, size_t commandIndex);

} // namespace bmsx
