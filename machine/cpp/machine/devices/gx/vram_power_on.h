#pragma once

#include "common/primitives.h"

#include <span>

namespace bmsx {

void initializeGxGpuVramPowerOn(std::span<u16> vram);

} // namespace bmsx
