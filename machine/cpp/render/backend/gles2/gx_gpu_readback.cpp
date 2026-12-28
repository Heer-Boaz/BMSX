#include "render/backend/gles2/gx_gpu_readback.h"

#include "machine/devices/gx/gpu_readback.h"
#include "render/backend/gles2/shaders/gx_gpu_shaders.h"
#include "render/backend/gles2/texture_units.h"
#include "spec/gx/vram.h"

#include <algorithm>
#include <cstring>

namespace bmsx {

void GxGpuReadback::initialize(OpenGLES2Backend& backend, GLuint vertex, const char* defines) {
	m_program = backend.buildProgramWithVertexShader(vertex, kGxGpuReadbackFragmentShader,
		"gx_gpu_readback", defines, GLES2_FULLSCREEN_ATTRIBUTES);
	m_params = glGetUniformLocation(m_program, "u_readback");
	backend.drawState.useProgram(m_program);
	m_vram.initialize(m_program);

	m_texture.generation = backend.contextGeneration();
	m_texture.width = GX_GPU_VRAM_X_ADDRESS_PERIOD / 2;
	m_texture.height = static_cast<i32>(backend.gxGpuVramTextureRows());
	glGenTextures(1, &m_texture.id);
	backend.setActiveTextureUnit(GLES2_TEXTURE_UNIT_GX_SCANOUT);
	backend.bindTexture2D(&m_texture);
#if BMSX_PLATFORM_SNESMINI
	m_image.import(m_texture.width, m_texture.height, MALI_ARGB8888, MaliMappedImage::Direction::Readback);
#else
	glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA, m_texture.width, m_texture.height, 0, GL_RGBA, GL_UNSIGNED_BYTE, nullptr);
#endif
	applyGLES2TextureParams(RGBA8_LINEAR_TEXTURE_PARAMS);
	backend.framebufferName(&m_texture);
}

void GxGpuReadback::shutdown() {
	glDeleteFramebuffers(1, &m_texture.framebuffer);
	glDeleteTextures(1, &m_texture.id);
	glDeleteProgram(m_program);
}

void GxGpuReadback::download(OpenGLES2Backend& backend, GxGpuDrawTargets& targets,
		const GxGpuReadbackRequest& request, std::span<u16> vram, [[maybe_unused]] std::span<u16> staging) {
	// Keep rows independent: no large linear indices or divisions in a
	// mediump fragment shader, even for full VRAM.
	constexpr u32 pitch = GX_GPU_VRAM_X_ADDRESS_PERIOD;
	const u32 packedWidth = (request.width + 1u) >> 1u;
	const u32 yMask = gxGpuVramYAddressMask(request.vramYAddressExtensionWord) & (m_texture.height - 1u);
	const u32 y = request.y & yMask;
	backend.setRenderTarget(m_texture.framebuffer, static_cast<i32>(packedWidth), static_cast<i32>(request.height));
	backend.drawState.disable(GLES2Capability::ScissorTest);
	backend.drawState.disable(GLES2Capability::DepthTest);
	backend.drawState.depthMask(GL_FALSE);
	backend.drawState.disable(GLES2Capability::CullFace);
	backend.drawState.disable(GLES2Capability::Blend);
	backend.drawState.disable(GLES2Capability::Dither);
	backend.drawState.colorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
	backend.drawState.useProgram(m_program);
	glUniform4i(m_params, static_cast<GLint>(request.x), static_cast<GLint>(y),
		static_cast<GLint>(pitch), static_cast<GLint>(yMask + 1u));
	targets.publishReadUniforms(m_vram);
	targets.bindReadTextures();
	backend.bindFullscreenTriangle();
	glDrawArrays(GL_TRIANGLES, 0, 3);

	const bool direct = request.x == 0u && request.width == pitch && y + request.height <= yMask + 1u;
#if BMSX_PLATFORM_SNESMINI
	// GLES2 on Mali-400 has no pixel-pack buffers. Render directly into a
	// persistently mapped dma-buf; no driver detile or RGBA conversion.
	const auto* pixels = static_cast<const u16*>(m_image.read(packedWidth, request.height));
	constexpr u32 stride = pitch;
	if (direct) {
		std::memcpy(vram.data() + y * pitch, pixels, request.height * pitch * sizeof(u16));
		return;
	}
#else
	// GLES2 lacks PACK_ROW_LENGTH. A full-width read needs no staging.
	const u32 stride = packedWidth * 2u;
	u16* const pixels = direct ? vram.data() + y * pitch : staging.data();
	glPixelStorei(GL_PACK_ALIGNMENT, 4);
	glReadPixels(0, 0, static_cast<GLsizei>(packedWidth), static_cast<GLsizei>(request.height), GL_RGBA, GL_UNSIGNED_BYTE, pixels);
	if (direct) return;
#endif
	const u32 first = std::min(request.width, pitch - request.x);
	for (u32 row = 0u; row < request.height; ++row) {
		const u16* source = pixels + row * stride;
		u16* target = vram.data() + ((y + row) & yMask) * pitch;
		std::memcpy(target + request.x, source, first * sizeof(u16));
		if (first < request.width) std::memcpy(target, source + first, (request.width - first) * sizeof(u16));
	}
}

} // namespace bmsx
