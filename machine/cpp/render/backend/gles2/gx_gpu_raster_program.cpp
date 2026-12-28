#include "render/backend/gles2/gx_gpu_raster_program.h"

#include "render/backend/gles2/backend.h"
#include "render/backend/gles2/shaders/gx_gpu_shaders.h"
#include "render/backend/gles2/texture_units.h"
#include "render/backend/gx_gpu_render_rules.h"

namespace bmsx {
namespace {
constexpr GLuint kPosition = 0u, kColor = 1u, kUv = 2u, kSource = 3u;
constexpr std::array<GLES2AttributeBinding, 4> kAttributes{{
	{kPosition, "a_position"}, {kColor, "a_color"}, {kUv, "a_uv"}, {kSource, "a_textureSource"},
}};
} // namespace

void GxGpuRasterProgram::initialize(OpenGLES2Backend& backend, bool textured,
	const char* label, const char* defines) {
	id = backend.buildProgram(textured ? kGxGpuTexturedVertexShader : kGxGpuFillVertexShader,
		textured ? kGxGpuTexturedFragmentShader : kGxGpuFillFragmentShader, label, defines, kAttributes);
	target.initialize(id);
	backend.drawState.useProgram(id);
	glUniform1i(glGetUniformLocation(id, "u_destination"),
		backend.framebufferRead() == GLES2FramebufferRead::TextureBarrier ? GLES2_TEXTURE_UNIT_GX_DESTINATION : GLES2_TEXTURE_UNIT_GX_SAMPLE);
	quarterForeground = glGetUniformLocation(id, "u_quarterForeground");
	checkMaskBit = glGetUniformLocation(id, "u_checkMaskBit");
	setMaskBit = glGetUniformLocation(id, "u_setMaskBit");
	ditherEnable = glGetUniformLocation(id, "u_ditherEnable");
	skippedLineParity = glGetUniformLocation(id, "u_skippedLineParity");
	if (textured) {
		glUniform1i(glGetUniformLocation(id, "u_vram"), GLES2_TEXTURE_UNIT_GX_SAMPLE);
		blendClass = glGetUniformLocation(id, "u_blendClass");
		rasterPhase = glGetUniformLocation(id, "u_rasterPhase");
		textureMode = glGetUniformLocation(id, "u_textureMode");
		rawTexture = glGetUniformLocation(id, "u_rawTexture");
		textureWindowAnd = glGetUniformLocation(id, "u_textureWindowAnd");
		textureWindowOr = glGetUniformLocation(id, "u_textureWindowOr");
		// All other zero-valued state maps to the initial linked uniform value.
		glUniform2i(textureWindowAnd, 255, 255);
	}
}

void GxGpuRasterProgram::bind(OpenGLES2Backend& backend, const GxGpuPrimitiveBatch& batch,
	const GxGpuVramCopyRect& bounds, GLuint vertexBuffer) {
	const auto& state = batch.state;
	const u32 offset = batch.vertexOffset;
	auto& draw = backend.drawState;
	draw.useProgram(id);
	target.write(bounds.left, bounds.top, bounds.right - bounds.left, bounds.bottom - bounds.top);
	if (state.renderMode == GxGpuRenderMode::ShaderBlend &&
		gxGpuMaskBitCheckBeforeDraw(previous.maskBitMode) != gxGpuMaskBitCheckBeforeDraw(state.maskBitMode))
		glUniform1i(checkMaskBit, gxGpuMaskBitCheckBeforeDraw(state.maskBitMode));
	if (gxGpuMaskBitSetWhileDrawing(previous.maskBitMode) != gxGpuMaskBitSetWhileDrawing(state.maskBitMode))
		glUniform1i(setMaskBit, gxGpuMaskBitSetWhileDrawing(state.maskBitMode));
	if (previous.skippedLineParity != state.skippedLineParity) glUniform1i(skippedLineParity, state.skippedLineParity);
	if ((previous.blendMode == 3u) != (state.blendMode == 3u))
		glUniform1i(quarterForeground, state.blendMode == 3u);
	if (previous.renderMode == GxGpuRenderMode::TwoPass && state.renderMode != GxGpuRenderMode::TwoPass)
		glUniform1i(blendClass, 0);
	if (previous.dither != state.dither) glUniform1i(ditherEnable, state.dither);
	draw.bindBuffer(GL_ARRAY_BUFFER, vertexBuffer);
	draw.enableVertexAttribArray(kPosition);
	if (state.material == GxGpuMaterial::Solid) {
		using Vertex = GxGpuSolidVertex;
		draw.vertexAttribPointer(kPosition, 2, GL_FLOAT, GL_FALSE, sizeof(Vertex), reinterpret_cast<const void*>(offset));
		draw.enableVertexAttribArray(kColor);
		draw.vertexAttribPointer(kColor, 3, GL_UNSIGNED_BYTE, GL_FALSE, sizeof(Vertex),
			reinterpret_cast<const void*>(offset + offsetof(Vertex, color)));
	} else {
		using Vertex = GxGpuTexturedVertex;
		if (previous.polygon != state.polygon) glUniform1f(rasterPhase, state.polygon ? 0.5f : 0.0f);
		draw.vertexAttribPointer(kPosition, 2, GL_SHORT, GL_FALSE, sizeof(Vertex), reinterpret_cast<const void*>(offset));
		draw.enableVertexAttribArray(kUv);
		draw.vertexAttribPointer(kUv, 4, GL_SHORT, GL_FALSE, sizeof(Vertex),
			reinterpret_cast<const void*>(offset + offsetof(Vertex, u)));
		draw.enableVertexAttribArray(kSource);
		draw.vertexAttribPointer(kSource, 4, GL_UNSIGNED_SHORT, GL_FALSE, sizeof(Vertex),
			reinterpret_cast<const void*>(offset + offsetof(Vertex, source)));
		if (state.material == GxGpuMaterial::Textured) {
			if (previous.textureMode != state.textureMode) glUniform1i(textureMode, state.textureMode);
			if (previous.rawTexture != state.rawTexture) glUniform1i(rawTexture, state.rawTexture);
			if (previous.textureWindow != state.textureWindow) {
				glUniform2i(textureWindowAnd, gxGpuTextureWindowAndX(state.textureWindow), gxGpuTextureWindowAndY(state.textureWindow));
				glUniform2i(textureWindowOr, gxGpuTextureWindowOrX(state.textureWindow), gxGpuTextureWindowOrY(state.textureWindow));
			}
			draw.enableVertexAttribArray(kColor);
			draw.vertexAttribPointer(kColor, 3, GL_UNSIGNED_BYTE, GL_FALSE, sizeof(Vertex),
				reinterpret_cast<const void*>(offset + offsetof(Vertex, color)));
		}
	}
	previous = state;
}
} // namespace bmsx
