#include "render/backend/gles2/gx_gpu.h"

#include "machine/devices/gx/gpu.h"
#include "machine/devices/gx/gpu_command_buffer.h"
#include "spec/gx/gp0.h"
#include "machine/devices/gx/gpu_pcrtc.h"
#include "render/backend/gx_gpu_command_range.h"
#include "render/backend/gx_gpu_render_rules.h"
#include "render/backend/gles2/backend.h"
#include "render/backend/gles2/texture_units.h"
#include "render/backend/gles2/gx_gpu_pixels.h"
#include "render/backend/gles2/gx_gpu_raster_program.h"
#include "render/backend/gles2/gx_gpu_draw_targets.h"
#include "render/backend/gles2/gx_gpu_scanout.h"
#include "render/backend/texture_params.h"
#include "render/backend/gles2/shaders/gx_gpu_shaders.h"
#include "render/presentation_chain.h"
#if BMSX_PLATFORM_SNESMINI
#include "render/backend/gles2/snesmini/mali_fence.h"
#endif

#include <algorithm>
#include <array>
#include <chrono>
#include <cstdio>
#include <cstdint>
#include <cstring>
#include <span>
#include <stdexcept>
#include <vector>

namespace bmsx {
namespace {
constexpr i32 kGxGpuVramXAddressPeriod = static_cast<i32>(GX_GPU_VRAM_X_ADDRESS_PERIOD);
constexpr size_t kGxGpuCpuUploadBytesPerPixel = 2u;
constexpr i32 kGxGpuReadbackPackWidth = kGxGpuVramXAddressPeriod / 2;
struct GxCpuToVramUploadProfile {
	u64 hostCalls = 0u;
	u64 hostBytes = 0u;
};

// An admitted interval contains at most two pages of packed u16 payloads.
// Next-fit packing of whole commands needs at most three pages: four pages
// would require each adjacent pair to contain more than one page of pixels.
// Headers, odd-pixel padding and partial packets only reduce that bound;
// destination wrapping does not change the number of source pixels.
constexpr size_t kGxGpuCpuUploadPageCount = 3u;
static_assert(GX_GPU_COMMAND_WORD_CAPACITY * 2u <= GX_GPU_TRANSFER_MAX_PIXEL_COUNT * 2u);
struct GxGpuCpuUploadGeneration {
	struct Span {
		u32 pageIndex;
		u32 pixelOffset;
	};
	struct Page {
		u32 textureIndex;
		GxCpuToVramUploadProfile profile;
		u64 cpuNanoseconds;
	};
	std::array<Span, GX_GPU_COMMAND_CAPACITY> commands{};
	std::array<Page, kGxGpuCpuUploadPageCount> pages{};
};

} // namespace

struct OpenGLES2GxGpuState {
	GxGpuGeometry geometry{};
	GLuint vertexBuffer = 0, indexBuffer = 0;
	GxGpuDirtyRegions inputReads;
	// CPU upload preparation and synchronous VRAM readback never overlap.
	std::vector<u16> pixelTransferScratch;
	OpenGLES2Backend* backend = nullptr;
	u32 generation = 0u;
	i32 vramTextureRows = 0;
	u32 vramTextureRowMask = 0u;
	GxGpuRasterPrograms rasterPrograms;
#if BMSX_PLATFORM_SNESMINI
	MaliFence checkpointReaders;
#endif
	GxGpuScanout scanout;
	GLuint readbackProgram = 0;
	GLES2Texture vramTexture{};
	GxGpuDrawTargets drawTargets;
	std::array<GLES2Texture, kGxGpuCpuUploadPageCount> cpuUploadTextures{};
	GxGpuCpuUploadGeneration cpuUploadGeneration{};
	u32 nextCpuUploadTexture = 0u;
	GLES2Texture readbackTexture{};
	GLint readbackParamsUniform = -1;
	GxGpuDrawTargets::ReadUniforms readbackVram;
	u32 processedCommandCount = 0;
	u32 processedCommandSerial = 0;
	u64 vramSerial = 0u;
};

void OpenGLES2GxGpuStateDeleter::operator()(OpenGLES2GxGpuState* state) const noexcept {
	delete state;
}

namespace {

void initializeGxGpuTexture(OpenGLES2GxGpuState& gx, GLES2Texture& texture, i32 textureUnit, i32 width, i32 height, GLenum format, GLenum type,
	const TextureParams& params = RGBA8_LINEAR_TEXTURE_PARAMS) {
	glGenTextures(1, &texture.id);
	texture.generation = gx.generation;
	texture.width = width;
	texture.height = height;
	gx.backend->setActiveTextureUnit(textureUnit);
	gx.backend->bindTexture2D(&texture);
	glTexImage2D(GL_TEXTURE_2D, 0, format, width, height, 0, format, type, nullptr);
	applyGLES2TextureParams(params);
}

} // namespace

void initGxGpu(OpenGLES2Backend& backend) {
	GLint viewportLimits[2];
	glGetIntegerv(GL_MAX_VIEWPORT_DIMS, viewportLimits);
	if (std::min(viewportLimits[0], viewportLimits[1]) < GxGpuDrawTargets::kViewportExtent) {
		throw std::runtime_error("GLES2 GX hardware drawing requires a viewport of at least 4096 x 4096");
	}
	backend.m_gx_gpu.reset(new OpenGLES2GxGpuState);
	OpenGLES2GxGpuState& gx = *backend.m_gx_gpu;
	gx.backend = &backend;
	gx.generation = backend.contextGeneration();
	gx.vramTextureRows = static_cast<i32>(backend.gxGpuVramTextureRows());
	gx.vramTextureRowMask = static_cast<u32>(gx.vramTextureRows) - 1u;
	gx.pixelTransferScratch.resize(static_cast<size_t>(kGxGpuVramXAddressPeriod) * gx.vramTextureRows);
	char vramShaderDefines[256]{};
	std::snprintf(vramShaderDefines, sizeof(vramShaderDefines),
		"#define GX_GPU_VRAM_X_ADDRESS_PERIOD %u\n"
		"#define GX_GPU_VRAM_TEXTURE_ROWS %d\n",
		GX_GPU_VRAM_X_ADDRESS_PERIOD, gx.vramTextureRows);
	gx.rasterPrograms.initialize(backend, vramShaderDefines);

	const GLuint scanoutVertexShader = gx.backend->compileShader(
		GL_VERTEX_SHADER, kGxGpuScanoutVertexShader, "gx_gpu_scanout_shared", "vertex");
	try {
		gx.scanout.initialize(backend, scanoutVertexShader, vramShaderDefines);
		gx.readbackProgram = gx.backend->buildProgramWithVertexShader(
			scanoutVertexShader,
			kGxGpuReadbackFragmentShader,
			"gx_gpu_readback",
			vramShaderDefines,
			GLES2_FULLSCREEN_ATTRIBUTES);
		glDeleteShader(scanoutVertexShader);
	} catch (...) {
		glDeleteShader(scanoutVertexShader);
		throw;
	}

	// A render target, texture source and upload page all carry the same
	// sixteen bits. Only GP0 transfers and machine snapshots use GX bit order.
	// Both axes are power-of-two. Let the nearest sampler wrap the texture
	// page and CLUT addresses, including upper Y aliases on 512-row devices.
	initializeGxGpuTexture(gx, gx.vramTexture, GLES2_TEXTURE_UNIT_GX_SAMPLE, kGxGpuVramXAddressPeriod,
		gx.vramTextureRows, GL_RGBA, GL_UNSIGNED_SHORT_5_5_5_1, {.wrapS = GL_REPEAT, .wrapT = GL_REPEAT});
	for (u32 i = 0u; i < gx.cpuUploadTextures.size(); ++i)
		initializeGxGpuTexture(gx, gx.cpuUploadTextures[i], GLES2_TEXTURE_UNIT_GX_TRANSFER,
			kGxGpuVramXAddressPeriod, static_cast<i32>(GX_GPU_TRANSFER_MAX_HEIGHT), GL_RGBA, GL_UNSIGNED_SHORT_5_5_5_1);
	initializeGxGpuTexture(gx, gx.readbackTexture, GLES2_TEXTURE_UNIT_GX_SCANOUT, kGxGpuReadbackPackWidth, gx.vramTextureRows, GL_RGBA, GL_UNSIGNED_BYTE);

	backend.setRenderTarget(backend.framebufferName(&gx.vramTexture), gx.vramTexture.width, gx.vramTextureRows);
	glClearColor(0.0f, 0.0f, 0.0f, 0.0f);
	glClear(GL_COLOR_BUFFER_BIT);
	backend.framebufferName(&gx.readbackTexture);

	glGenBuffers(1, &gx.vertexBuffer);
	glGenBuffers(1, &gx.indexBuffer);
	gx.drawTargets.initialize(backend, gx.vramTexture, vramShaderDefines, gx.geometry.indices);
	gx.readbackParamsUniform = glGetUniformLocation(gx.readbackProgram, "u_readback");
	gx.backend->drawState.useProgram(gx.readbackProgram);
	gx.readbackVram.initialize(gx.readbackProgram);
	gx.backend->drawState.bindFramebuffer(0);
}

void shutdownGxGpu(OpenGLES2Backend& backend) {
	backend.drawState.invalidate();
	OpenGLES2GxGpuState& gx = *backend.m_gx_gpu;
	if (gx.generation == backend.contextGeneration()) {
		const std::array<GLuint, 5> textures{
			gx.vramTexture.id,
			gx.cpuUploadTextures[0].id,
			gx.cpuUploadTextures[1].id,
			gx.cpuUploadTextures[2].id,
			gx.readbackTexture.id,
		};
		glDeleteTextures(static_cast<GLsizei>(textures.size()), textures.data());

		const std::array<GLuint, 2> framebuffers{
			gx.vramTexture.framebuffer,
			gx.readbackTexture.framebuffer,
		};
		glDeleteFramebuffers(static_cast<GLsizei>(framebuffers.size()), framebuffers.data());

		const std::array<GLuint, 2> buffers{
			gx.vertexBuffer,
			gx.indexBuffer,
		};
		glDeleteBuffers(static_cast<GLsizei>(buffers.size()), buffers.data());

		gx.drawTargets.shutdown();
		gx.rasterPrograms.shutdown();
		glDeleteProgram(gx.readbackProgram);
		gx.scanout.shutdown();
	}

	backend.m_gx_gpu.reset();
	backend.invalidateTextureBindingCache();
}

namespace {

void uploadGxGpuVram(OpenGLES2GxGpuState& gx, std::span<const u16> vram) {
	gx.drawTargets.replace(true);
	gxGpuPackRgb5A1(gx.pixelTransferScratch.data(), vram.data(), vram.size());
	gx.backend->setRenderTarget(0, kGxGpuVramXAddressPeriod, gx.vramTextureRows);
	gx.backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_SCANOUT);
	gx.backend->bindTexture2D(&gx.vramTexture);
	glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, kGxGpuVramXAddressPeriod, gx.vramTextureRows, GL_RGBA,
		GL_UNSIGNED_SHORT_5_5_5_1, gx.pixelTransferScratch.data());
}

void readGxGpuVram(OpenGLES2GxGpuState& gx, const GxGpuReadbackRequest& request, std::span<u16> vram) {
	// Two GX words per RGBA8 pixel. Keep rows independent: no large linear
	// indices or divisions in a mediump fragment shader, even for full VRAM.
	const u32 packedWidth = (request.width + 1u) >> 1u;
	const u32 yMask = gxGpuVramYAddressMask(request.vramYAddressExtensionWord) & gx.vramTextureRowMask;
	gx.backend->setRenderTarget(gx.readbackTexture.framebuffer, static_cast<i32>(packedWidth), static_cast<i32>(request.height));
	gx.backend->drawState.disable(GLES2Capability::ScissorTest);
	gx.backend->drawState.disable(GLES2Capability::DepthTest);
	gx.backend->drawState.depthMask(GL_FALSE);
	gx.backend->drawState.disable(GLES2Capability::CullFace);
	gx.backend->drawState.disable(GLES2Capability::Blend);
	gx.backend->drawState.disable(GLES2Capability::Dither);
	gx.backend->drawState.colorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
	gx.backend->drawState.useProgram(gx.readbackProgram);
	glUniform4i(gx.readbackParamsUniform, static_cast<GLint>(request.x), static_cast<GLint>(request.y & yMask),
		kGxGpuVramXAddressPeriod, static_cast<GLint>(yMask + 1u));
	gx.drawTargets.publishReadUniforms(gx.readbackVram);
	gx.drawTargets.bindReadTextures();
	gx.backend->bindFullscreenTriangle();
	glDrawArrays(GL_TRIANGLES, 0, 3);
	const u32 y = request.y & yMask;
	const bool direct = request.x == 0u && request.width == GX_GPU_VRAM_X_ADDRESS_PERIOD
		&& y + request.height <= yMask + 1u;
	u16* const pixels = direct ? vram.data() + y * GX_GPU_VRAM_X_ADDRESS_PERIOD : gx.pixelTransferScratch.data();
	glPixelStorei(GL_PACK_ALIGNMENT, 4);
	glReadPixels(0, 0, static_cast<GLsizei>(packedWidth), static_cast<GLsizei>(request.height), GL_RGBA, GL_UNSIGNED_BYTE, pixels);
	if (direct) return;
	// ES2 lacks PACK_ROW_LENGTH. Scatter the row pairs into physical VRAM,
	// splitting at most once at the right edge.
	const u32 first = std::min(request.width, GX_GPU_VRAM_X_ADDRESS_PERIOD - request.x);
	for (u32 row = 0u; row < request.height; ++row) {
		const u16* source = pixels + row * packedWidth * 2u;
		u16* target = vram.data() + ((y + row) & yMask) * GX_GPU_VRAM_X_ADDRESS_PERIOD;
		std::memcpy(target + request.x, source, first * sizeof(u16));
		if (first < request.width) std::memcpy(target, source + first, (request.width - first) * sizeof(u16));
	}
}

template <bool Profile>
void uploadCpuToVramPayload(OpenGLES2GxGpuState& gx,
		u32 pixelCount,
		GLES2Texture& texture,
		GxCpuToVramUploadProfile* profile) {
	const auto* source = gx.pixelTransferScratch.data();
	const u32 fullRows = pixelCount >> 10u;
	const u32 lastRowWidth = pixelCount & (static_cast<u32>(kGxGpuVramXAddressPeriod) - 1u);
	gx.backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_TRANSFER);
	gx.backend->bindTexture2D(&texture);
	if (fullRows != 0u) {
		glTexSubImage2D(
			GL_TEXTURE_2D,
			0,
			0,
			0,
			kGxGpuVramXAddressPeriod,
			static_cast<GLsizei>(fullRows),
			GL_RGBA,
			GL_UNSIGNED_SHORT_5_5_5_1,
			source);
		if constexpr (Profile) {
			profile->hostCalls += 1u;
			profile->hostBytes += static_cast<u64>(fullRows)
				* static_cast<u64>(kGxGpuVramXAddressPeriod)
				* kGxGpuCpuUploadBytesPerPixel;
		}
		source += static_cast<size_t>(fullRows) * kGxGpuVramXAddressPeriod;
	}
	if (lastRowWidth != 0u) {
		glTexSubImage2D(
			GL_TEXTURE_2D,
			0,
			0,
			static_cast<GLint>(fullRows),
			static_cast<GLsizei>(lastRowWidth),
			1,
			GL_RGBA,
			GL_UNSIGNED_SHORT_5_5_5_1,
			source);
		if constexpr (Profile) {
			profile->hostCalls += 1u;
			profile->hostBytes += static_cast<u64>(lastRowWidth) * kGxGpuCpuUploadBytesPerPixel;
		}
	}
}

u32 executeCpuToVramUpload(OpenGLES2GxGpuState& gx, const GxGpuCommandStorage& commandBuffer,
	u32 commandIndex, GLES2Texture& texture, u32 sourcePixelOffset) {
	const u32 wordStart = commandBuffer.commandWordStart[commandIndex];
	const u32 xyWord = commandBuffer.words[wordStart + 1u];
	const u32 sizeWord = commandBuffer.words[wordStart + 2u];
	const u32 vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const u32 x = gxGpuTransferX(xyWord);
	const u32 y = gxGpuTransferY(xyWord, vramYAddressExtensionWord);
	const u32 width = gxGpuTransferWidth(sizeWord);
	const u32 height = gxGpuTransferHeight(sizeWord);
	const u32 uploadedPixels = gxGpuTransferEmittedPixelCount(width, height, commandBuffer.commandWordCount[commandIndex]);
	const u32 maskBitModeWord = commandBuffer.commandMaskBitModeWord[commandIndex];
	const u32 fullRows = uploadedPixels / width;
	const u32 lastRowWidth = uploadedPixels % width;
	gx.drawTargets.upload(texture, sourcePixelOffset, x, y, width, fullRows,
		lastRowWidth, vramYAddressExtensionWord, maskBitModeWord);
	return uploadedPixels;
}

// Publish every source page before executing any command in this interval.
// Only immutable payload preparation moves: transfer draws, mask tests,
// destination resolves and all dependent primitives still execute in GP0 order.
// The existing texture ring also rotates between intervals; this does not claim
// that an earlier interval has finished on a GLES2 GPU without fences.
template <bool Profile>
void prepareGxGpuCpuUploads(OpenGLES2GxGpuState& gx, const GxGpuCommandStorage& commands, size_t commandLimit) {
	u32 first = gx.processedCommandCount;
	while (first < commandLimit && commands.commandKind[first] != GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM) ++first;
	if (first == commandLimit) return;
	std::chrono::steady_clock::time_point start;
	if constexpr (Profile) start = std::chrono::steady_clock::now();
	u32 pageIndex = 0u, totalPixels = 0u;
	auto& pages = gx.cpuUploadGeneration.pages;
	pages[pageIndex].textureIndex = gx.nextCpuUploadTexture;
	if constexpr (Profile) pages[pageIndex].profile = {};
	for (u32 index = first; index < commandLimit; ++index) {
		if (commands.commandKind[index] != GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM) continue;
		const u32 wordStart = commands.commandWordStart[index];
		const u32 sizeWord = commands.words[wordStart + 2u];
		const u32 pixels = gxGpuTransferEmittedPixelCount(gxGpuTransferWidth(sizeWord), gxGpuTransferHeight(sizeWord),
			commands.commandWordCount[index]);
		if (pixels > GX_GPU_TRANSFER_MAX_PIXEL_COUNT - totalPixels) {
			auto& page = pages[pageIndex];
			uploadCpuToVramPayload<Profile>(gx, totalPixels,
				gx.cpuUploadTextures[page.textureIndex], &page.profile);
			if constexpr (Profile) {
				const auto now = std::chrono::steady_clock::now();
				page.cpuNanoseconds = static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(now - start).count());
				start = now;
			}
			const u32 nextTexture = page.textureIndex + 1u;
			++pageIndex;
			pages[pageIndex].textureIndex = nextTexture == gx.cpuUploadTextures.size() ? 0u : nextTexture;
			if constexpr (Profile) pages[pageIndex].profile = {};
			totalPixels = 0u;
		}
		gx.cpuUploadGeneration.commands[index] = {pageIndex, totalPixels};
		gxGpuPackRgb5A1(gx.pixelTransferScratch.data() + totalPixels, commands.words.data() + wordStart + 3u, pixels);
		totalPixels += pixels;
	}
	auto& page = pages[pageIndex];
	uploadCpuToVramPayload<Profile>(gx, totalPixels,
		gx.cpuUploadTextures[page.textureIndex], &page.profile);
	if constexpr (Profile) page.cpuNanoseconds = static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(
		std::chrono::steady_clock::now() - start).count());
	gx.nextCpuUploadTexture = page.textureIndex + 1u;
	if (gx.nextCpuUploadTexture == gx.cpuUploadTextures.size()) gx.nextCpuUploadTexture = 0u;
}

void uploadCpuToVram(OpenGLES2GxGpuState& gx, const GxGpuCommandStorage& commandBuffer, u32 commandIndex) {
	const auto& span = gx.cpuUploadGeneration.commands[commandIndex];
	const auto& page = gx.cpuUploadGeneration.pages[span.pageIndex];
	auto& texture = gx.cpuUploadTextures[page.textureIndex];
	auto* frame = gx.backend->gxUploadProfile();
	if (frame == nullptr) {
		executeCpuToVramUpload(gx, commandBuffer, commandIndex, texture, span.pixelOffset);
		return;
	}
	GxCpuToVramUploadProfile profile{};
	u64 preparationNanoseconds = 0u;
	if (span.pixelOffset == 0u) {
		// Attribute preparation exactly once, to the page's first logical upload.
		profile = page.profile;
		preparationNanoseconds = page.cpuNanoseconds;
	}
	const auto start = std::chrono::steady_clock::now();
	const u32 uploadedPixels = executeCpuToVramUpload(gx, commandBuffer, commandIndex, texture, span.pixelOffset);
	const u64 elapsedNanoseconds = preparationNanoseconds + static_cast<u64>(std::chrono::duration_cast<std::chrono::nanoseconds>(
		std::chrono::steady_clock::now() - start).count());
	frame->recordCpuToVram(
		static_cast<u64>(uploadedPixels) * sizeof(u16),
		profile.hostCalls,
		profile.hostBytes,
		elapsedNanoseconds);
}

void copyVramToVram(OpenGLES2GxGpuState& gx, const GxGpuCommandStorage& commands, u32 index) {
	// Keep the write attachment apart from the source sampler for every
	// latch, even when the two rectangles overlap or cross a VRAM seam.
	submitGxGpuVramCopy(commands, index, gx.vramTextureRowMask,
		[&](u32 x, u32 y, u32 width, u32 height, u32 ext) {
			gx.drawTargets.selectCopy(x, y, width, height, ext);
		},
		[&](u32 sx, u32 sy, u32 x, u32 y, u32 width, u32 height, u32 mask, u32 ext, u32 feedbackX) {
			gx.drawTargets.copy(gx.inputReads, sx, sy, x, y, width, height, ext, feedbackX, mask);
		});
}

void drawPrimitiveBatch(OpenGLES2GxGpuState& gx, const GxGpuPrimitiveBatch& batch) {
	const auto& rect = batch.bounds;
	const i32 firstBand = rect.top & ~gx.vramTextureRowMask;
	// A primitive crossing the installed Y seam still samples one image.
	// Selecting another attachment between bands could publish its first
	// half to the base before the second half has read its source.
	const bool wrapped = rect.bottom > firstBand + gx.vramTextureRows;
	const GxGpuVramCopyRect region{rect.left, wrapped ? 0 : rect.top - firstBand,
		rect.right, wrapped ? gx.vramTextureRows : rect.bottom - firstBand};
	const bool clear = gx.drawTargets.select(region, !wrapped && batch.clearIndices);
	const u32 skip = clear ? batch.clearIndices : 0u;
	if (clear) {
		gx.drawTargets.clear(batch.clearWord);
		gx.drawTargets.markDrawn(region);
		if (skip == batch.indexCount) return;
	}

	const auto& state = batch.state;
	const bool textured = state.material == GxGpuMaterial::Textured;
	const bool shaderBlend = state.renderMode == GxGpuRenderMode::ShaderBlend;
	auto& program = gx.rasterPrograms.select(*gx.backend, state);
	const auto read = gx.backend->framebufferRead();
	const bool barrier = shaderBlend && read == GLES2FramebufferRead::TextureBarrier;
	const auto bounds = std::span{gx.geometry.bounds}.subspan(batch.firstPrimitive, batch.primitiveCount);
	auto& draw = gx.backend->drawState;
	const auto* indices = reinterpret_cast<const void*>((batch.firstIndex + skip) * sizeof(u16));
	draw.bindBuffer(GL_ELEMENT_ARRAY_BUFFER, gx.indexBuffer);
	const auto& target = gx.drawTargets.bounds();
	auto& color = gx.drawTargets.color();
	for (i32 band = firstBand; band < rect.bottom; band += gx.vramTextureRows) {
		const GxGpuVramCopyRect physical{rect.left, std::max(rect.top, band) - band,
			rect.right, std::min(rect.bottom, band + gx.vramTextureRows) - band};
		gx.drawTargets.bind(band);
		draw.disable(GLES2Capability::DepthTest);
		draw.depthMask(GL_FALSE);
		draw.disable(GLES2Capability::CullFace);
		program.bind(*gx.backend, batch, target, color, gx.vertexBuffer, band);
		if (textured || (shaderBlend && read == GLES2FramebufferRead::Sample)) {
			gx.backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_SAMPLE);
			gx.backend->bindTexture2D(&gx.vramTexture);
		}
		if (barrier) {
			gx.backend->setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_DESTINATION);
			gx.backend->bindTexture2D(&color);
		}
		draw.enable(GLES2Capability::ScissorTest);
		draw.scissor(physical.left - target.left, physical.top - target.top,
			physical.right - physical.left, physical.bottom - physical.top);
		switch (state.renderMode) {
			case GxGpuRenderMode::Opaque:
				gx.drawTargets.bindOpaque(state.maskBitMode);
				break;
			case GxGpuRenderMode::ShaderBlend:
				draw.disable(GLES2Capability::Blend);
				if (barrier) gx.backend->textureBarrier();
				break;
			case GxGpuRenderMode::TwoPass:
				gx.drawTargets.bindOpaque(state.maskBitMode);
				glUniform1i(program.blendClass, 0);
				glDrawElements(GL_TRIANGLES, batch.indexCount, GL_UNSIGNED_SHORT, indices);
				glUniform1i(program.blendClass, 1);
				[[fallthrough]];
			case GxGpuRenderMode::Hardware:
				gx.drawTargets.bindHardwareBlend(state);
				break;
		}
		glDrawElements(GL_TRIANGLES, batch.indexCount - skip, GL_UNSIGNED_SHORT, indices);
		if (clear) return;
		for (const auto& primitive : bounds) {
			const GxGpuVramCopyRect damage{primitive.left, std::max(primitive.top, band) - band,
				primitive.right, std::min(primitive.bottom, band + gx.vramTextureRows) - band};
			if (damage.top < damage.bottom) gx.drawTargets.markDrawn(damage);
		}
	}
}

// A dependency ends at the next read-after-write or transfer, not at a
// material switch. Publish all independent sampler demands together before
// binding the first target; do not interrupt a tile pass for each sprite.
u32 synchronizePrimitiveInputs(OpenGLES2GxGpuState& gx, u32 first) {
	const auto& geometry = gx.geometry;
	const bool dirty = gx.drawTargets.hasDirtyTargets();
	u32 next = first;
	do {
		const auto& batch = geometry.batches[next++];
		if (!dirty) continue;
		const auto& state = batch.state;
		if (state.renderMode == GxGpuRenderMode::ShaderBlend && gx.backend->framebufferRead() == GLES2FramebufferRead::Sample) {
			for (const auto& bounds : std::span{geometry.bounds}.subspan(batch.firstPrimitive, batch.primitiveCount))
				gx.inputReads.mark(GxGpuVramCells::rectangle(bounds.left, bounds.top, bounds.right, bounds.bottom,
					gx.vramTextureRowMask));
		}
		if (state.material == GxGpuMaterial::Textured) {
			for (const auto& read : std::span{geometry.reads}.subspan(batch.firstPrimitive, batch.primitiveCount)) {
				gx.inputReads.mark(read.texels());
				if (read.clutCount) gx.inputReads.mark(read.palette());
			}
		}
	} while (next < geometry.batchCount && geometry.batches[next].state.material != GxGpuMaterial::Transfer &&
		!geometry.batches[next].readBarrier);
	if (!gx.inputReads.empty()) gx.drawTargets.synchronizeSource(gx.inputReads);
	return next;
}

void executeNewGxGpuCommands(OpenGLES2GxGpuState& gx, const GxGpuCommandStorage& commandBuffer, size_t commandLimit) {
	if (gx.backend->profilesGxUploads()) prepareGxGpuCpuUploads<true>(gx, commandBuffer, commandLimit);
	else prepareGxGpuCpuUploads<false>(gx, commandBuffer, commandLimit);
	auto& geometry = gx.geometry;
	geometry.commandIndex = gx.processedCommandCount;
	geometry.segment = 1u;
	const auto read = gx.backend->framebufferRead();
	const bool coherentFetch = read == GLES2FramebufferRead::ArmFetch || read == GLES2FramebufferRead::ExtFetch;
	while (geometry.commandIndex < commandLimit) {
		geometry.build(commandBuffer, commandLimit, gx.vramTextureRowMask, coherentFetch);
		if (geometry.indexCount) {
			// Orphan both streams together. Partial updates synchronize with
			// outstanding tile jobs on Mali; only upload the emitted ranges.
			auto& draw = gx.backend->drawState;
			draw.bindBuffer(GL_ARRAY_BUFFER, gx.vertexBuffer);
			glBufferData(GL_ARRAY_BUFFER, geometry.vertexBytes, geometry.vertices.data(), GL_STREAM_DRAW);
			draw.bindBuffer(GL_ELEMENT_ARRAY_BUFFER, gx.indexBuffer);
			glBufferData(GL_ELEMENT_ARRAY_BUFFER, geometry.indexCount * sizeof(u16), geometry.indices.data(), GL_STREAM_DRAW);
		}
		for (u32 i = 0u; i < geometry.batchCount;) {
			const auto& batch = geometry.batches[i];
			if (batch.state.material == GxGpuMaterial::Transfer) {
				const u32 index = batch.transferIndex;
				if (commandBuffer.commandKind[index] == GX_GPU_COMMAND_COPY_VRAM_TO_VRAM)
					copyVramToVram(gx, commandBuffer, index);
				else
					uploadCpuToVram(gx, commandBuffer, index);
				++i;
			} else {
				const u32 end = synchronizePrimitiveInputs(gx, i);
				while (i < end) drawPrimitiveBatch(gx, geometry.batches[i++]);
			}
		}
	}
	gx.processedCommandCount = commandLimit;
}

} // namespace

void OpenGLES2Backend::executeGxGpuCommands(const GxGpuCommandRange& commands) {
	auto& gx = *m_gx_gpu;
	if (gx.processedCommandSerial != commands.serial) {
		gx.processedCommandCount = commands.first;
		gx.processedCommandSerial = commands.serial;
	}
	const bool upload = gx.vramSerial != commands.vramSerial;
	const bool draw = gx.processedCommandCount < commands.end;
	if (!upload && !draw) return;
#if BMSX_PLATFORM_SNESMINI
	gx.checkpointReaders.acquire();
#endif
	if (upload) {
		uploadGxGpuVram(gx, commands.vram);
		gx.vramSerial = commands.vramSerial;
	}
	if (!draw) return;
	// Drains/readbacks can run before beginFrame, after the frontend used the
	// context. These are GX invariants, independent of the selected primitive.
	gx.backend->drawState.disable(GLES2Capability::Dither);
	gx.backend->drawState.disable(GLES2Capability::StencilTest);
	gx.backend->drawState.colorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
	executeNewGxGpuCommands(gx, *commands.storage, commands.end);
}

void OpenGLES2Backend::renderGxGpuScanout(const GxGpuPipelineState&,
	const GxGpuPcrtcScanout& scanout, TextureHandle target, bool) {
	m_gx_gpu->scanout.draw(*this, m_gx_gpu->drawTargets, framebufferName(target), scanout);
}

void OpenGLES2Backend::executeGxGpuPresentation(const GxGpuDeviceOutput& output) {
	invalidateContextState();
	executeGxGpuCommands({output, output.commandBuffer.presentCommandCount});
}

void OpenGLES2Backend::executeGxGpuReadback(const GxGpuCommandRange& commands, const GxGpuReadbackRequest& readback) {
	executeGxGpuCommands(commands);
	readGxGpuVram(*m_gx_gpu, readback, commands.vram);
}

void OpenGLES2Backend::executeGxGpuReadback(GxGpu& gxGpu) {
	const auto& output = gxGpu.readDeviceOutput();
	executeGxGpuReadback({output, output.commandBuffer.commandCount}, output.readbackPort.request());
	output.readbackPort.completeReadback();
	gxGpu.retireExecutedCommands();
}

void OpenGLES2Backend::executeGxGpuCommandDrain(GxGpu& gxGpu) {
	const GxGpuDeviceOutput& output = gxGpu.readDeviceOutput();
	executeGxGpuCommands({output, output.commandBuffer.commandCount});
	gxGpu.retireExecutedCommands();
}

void OpenGLES2Backend::prepareGxGpuVramCapture(GxGpu& gxGpu, GxGpuVramCapture destination) {
	OpenGLES2GxGpuState& gx = *m_gx_gpu;
	const GxGpuDeviceOutput& output = gxGpu.readVramCaptureOutput();
	executeGxGpuCommands({output, output.commandBuffer.commandCount});
	if (destination == GxGpuVramCapture::Snapshot) {
		const auto dirty = gx.drawTargets.takeSnapshotDamage();
		if (dirty.right > dirty.left && dirty.bottom > dirty.top) {
			const GxGpuReadbackRequest request{static_cast<u32>(dirty.left), static_cast<u32>(dirty.top),
				static_cast<u32>(dirty.right - dirty.left), static_cast<u32>(dirty.bottom - dirty.top), 1u};
			readGxGpuVram(gx, request, output.vram);
		}
	}
	if (output.commandBuffer.commandCount != 0u) gxGpu.retireExecutedCommands();
}

// A history slot keeps rendered VRAM in a texture of its own.
void OpenGLES2Backend::captureGxGpuVramCheckpoint(size_t slot) {
	OpenGLES2GxGpuState& gx = *m_gx_gpu;
	if (!gx.drawTargets.captureCheckpoint(slot)) return;
#if BMSX_PLATFORM_SNESMINI
	// On the Mali-400 a later write can overtake a pending texture read.
	// Let CPU history capture overlap the copy; wait at the next VRAM write.
	gx.checkpointReaders.submitted();
	glFlush();
#endif
}

void OpenGLES2Backend::restoreGxGpuVramCheckpoint(size_t slot) {
	OpenGLES2GxGpuState& gx = *m_gx_gpu;
#if BMSX_PLATFORM_SNESMINI
	gx.checkpointReaders.acquire();
#endif
	gx.drawTargets.restoreCheckpoint(slot);
}

void OpenGLES2Backend::releaseGxGpuVramCheckpoints() {
	m_gx_gpu->drawTargets.releaseCheckpoints();
}

} // namespace bmsx
