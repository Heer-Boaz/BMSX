#include "render/backend/gles2/gx_gpu.h"
#include "render/backend/gles2/backend.h"
#include "render/backend/gles2/gx_gpu_pixels.h"
#if BMSX_GLES2_MALI_SCANOUT
#include "render/backend/gles2/snesmini/mali_mapped_image.h"
#endif
#include "render/backend/gles2/texture_units.h"
#include "render/presentation_chain.h"
#include "render/backend/gx_gpu_command_range.h"
#include "render/backend/software/gx_gpu_execution.h"
#include "render/backend/software/gx_gpu_scanout.h"
#include "render/backend/software/gx_gpu_state.h"
#include "render/video_presenter.h"
#include "machine/devices/gx/gpu_pcrtc.h"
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
	const auto& vram = software.vram;
	u32 address = circuit.linearFieldSourceY * GX_GPU_VRAM_X_ADDRESS_PERIOD + circuit.framebufferX;
	const u32 rowAdvance = circuit.linearFieldSourceRowStep * GX_GPU_VRAM_X_ADDRESS_PERIOD;
	for (size_t rows = circuit.fieldDisplayLineCount; rows != 0u;) {
		u16* target = pixels + (rows - 1u) * stride;
		const size_t start = address & software.vramWordMask;
		const size_t available = vram.size() - start;
		const size_t first = std::min(width, available);
#if BMSX_GLES2_MALI_SCANOUT
		// Pack all whole rows up to the VRAM wrap. A split row is a run
		// of one: its first span ends exactly at the physical boundary.
		const size_t count = std::min(rows, 1u + (available - first) / rowAdvance);
		gxGpuPackRgb565(target, vram.data() + start, first, count, stride, rowAdvance);
		if (first != width) gxGpuPackRgb565(target + first, vram.data(), width - first, 1u, stride, rowAdvance);
#else
		constexpr size_t count = 1u;
		gxGpuPackRgb5A1<true>(target, vram.data() + start, first);
		if (first != width) gxGpuPackRgb5A1<true>(target + first, vram.data(), width - first);
#endif
		address += count * rowAdvance;
		rows -= count;
	}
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

TextureHandle OpenGLES2Backend::renderGxGpuScanout(GxGpuPipelineState& state,
	const GxGpuPcrtcScanout& scanout, bool quantize) {
	auto& gx = *m_gx_gpu;
	auto* profile = gxUploadProfile();
	using Clock = std::chrono::steady_clock;
	Clock::time_point start;
	if (profile != nullptr) start = Clock::now();
	// A LUT consumes the expanded byte, not the normalized fraction in a
	// 16-bit texel. A one-byte difference can cross a dither threshold.
	const bool packed = !quantize
		&& scanout.compositionPath == GX_GPU_PCRTC_COMPOSE_LINEAR_DIRECT_CIRCUIT1
		&& static_cast<u32>(state.width) == scanout.outputWidth && static_cast<u32>(state.height) == scanout.outputHeight;
	const i32 field = scanout.interlaced ? static_cast<i32>(scanout.field) : 0;
	const i32 rows = scanout.interlaced ? (state.height + 1 - field) / 2 : state.height;
	const size_t pixels = static_cast<size_t>(state.width) * rows;
	if (!state.target) {
		// The upload supplies storage, including the native Mali pixmap.
		auto* texture = new GLES2Texture{};
		texture->generation = m_context_generation;
		texture->width = state.width;
		glGenTextures(1, &texture->id);
		bindTextureForUpload(texture, RGBA8_LINEAR_TEXTURE_PARAMS);
		state.target = texture;
	}
	auto& texture = *asTexture(state.target);
#if BMSX_GLES2_MALI_SCANOUT
	const GLenum pixelType = packed ? GL_UNSIGNED_SHORT_5_6_5 : GL_UNSIGNED_BYTE;
	if (!texture.upload || texture.height != rows || texture.pixelType != pixelType) {
		texture.upload = std::make_unique<MaliMappedImage>();
		setActiveTextureUnit(GLES2_TEXTURE_UNIT_UPLOAD);
		bindTexture2D(&texture);
		texture.upload->import(state.width, rows, packed ? MALI_RGB565 : MALI_ARGB8888, MaliMappedImage::Direction::Upload);
		texture.height = rows;
		texture.pixelType = pixelType;
	} else {
		texture.upload->access.acquire();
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
	}
	if (profile) {
		const auto written = Clock::now();
		profile->softwareScanoutNanoseconds += std::chrono::duration_cast<std::chrono::nanoseconds>(written - start).count();
		profile->softwareScanoutPixels += pixels;
		start = written;
	}
#if !BMSX_GLES2_MALI_SCANOUT
	setActiveTextureUnit(GLES2_TEXTURE_UNIT_UPLOAD);
	glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
	const GLenum pixelType = packed ? GL_UNSIGNED_SHORT_5_5_5_1 : GL_UNSIGNED_BYTE;
	bindTexture2D(&texture);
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
	// Map line y to field row (y - field) / 2. A bottom-up texture may
	// contain the last unpaired row of an odd-height image.
	const f32 crop = static_cast<f32>(state.width) / stride;
	if (scanout.interlaced) {
		const f32 scale = 0.5f / rows;
		texture.sourceTransform = {crop, state.height * scale, 0.0f, (rows * 2 - state.height + field) * scale};
	} else {
		texture.sourceTransform = {crop, 1.0f, 0.0f, 0.0f};
	}
	return state.target;
}

void OpenGLES2Backend::executeGxGpuPresentation(const GxGpuDeviceOutput& output) {
	invalidateContextState();
	executeGxGpuCommands({output, output.commandBuffer.presentCommandCount});
}

void OpenGLES2Backend::executeGxGpuCommands(const GxGpuCommandRange& commands) {
	executeGxGpuSoftwareCommandRange(m_gx_gpu->software, commands, gxUploadProfile());
}

void OpenGLES2Backend::executeGxGpuReadback(GxGpu& gxGpu) {
	const auto& output = gxGpu.readDeviceOutput();
	const size_t count = output.commandBuffer.commandCount;
	if (count != 0u) executeGxGpuCommands({output, count});
	output.readbackPort.completeReadback();
	gxGpu.retireExecutedCommands();
}

void OpenGLES2Backend::executeGxGpuCommandDrain(GxGpu& gxGpu) {
	const auto& output = gxGpu.readDeviceOutput();
	executeGxGpuCommands({output, output.commandBuffer.commandCount});
	gxGpu.retireExecutedCommands();
}

void OpenGLES2Backend::prepareGxGpuVramCapture(GxGpu& gxGpu, [[maybe_unused]] GxGpuVramCapture destination) {
#if BMSX_GLES2_MALI_SCANOUT
	// The frontend normally submits the CRT draw on video_refresh. This
	// checkpoint precedes the callback: let Mali work during the CPU copies.
	if (destination == GxGpuVramCapture::Checkpoint) glFlush();
#endif
	prepareGxGpuSoftwareVramCapture(m_gx_gpu->software, gxGpu, gxUploadProfile());
}

void OpenGLES2Backend::captureGxGpuVramCheckpoint(size_t slot) {
	captureGxGpuSoftwareVramCheckpoint(m_gx_gpu->software, slot);
}

void OpenGLES2Backend::restoreGxGpuVramCheckpoint(size_t slot) {
	restoreGxGpuSoftwareVramCheckpoint(m_gx_gpu->software, slot);
}

void OpenGLES2Backend::releaseGxGpuVramCheckpoints() {
	m_gx_gpu->software.vramCheckpoints = {};
}

} // namespace bmsx
