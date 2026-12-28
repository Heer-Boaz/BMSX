#pragma once

#include "common/primitives.h"
#include <cstddef>

namespace bmsx {

class GxGpu;
struct GxGpuSoftwareState;
struct GxGpuCommandRange;
struct GxGpuDeviceOutput;
struct GxUploadProfileFrame;

void executeGxGpuSoftwareCommandRange(GxGpuSoftwareState& software, const GxGpuCommandRange& commands,
	GxUploadProfileFrame* profile = nullptr);
void executeGxGpuSoftwareVramCommands(GxGpuSoftwareState& software, const GxGpuDeviceOutput& output,
	size_t limit, GxUploadProfileFrame* profile = nullptr);
void captureGxGpuSoftwareVramSnapshot(GxGpuSoftwareState& software, GxGpu& gxGpu,
	GxUploadProfileFrame* profile = nullptr);
void captureGxGpuSoftwareVramCheckpoint(GxGpuSoftwareState& software, GxGpu& gxGpu, size_t slot,
	GxUploadProfileFrame* profile = nullptr);
void restoreGxGpuSoftwareVramCheckpoint(GxGpuSoftwareState& software, size_t slot);

} // namespace bmsx
