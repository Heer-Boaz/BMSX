#pragma once

#include "common/primitives.h"
#include <cstddef>
#include <span>

namespace bmsx {

class GxGpu;
struct GxGpuSoftwareState;
struct GxGpuCommandStorage;
struct GxGpuDeviceOutput;
struct GxGpuReadbackRequest;
struct GxUploadProfileFrame;

void replaceGxGpuSoftwareVramSnapshot(GxGpuSoftwareState& software, std::span<const u8> bytes, u64 serial);
void executeGxGpuSoftwareCommandPrefix(GxGpuSoftwareState& software, const GxGpuCommandStorage& commands,
	size_t limit, GxUploadProfileFrame* profile = nullptr);
void executeGxGpuSoftwareVramCommands(GxGpuSoftwareState& software, const GxGpuDeviceOutput& output,
	size_t limit, GxUploadProfileFrame* profile = nullptr);
void readGxGpuSoftwareVram(const GxGpuSoftwareState& software, const GxGpuReadbackRequest& request, u8* pixels);
void captureGxGpuSoftwareVramSnapshot(GxGpuSoftwareState& software, GxGpu& gxGpu,
	GxUploadProfileFrame* profile = nullptr);
void captureGxGpuSoftwareVramCheckpoint(GxGpuSoftwareState& software, GxGpu& gxGpu, size_t slot,
	GxUploadProfileFrame* profile = nullptr);
void restoreGxGpuSoftwareVramCheckpoint(GxGpuSoftwareState& software, size_t slot);

} // namespace bmsx
