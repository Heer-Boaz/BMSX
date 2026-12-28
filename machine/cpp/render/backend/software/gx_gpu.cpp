#include "machine/devices/gx/gpu_pcrtc.h"

#include "render/backend/backend.h"
#include "render/backend/gx_gpu_command_range.h"
#include "render/presentation_chain.h"
#include "render/backend/software/gx_gpu_execution.h"
#include "render/backend/software/gx_gpu_scanout.h"
#include "machine/devices/gx/gpu.h"

namespace bmsx {

TextureHandle SoftwareBackend::renderGxGpuScanout(GxGpuPipelineState& state,
	const GxGpuPcrtcScanout& scanout, bool) {
	if (!state.target) state.target = createColorTexture(state.width, state.height, false);
	auto& texture = *static_cast<SoftwareTexture*>(state.target);
	scanoutGxGpuSoftwareVram(m_gx_gpu_software, texture.data.data(), texture.width, state, scanout);
	return state.target;
}

void SoftwareBackend::executeGxGpuPresentation(const GxGpuDeviceOutput& output) {
	executeGxGpuSoftwareCommandRange(m_gx_gpu_software, {output, output.commandBuffer.presentCommandCount});
}

void SoftwareBackend::executeGxGpuReadback(GxGpu& gxGpu) {
	const GxGpuDeviceOutput& output = gxGpu.readDeviceOutput();
	const size_t count = output.commandBuffer.commandCount;
	if (count != 0u) executeGxGpuSoftwareCommandRange(m_gx_gpu_software, {output, count});
	output.readbackPort.completeReadback();
	gxGpu.retireExecutedCommands();
}

void SoftwareBackend::executeGxGpuCommandDrain(GxGpu& gxGpu) {
	const GxGpuDeviceOutput& output = gxGpu.readDeviceOutput();
	executeGxGpuSoftwareCommandRange(m_gx_gpu_software, {output, output.commandBuffer.commandCount});
	gxGpu.retireExecutedCommands();
}

void SoftwareBackend::prepareGxGpuVramCapture(GxGpu& gxGpu, GxGpuVramCapture) {
	prepareGxGpuSoftwareVramCapture(m_gx_gpu_software, gxGpu);
}

void SoftwareBackend::captureGxGpuVramCheckpoint(size_t slot) {
	captureGxGpuSoftwareVramCheckpoint(m_gx_gpu_software, slot);
}

void SoftwareBackend::restoreGxGpuVramCheckpoint(size_t slot) {
	restoreGxGpuSoftwareVramCheckpoint(m_gx_gpu_software, slot);
}

void SoftwareBackend::releaseGxGpuVramCheckpoints() {
	m_gx_gpu_software.vramCheckpoints = {};
}

} // namespace bmsx
