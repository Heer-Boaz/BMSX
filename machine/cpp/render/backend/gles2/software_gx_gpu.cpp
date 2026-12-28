#include "render/backend/gles2/gx_gpu.h"
#include "render/backend/gles2/backend.h"
#include "render/backend/gles2/gx_gpu_pixels.h"
#include "render/backend/gles2/texture_units.h"
#include "render/backend/pass/library.h"
#include "render/backend/software/gx_gpu_execution.h"
#include "render/backend/software/gx_gpu_scanout.h"
#include "render/backend/software/gx_gpu_state.h"
#include "render/video_presenter.h"
#include "render/gx_gpu_presentation.h"
#include "machine/devices/gx/gpu.h"

#include <algorithm>
#include <chrono>
#include <vector>

namespace bmsx {
namespace {

// GL texture rows run bottom to top. Pack RGB555 as we gather the
// circuit's lines, avoiding both a staging copy and a GPU decode pass.
void packLinearRows(const GxGpuSoftwareState& software, const GxGpuPcrtcCircuit& circuit,
	u16* pixels, size_t width) {
	const auto& vram = software.vram;
	u32 address = circuit.linearFieldSourceY * GX_GPU_VRAM_X_ADDRESS_PERIOD + circuit.framebufferX;
	const u32 rowAdvance = circuit.linearFieldSourceRowStep * GX_GPU_VRAM_X_ADDRESS_PERIOD;
	for (u32 row = circuit.fieldDisplayLineCount; row != 0u; --row) {
		u16* target = pixels + (row - 1u) * width;
		const size_t start = address & software.vramWordMask;
		const size_t first = std::min(width, vram.size() - start);
		gxGpuPackRgb5A1<true>(target, vram.data() + start, first);
		if (first != width) gxGpuPackRgb5A1<true>(target + first, vram.data(), width - first);
		address += rowAdvance;
	}
}

void writeScanoutUploadState(const RenderGraphPassContext& ctx, RenderPassStateStorage& state) {
	state.gxGpu.width = static_cast<i32>(ctx.presenter->offscreenCanvasSize.x);
	state.gxGpu.height = static_cast<i32>(ctx.presenter->offscreenCanvasSize.y);
	state.present.targetColorTex = presentedHistoryTexture(ctx);
	state.deviceQuantize.colorTex = ctx.getTexture(RenderGraphSlot::FrameColor);
}

} // namespace

struct OpenGLES2GxGpuState {
	explicit OpenGLES2GxGpuState(size_t vramByteCount) : software(vramByteCount) {}
	GxGpuSoftwareState software;
	std::vector<u16> scanoutWords;
	std::vector<u32> scanoutPixels;
};

void OpenGLES2GxGpuStateDeleter::operator()(OpenGLES2GxGpuState* state) const noexcept {
	delete state;
}

void initGxGpu(OpenGLES2Backend& backend) {
	backend.m_gx_gpu.reset(new OpenGLES2GxGpuState(
		static_cast<size_t>(backend.gxGpuVramTextureRows()) * GX_GPU_VRAM_ADDRESS_ROW_BYTE_COUNT));
}

void shutdownGxGpu(OpenGLES2Backend& backend) {
	backend.m_gx_gpu.reset();
}

void executeGxGpuPass(GPUBackend* backend, VideoPresenter* presenter, void*,
	RenderPassStateStorage& stateStorage, void*, const GxGpuPresentation& output) {
	auto& gles = *static_cast<OpenGLES2Backend*>(backend);
	auto& gx = *gles.m_gx_gpu;
	const auto& state = stateStorage.gxGpu;
	auto* profile = gles.gxUploadProfile();
	using Clock = std::chrono::steady_clock;
	Clock::time_point scanoutStart;
	if (profile != nullptr) scanoutStart = Clock::now();
	const auto& scanout = output.pcrtcScanout;
	const bool packed = scanout.compositionPath == GX_GPU_PCRTC_COMPOSE_LINEAR_DIRECT_CIRCUIT1
		&& static_cast<u32>(state.width) == scanout.outputWidth && static_cast<u32>(state.height) == scanout.outputHeight;
	const i32 field = scanout.interlaced ? static_cast<i32>(scanout.field) : 0;
	const i32 rows = scanout.interlaced ? (state.height + 1 - field) / 2 : state.height;
	const size_t pixels = static_cast<size_t>(state.width) * rows;
	const void* source;
	if (packed) {
		if (gx.scanoutWords.size() < pixels) gx.scanoutWords.resize(pixels);
		packLinearRows(gx.software, scanout.circuits[0], gx.scanoutWords.data(), state.width);
		source = gx.scanoutWords.data();
	} else {
		if (gx.scanoutPixels.size() < pixels) gx.scanoutPixels.resize(pixels);
		scanoutGxGpuDisplayTexture(gx.software, gx.scanoutPixels.data(), rows, state, scanout);
		source = gx.scanoutPixels.data();
	}
	if (profile != nullptr) {
		const auto elapsed = std::chrono::duration_cast<std::chrono::nanoseconds>(Clock::now() - scanoutStart).count();
		profile->softwareScanoutNanoseconds += static_cast<u64>(elapsed);
		profile->softwareScanoutPixels += pixels;
	}
	Clock::time_point uploadStart;
	if (profile != nullptr) uploadStart = Clock::now();
	// The two retained game images are themselves the rotating uploads.
	// Only quantization needs a separate input texture and a full-size target.
	auto& history = *gles.asTexture(stateStorage.present.targetColorTex);
	const bool quantize = presenter->deviceQuantizeMode() != DeviceQuantizeMode::None;
	gles.setActiveTextureUnit(GLES2_TEXTURE_UNIT_UPLOAD);
	glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
	if (quantize && (history.height != state.height || history.pixelType != GL_UNSIGNED_BYTE)) {
		gles.bindTexture2D(&history);
		glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA, state.width, state.height, 0, GL_RGBA, GL_UNSIGNED_BYTE, nullptr);
		history.height = state.height;
		history.field = 0;
		history.sourceRows = {1.0f, 0.0f};
		history.pixelType = GL_UNSIGNED_BYTE;
	}
	auto& texture = quantize ? *gles.asTexture(stateStorage.deviceQuantize.colorTex) : history;
	const GLenum pixelType = packed ? GL_UNSIGNED_SHORT_5_5_5_1 : GL_UNSIGNED_BYTE;
	gles.bindTexture2D(&texture);
	if (texture.height != rows || texture.pixelType != pixelType) {
		glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA, state.width, rows, 0, GL_RGBA, pixelType, source);
		texture.height = rows;
		texture.pixelType = pixelType;
	} else {
		glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, state.width, rows, GL_RGBA, pixelType, source);
	}
	texture.field = field;
	// Map logical line y to field row (y - field) / 2, accounting for
	// bottom-up textures and the last unpaired row of an odd-height image.
	if (scanout.interlaced) {
		const f32 scale = 0.5f / rows;
		texture.sourceRows = {state.height * scale, (rows * 2 - state.height + field) * scale};
	} else {
		texture.sourceRows = {1.0f, 0.0f};
	}
	if (profile != nullptr) {
		const auto elapsed = std::chrono::duration_cast<std::chrono::nanoseconds>(Clock::now() - uploadStart).count();
		profile->scanoutUploadNanoseconds += static_cast<u64>(elapsed);
		profile->scanoutUploadCalls += 1u;
		profile->scanoutUploadBytes += pixels * (packed ? sizeof(u16) : sizeof(u32));
	}
}

void OpenGLES2Backend::executeGxGpuPresentation(const GxGpuDeviceOutput& output) {
	invalidateContextState();
	executeGxGpuSoftwareVramCommands(m_gx_gpu->software, output, output.commandBuffer.presentCommandCount, gxUploadProfile());
}

void OpenGLES2Backend::executeGxGpuCommands(const GxGpuCommandStorage& commands) {
	executeGxGpuSoftwareCommandPrefix(m_gx_gpu->software, commands, commands.commandCount, gxUploadProfile());
}

void OpenGLES2Backend::replaceGxGpuVramSnapshot(std::span<const u8> bytes, u64 serial) {
	replaceGxGpuSoftwareVramSnapshot(m_gx_gpu->software, bytes, serial);
}

void OpenGLES2Backend::readGxGpuVram(const GxGpuReadbackRequest& request, u8* pixels) {
	readGxGpuSoftwareVram(m_gx_gpu->software, request, pixels);
}

void OpenGLES2Backend::executeGxGpuReadback(GxGpu& gxGpu) {
	const auto& output = gxGpu.readDeviceOutput();
	executeGxGpuSoftwareVramCommands(m_gx_gpu->software, output, output.readbackPort.fenceCommandCount(), gxUploadProfile());
}

void OpenGLES2Backend::executeGxGpuCommandDrain(GxGpu& gxGpu) {
	const auto& output = gxGpu.readDeviceOutput();
	executeGxGpuSoftwareVramCommands(m_gx_gpu->software, output, output.commandBuffer.commandCount, gxUploadProfile());
	gxGpu.retireExecutedCommands();
}

void OpenGLES2Backend::finishGxGpuReadbacks() {
	// The software datapath publishes GPUREAD synchronously.
}

void OpenGLES2Backend::captureGxGpuVramSnapshot(GxGpu& gxGpu) {
	captureGxGpuSoftwareVramSnapshot(m_gx_gpu->software, gxGpu, gxUploadProfile());
}

void OpenGLES2Backend::captureGxGpuVramCheckpoint(GxGpu& gxGpu, size_t slot) {
	captureGxGpuSoftwareVramCheckpoint(m_gx_gpu->software, gxGpu, slot, gxUploadProfile());
}

void OpenGLES2Backend::restoreGxGpuVramCheckpoint(size_t slot) {
	restoreGxGpuSoftwareVramCheckpoint(m_gx_gpu->software, slot);
}

void OpenGLES2Backend::releaseGxGpuVramCheckpoints() {
	m_gx_gpu->software.vramCheckpoints = {};
}

void registerGxGpuPass(RenderPassLibrary& registry) {
	RenderPassDef desc;
	desc.id = "gx_gpu";
	desc.name = "GXGPU";
	desc.stateOnly = true;
	desc.graph.emplace();
	desc.graph->writes = {RenderGraphSlot::FrameColor, RenderGraphSlot::FrameHistoryA, RenderGraphSlot::FrameHistoryB};
	desc.graph->writeState = writeScanoutUploadState;
	desc.shouldExecute = [](VideoPresenter* presenter, void*) { return presenter->commitPresentationFrame; };
	desc.bootstrap = bootstrapBackendRenderPass<OpenGLES2Backend, initGxGpu>;
	desc.teardown = teardownBackendRenderPass<OpenGLES2Backend, shutdownGxGpu>;
	desc.exec = executeGxGpuPass;
	registry.registerPass(desc);
}

} // namespace bmsx
