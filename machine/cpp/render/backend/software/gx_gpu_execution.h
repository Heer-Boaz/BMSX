#pragma once

#include "common/primitives.h"
#include <cstddef>

namespace bmsx {

class GxGpu;
struct VideoMemoryImage;
struct GxGpuSoftwareState;
struct GxGpuCommandRange;
struct GxUploadProfileFrame;

void executeGxGpuSoftwareCommandRange(GxGpuSoftwareState& software, const GxGpuCommandRange& commands,
	GxUploadProfileFrame* profile = nullptr);
void prepareGxGpuSoftwareVramCapture(GxGpuSoftwareState& software, GxGpu& gxGpu,
	GxUploadProfileFrame* profile = nullptr);
void captureGxGpuSoftwareVramCheckpoint(GxGpuSoftwareState& software, VideoMemoryImage& video);
void restoreGxGpuSoftwareVramCheckpoint(GxGpuSoftwareState& software, const VideoMemoryImage& video);

} // namespace bmsx
