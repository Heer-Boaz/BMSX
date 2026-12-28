#include "render/backend/software/gx_gpu_execution.h"

#include "machine/devices/gx/gpu.h"
#include "render/backend/gx_gpu_command_range.h"
#include "render/backend/software/gx_gpu_commands.h"
#include "render/backend/software/gx_gpu_state.h"

#include <algorithm>

namespace bmsx {

void executeGxGpuSoftwareCommandRange(GxGpuSoftwareState& software, const GxGpuCommandRange& commands,
	GxUploadProfileFrame* profile) {
	if (software.vramSerial != commands.vramSerial) {
		software.vram = commands.vram;
		software.vramSerial = commands.vramSerial;
		software.textureCache.clear();
	}
	if (software.processedCommandSerial != commands.serial) {
		software.processedCommandCount = commands.first;
		software.processedCommandSerial = commands.serial;
	}
	if (software.processedCommandCount >= commands.end) return;
	software.processedCommandCount = executeGxGpuSoftwareCommands(
		software, *commands.storage, software.processedCommandCount, commands.end, profile);
}

void executeGxGpuSoftwareVramCommands(GxGpuSoftwareState& software, const GxGpuDeviceOutput& output,
	size_t limit, GxUploadProfileFrame* profile) {
	executeGxGpuSoftwareCommandRange(software, {output, limit}, profile);
	auto& readback = output.readbackPort;
	if (readback.claimReadback(limit)) readback.completeReadback(readback.token());
}

void captureGxGpuSoftwareVramSnapshot(GxGpuSoftwareState& software, GxGpu& gxGpu, GxUploadProfileFrame* profile) {
	const GxGpuDeviceOutput& output = gxGpu.readVramCaptureOutput();
	executeGxGpuSoftwareVramCommands(software, output, output.commandBuffer.commandCount, profile);
	if (output.commandBuffer.commandCount != 0u) gxGpu.retireExecutedCommands();
}

void captureGxGpuSoftwareVramCheckpoint(GxGpuSoftwareState& software, GxGpu& gxGpu, size_t slot,
	GxUploadProfileFrame* profile) {
	captureGxGpuSoftwareVramSnapshot(software, gxGpu, profile);
	if (software.vramCheckpoints.size() <= slot) software.vramCheckpoints.resize(slot + 1u);
	software.vramCheckpoints[slot].assign(software.vram.begin(), software.vram.end());
}

void restoreGxGpuSoftwareVramCheckpoint(GxGpuSoftwareState& software, size_t slot) {
	const auto& words = software.vramCheckpoints[slot];
	std::copy(words.begin(), words.end(), software.vram.begin());
	software.textureCache.clear();
}

} // namespace bmsx
