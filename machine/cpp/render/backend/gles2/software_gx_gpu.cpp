#include "render/backend/gles2/gx_gpu.h"
#include "render/backend/gles2/backend.h"
#include "render/backend/gles2/gx_gpu_pixels.h"
#if BMSX_GLES2_MALI_SCANOUT
#include "render/backend/gles2/snesmini/mali_upload.h"
#endif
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
	u16* pixels, size_t width, size_t stride) {
#if BMSX_GLES2_MALI_SCANOUT
	constexpr auto pack = gxGpuPackRgb565;
#else
	constexpr auto pack = gxGpuPackRgb5A1<true>;
#endif
	const auto& vram = software.vram;
	u32 address = circuit.linearFieldSourceY * GX_GPU_VRAM_X_ADDRESS_PERIOD + circuit.framebufferX;
	const u32 rowAdvance = circuit.linearFieldSourceRowStep * GX_GPU_VRAM_X_ADDRESS_PERIOD;
	for (u32 row = circuit.fieldDisplayLineCount; row != 0u; --row) {
		u16* target = pixels + (row - 1u) * stride;
		const size_t start = address & software.vramWordMask;
		const size_t first = std::min(width, vram.size() - start);
		pack(target, vram.data() + start, first);
		if (first != width) pack(target + first, vram.data(), width - first);
		// The horizontal CRT tap at the crop edge duplicates the last texel.
		if (stride != width) target[width] = target[width - 1u];
		address += rowAdvance;
	}
}

void writeScanoutUploadState(const RenderGraphPassContext& ctx, RenderPassStateStorage& state) {
	state.gxGpu.width = static_cast<i32>(ctx.presenter->offscreenCanvasSize.x);
	state.gxGpu.height = static_cast<i32>(ctx.presenter->offscreenCanvasSize.y);
	state.gxGpu.history = presentedHistoryTexture(ctx);
	state.gxGpu.upload = ctx.presenter->deviceQuantizeMode() == DeviceQuantizeMode::None
		? state.gxGpu.history : ctx.getTexture(RenderGraphSlot::FrameColor);
}

} // namespace

struct OpenGLES2GxGpuState {
	explicit OpenGLES2GxGpuState(size_t vramByteCount) : software(vramByteCount) {}
	GxGpuSoftwareState software;
#if !BMSX_GLES2_MALI_SCANOUT
	std::vector<u16> scanoutWords;
	std::vector<u32> scanoutPixels;
#endif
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

void executeGxGpuPass(GPUBackend* backend, VideoPresenter*, void*,
	RenderPassStateStorage& stateStorage, void*, const GxGpuPresentation& output) {
	auto& gles = *static_cast<OpenGLES2Backend*>(backend);
	auto& gx = *gles.m_gx_gpu;
	const auto& state = stateStorage.gxGpu;
	auto* profile = gles.gxUploadProfile();
	using Clock = std::chrono::steady_clock;
	Clock::time_point start;
	if (profile != nullptr) start = Clock::now();
	const auto& scanout = output.pcrtcScanout;
	// A LUT consumes the expanded byte, not the normalized fraction in a
	// 16-bit texel. A one-byte difference can cross a dither threshold.
	const bool packed = state.upload == state.history
		&& scanout.compositionPath == GX_GPU_PCRTC_COMPOSE_LINEAR_DIRECT_CIRCUIT1
		&& static_cast<u32>(state.width) == scanout.outputWidth && static_cast<u32>(state.height) == scanout.outputHeight;
	const i32 field = scanout.interlaced ? static_cast<i32>(scanout.field) : 0;
	const i32 rows = scanout.interlaced ? (state.height + 1 - field) / 2 : state.height;
	const size_t pixels = static_cast<size_t>(state.width) * rows;
	// Only quantization needs a separate input texture and a full-size
	// render target. Otherwise the two retained textures rotate as uploads.
	auto& history = *gles.asTexture(state.history);
	auto& texture = *gles.asTexture(state.upload);
#if BMSX_GLES2_MALI_SCANOUT
	const bool needsTarget = history.upload != nullptr;
#else
	const bool needsTarget = history.height != state.height || history.pixelType != GL_UNSIGNED_BYTE;
#endif
	if (state.upload != state.history && needsTarget) {
#if BMSX_GLES2_MALI_SCANOUT
		history.upload.reset();
#endif
		gles.setActiveTextureUnit(GLES2_TEXTURE_UNIT_UPLOAD);
		gles.bindTexture2D(&history);
		glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA, state.width, state.height, 0, GL_RGBA, GL_UNSIGNED_BYTE, nullptr);
		history.height = state.height;
		history.field = 0;
		history.sourceTransform = {1.0f, 1.0f, 0.0f};
		history.pixelType = GL_UNSIGNED_BYTE;
	}
#if BMSX_GLES2_MALI_SCANOUT
	const GLenum pixelType = packed ? GL_UNSIGNED_SHORT_5_6_5 : GL_UNSIGNED_BYTE;
	if (!texture.upload || texture.height != rows || texture.pixelType != pixelType) {
		texture.upload = std::make_unique<MaliUpload>();
		gles.setActiveTextureUnit(GLES2_TEXTURE_UNIT_UPLOAD);
		gles.bindTexture2D(&texture);
		texture.upload->import(state.width, rows, packed ? MALI_RGB565 : MALI_ARGB8888);
		texture.height = rows;
		texture.pixelType = pixelType;
	} else {
		texture.upload->acquire();
	}
	const i32 stride = texture.upload->pixmap.width;
	void* source = texture.upload->pixels;
	if (profile) {
		const auto acquired = Clock::now();
		profile->scanoutUploadNanoseconds += std::chrono::duration_cast<std::chrono::nanoseconds>(acquired - start).count();
		start = acquired;
	}
#else
	const i32 stride = state.width;
	void* source;
	if (packed) {
		if (gx.scanoutWords.size() < pixels) gx.scanoutWords.resize(pixels);
		source = gx.scanoutWords.data();
	} else {
		if (gx.scanoutPixels.size() < pixels) gx.scanoutPixels.resize(pixels);
		source = gx.scanoutPixels.data();
	}
#endif
	if (packed) {
		packLinearRows(gx.software, scanout.circuits[0], static_cast<u16*>(source), state.width, stride);
	} else {
		auto* rgba = static_cast<u32*>(source);
		scanoutGxGpuDisplayTexture(gx.software, rgba, stride, rows, state, scanout);
		if (stride != state.width) {
			for (i32 y = 0; y < rows; ++y) {
				auto* edge = rgba + y * stride + state.width;
				*edge = edge[-1];
			}
		}
	}
	if (profile) {
		const auto written = Clock::now();
		profile->softwareScanoutNanoseconds += std::chrono::duration_cast<std::chrono::nanoseconds>(written - start).count();
		profile->softwareScanoutPixels += pixels;
		start = written;
	}
#if !BMSX_GLES2_MALI_SCANOUT
	gles.setActiveTextureUnit(GLES2_TEXTURE_UNIT_UPLOAD);
	glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
	const GLenum pixelType = packed ? GL_UNSIGNED_SHORT_5_5_5_1 : GL_UNSIGNED_BYTE;
	gles.bindTexture2D(&texture);
	if (texture.height != rows || texture.pixelType != pixelType) {
		glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA, state.width, rows, 0, GL_RGBA, pixelType, source);
		texture.height = rows;
		texture.pixelType = pixelType;
	} else {
		glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, state.width, rows, GL_RGBA, pixelType, source);
	}
	if (profile) {
		profile->scanoutUploadNanoseconds += std::chrono::duration_cast<std::chrono::nanoseconds>(Clock::now() - start).count();
		profile->scanoutUploadCalls += 1u;
		profile->scanoutUploadBytes += pixels * (packed ? sizeof(u16) : sizeof(u32));
	}
#endif
	texture.field = field;
	// Map logical line y to field row (y - field) / 2, accounting for
	// bottom-up textures and the last unpaired row of an odd-height image.
	const f32 crop = static_cast<f32>(state.width) / stride;
	if (scanout.interlaced) {
		const f32 scale = 0.5f / rows;
		texture.sourceTransform = {crop, state.height * scale, (rows * 2 - state.height + field) * scale};
	} else {
		texture.sourceTransform = {crop, 1.0f, 0.0f};
	}
}

void OpenGLES2Backend::executeGxGpuPresentation(const GxGpuDeviceOutput& output) {
	invalidateContextState();
	executeGxGpuSoftwareVramCommands(m_gx_gpu->software, output, output.commandBuffer.presentCommandCount, gxUploadProfile());
}

void OpenGLES2Backend::executeGxGpuCommands(const GxGpuCommandRange& commands) {
	executeGxGpuSoftwareCommandRange(m_gx_gpu->software, commands, gxUploadProfile());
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
	desc.graph.emplace();
	desc.graph->textureUpload = true;
	desc.graph->writes = {RenderGraphSlot::FrameColor, RenderGraphSlot::FrameHistoryA, RenderGraphSlot::FrameHistoryB};
	desc.graph->writeState = writeScanoutUploadState;
	desc.shouldExecute = [](VideoPresenter* presenter, void*) { return presenter->commitPresentationFrame; };
	desc.bootstrap = bootstrapBackendRenderPass<OpenGLES2Backend, initGxGpu>;
	desc.teardown = teardownBackendRenderPass<OpenGLES2Backend, shutdownGxGpu>;
	desc.exec = executeGxGpuPass;
	registry.registerPass(desc);
}

} // namespace bmsx
