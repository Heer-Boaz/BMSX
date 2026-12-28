#pragma once

#include "common/primitives.h"
#include <cstddef>

namespace bmsx {

class GxGpu;
struct GxGpuSoftwareState;
struct GxGpuCommandRange;
struct GxUploadProfileFrame;

void executeGxGpuSoftwareCommandRange(GxGpuSoftwareState& software, const GxGpuCommandRange& commands,
	GxUploadProfileFrame* profile = nullptr);
void prepareGxGpuSoftwareVramCapture(GxGpuSoftwareState& software, GxGpu& gxGpu,
	GxUploadProfileFrame* profile = nullptr);
void captureGxGpuSoftwareVramCheckpoint(GxGpuSoftwareState& software, size_t slot);
void restoreGxGpuSoftwareVramCheckpoint(GxGpuSoftwareState& software, size_t slot);

} // namespace bmsx
