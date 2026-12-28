#include "machine/devices/gx/gpu_pcrtc.h"

#include "render/backend/backend.h"
#include "render/presentation_chain.h"
#include "render/backend/software/gx_gpu_execution.h"
#include "render/backend/software/gx_gpu_scanout.h"
#include "machine/devices/gx/gpu.h"

namespace bmsx {

void SoftwareBackend::renderGxGpuScanout(const GxGpuPipelineState& state,
	const GxGpuPcrtcScanout& scanout, TextureHandle target, bool) {
	auto& texture = *static_cast<SoftwareTexture*>(target);
	scanoutGxGpuSoftwareVram(m_gx_gpu_software, texture.data.data(), texture.width, state, scanout);
}

void SoftwareBackend::executeGxGpuPresentation(const GxGpuDeviceOutput& output) {
	executeGxGpuSoftwareVramCommands(m_gx_gpu_software, output, output.commandBuffer.presentCommandCount);
}

void SoftwareBackend::executeGxGpuReadback(GxGpu& gxGpu) {
	const GxGpuDeviceOutput& output = gxGpu.readDeviceOutput();
	executeGxGpuSoftwareVramCommands(
		m_gx_gpu_software,
		output,
		output.readbackPort.fenceCommandCount());
	if (output.readbackPort.fenceCommandCount() != 0u) gxGpu.retireExecutedCommands();
}

void SoftwareBackend::executeGxGpuCommandDrain(GxGpu& gxGpu) {
	const GxGpuDeviceOutput& output = gxGpu.readDeviceOutput();
	executeGxGpuSoftwareVramCommands(
		m_gx_gpu_software,
		output,
		output.commandBuffer.commandCount);
	gxGpu.retireExecutedCommands();
}

void SoftwareBackend::finishGxGpuReadbacks() {
	// GPUREAD completes synchronously on this backend.
}

void SoftwareBackend::captureGxGpuVramSnapshot(GxGpu& gxGpu) {
	captureGxGpuSoftwareVramSnapshot(m_gx_gpu_software, gxGpu);
}

void SoftwareBackend::captureGxGpuVramCheckpoint(GxGpu& gxGpu, size_t slot) {
	captureGxGpuSoftwareVramCheckpoint(m_gx_gpu_software, gxGpu, slot);
}

void SoftwareBackend::restoreGxGpuVramCheckpoint(size_t slot) {
	restoreGxGpuSoftwareVramCheckpoint(m_gx_gpu_software, slot);
}

void SoftwareBackend::releaseGxGpuVramCheckpoints() {
	m_gx_gpu_software.vramCheckpoints = {};
}

} // namespace bmsx
