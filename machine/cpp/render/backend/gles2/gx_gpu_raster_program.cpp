#include "render/backend/gles2/gx_gpu_raster_program.h"

#include "render/backend/gles2/backend.h"
#include "render/backend/gles2/gx_gpu_draw_targets.h"
#include "render/backend/gles2/shaders/gx_gpu_shaders.h"
#include "render/backend/gles2/texture_units.h"
#include "render/backend/gx_gpu_render_rules.h"

#include <bit>
#include <cstdio>

namespace bmsx {
namespace {
constexpr GLuint kPosition = 0u, kColor = 1u, kUv = 2u, kSource = 3u;
constexpr GLuint kDx = 4u, kDy = 5u, kUvLow = 6u, kUvHigh = 7u;
constexpr std::array<GLES2AttributeBinding, 8> kAttributes{{
	{kPosition, "a_position"}, {kColor, "a_color"}, {kUv, "a_uv"}, {kSource, "a_textureSource"},
	{kDx, "a_dx"}, {kDy, "a_dy"}, {kUvLow, "a_uvLow"}, {kUvHigh, "a_uvHigh"},
}};
} // namespace

void GxGpuRasterPrograms::initialize(OpenGLES2Backend& backend, const char* vramDefines) {
	std::snprintf(m_defines, sizeof(m_defines), "%s#define GX_GPU_RASTER_VIEWPORT_EXTENT %d\n",
		vramDefines, GxGpuDrawTargets::kViewportExtent);
	m_vertexShaders[0] = backend.compileShader(GL_VERTEX_SHADER, kGxGpuFillVertexShader, "gx_gpu_fill", "vertex", m_defines);
	m_vertexShaders[1] = backend.compileShader(GL_VERTEX_SHADER, kGxGpuTexturedVertexShader, "gx_gpu_textured", "vertex", m_defines);
	m_vertexShaders[2] = backend.compileShader(GL_VERTEX_SHADER, kGxGpuLineVertexShader, "gx_gpu_line", "vertex", m_defines);
	for (u32 planes = GX_PLANE_RGB; planes <= GX_PLANE_SPRITE; ++planes) {
		char defines[512];
		std::snprintf(defines, sizeof(defines), "%s#define GX_GPU_PLANES %u\n", m_defines, planes);
		m_vertexShaders[2 + planes] = backend.compileShader(GL_VERTEX_SHADER, kGxGpuPolygonVertexShader, "gx_gpu_polygon", "vertex", defines);
	}
}

void GxGpuRasterPrograms::shutdown() {
	for (const auto& program : m_programs) {
		if (program.id) glDeleteProgram(program.id);
	}
	for (GLuint vertex : m_vertexShaders) glDeleteShader(vertex);
}

GxGpuRasterProgram& GxGpuRasterPrograms::select(OpenGLES2Backend& backend, const GxGpuBatchState& state) {
	const bool textured = state.material == GxGpuMaterial::Textured;
	const bool line = state.material == GxGpuMaterial::Line;
	const bool interlace = state.skippedLineParity != GX_GPU_SKIPPED_LINE_NONE;
	const bool shaderBlend = state.renderMode == GxGpuRenderMode::ShaderBlend;
	const bool split = state.renderMode == GxGpuRenderMode::TwoPass;
	const bool quarter = state.blendMode == 3;
	bool holes = false;
	if (state.textureWindow) {
		const u32 x = gxGpuTextureWindowAndX(state.textureWindow), y = gxGpuTextureWindowAndY(state.textureWindow);
		holes = (x & (x + 1u)) || (y & (y + 1u));
	}
	const u32 source = textured
		? 6u + (state.textureMode * 2u + holes) * kTextureSources
			+ (state.planes == GX_PLANE_BOTH ? 9u : (state.planes >> 1u) * 3u) + (state.rawTexture ? 2u : state.dither)
		: (line ? 2u : state.planes ? 4u : 0u) + state.dither;
	const u32 output = shaderBlend ? 4u : split * 2u + quarter;
	auto& program = m_programs[(source * kOutputs + output) * kFields + interlace];
	if (program.id) return program;

	const auto read = backend.framebufferRead();
	const char* destination = !shaderBlend ? ""
		: read == GLES2FramebufferRead::ArmFetch ? "#define GX_GPU_FRAMEBUFFER_FETCH_ARM 1\n"
		: read == GLES2FramebufferRead::ExtFetch ? "#define GX_GPU_FRAMEBUFFER_FETCH_EXT 1\n"
		: read == GLES2FramebufferRead::TextureBarrier ? "#define GX_GPU_TEXTURE_BARRIER 1\n" : "";
	char defines[768], label[48];
	std::snprintf(defines, sizeof(defines), "%s%s"
		"#define GX_GPU_TEXTURE_MODE %d\n#define GX_GPU_RAW_TEXTURE %d\n#define GX_GPU_PLANES %d\n"
		"#define GX_GPU_WINDOW_HOLES %d\n#define GX_GPU_DITHER %d\n#define GX_GPU_INTERLACED %d\n"
		"#define GX_GPU_SHADER_BLEND %d\n#define GX_GPU_SPLIT %d\n#define GX_GPU_QUARTER %d\n",
		m_defines, destination, state.textureMode, state.rawTexture, state.planes, holes, state.dither, interlace, shaderBlend, split, quarter);
	std::snprintf(label, sizeof(label), "gx_gpu_raster_%u_%u_%d", source, output, interlace);
	program.id = backend.buildProgramWithVertexShader(m_vertexShaders[state.planes ? 2 + state.planes : static_cast<u8>(state.material)],
		textured ? kGxGpuTexturedFragmentShader : line ? kGxGpuLineFragmentShader : kGxGpuFillFragmentShader,
		label, defines, kAttributes);
	backend.drawState.useProgram(program.id);
	program.target = glGetUniformLocation(program.id, "u_target");
	program.control = glGetUniformLocation(program.id, "u_control");
	if (shaderBlend && (read == GLES2FramebufferRead::Sample || read == GLES2FramebufferRead::TextureBarrier)) {
		glUniform1i(glGetUniformLocation(program.id, "u_destination"),
			read == GLES2FramebufferRead::TextureBarrier ? GLES2_TEXTURE_UNIT_GX_DESTINATION : GLES2_TEXTURE_UNIT_GX_SAMPLE);
	}
	if (textured) {
		glUniform1i(glGetUniformLocation(program.id, "u_vram"), GLES2_TEXTURE_UNIT_GX_SAMPLE);
		if (split) program.blendClass = glGetUniformLocation(program.id, "u_blendClass");
		program.textureWindow = glGetUniformLocation(program.id, "u_textureWindow");
		glUniform4f(program.textureWindow, 256, 256, 0, 0);
		if (holes) {
			program.holesX = glGetUniformLocation(program.id, "u_windowHolesX");
			program.holesY = glGetUniformLocation(program.id, "u_windowHolesY");
		}
	}
	return program;
}

void GxGpuRasterProgram::bind(OpenGLES2Backend& backend, const GxGpuPrimitiveBatch& batch,
	const GxGpuVramCopyRect& bounds, const GLES2Texture& color, GLuint vertexBuffer, i32 band) {
	const auto& state = batch.state;
	const u32 offset = batch.vertexOffset;
	const GLsizei stride = batch.vertexStride;
	auto& draw = backend.drawState;
	draw.useProgram(id);
	if (target != -1) {
		const std::array<i32, 4> rect{bounds.left, bounds.top, color.width, color.height};
		if (targetRect != rect) {
			glUniform4iv(target, 1, rect.data());
			targetRect = rect;
		}
	}
	if (maskBitMode != state.maskBitMode || skippedLineParity != state.skippedLineParity || bandY != band) {
		maskBitMode = state.maskBitMode;
		skippedLineParity = state.skippedLineParity;
		bandY = band;
		glUniform4i(control, gxGpuMaskBitSetWhileDrawing(maskBitMode), gxGpuMaskBitCheckBeforeDraw(maskBitMode), skippedLineParity, bandY);
	}
	draw.bindBuffer(GL_ARRAY_BUFFER, vertexBuffer);
	draw.enableVertexAttribArray(kPosition);
	if (state.planes) {
		using Vertex = GxGpuPlaneOrigin;
		draw.vertexAttribPointer(kPosition, 4, GL_SHORT, GL_FALSE, stride, reinterpret_cast<const void*>(offset));
		if (!state.rawTexture) {
			draw.enableVertexAttribArray(kColor);
			draw.vertexAttribPointer(kColor, 3, GL_UNSIGNED_BYTE, GL_FALSE, stride,
				reinterpret_cast<const void*>(offset + offsetof(Vertex, color)));
		}
		if (state.material == GxGpuMaterial::Textured) {
			draw.enableVertexAttribArray(kUv);
			draw.vertexAttribPointer(kUv, 4, GL_UNSIGNED_SHORT, GL_FALSE, stride,
				reinterpret_cast<const void*>(offset + offsetof(Vertex, pageU)));
		}
		draw.enableVertexAttribArray(kDx);
		if (state.planes == GX_PLANE_SPRITE) {
			draw.vertexAttribPointer(kDx, 2, GL_SHORT, GL_FALSE, stride,
				reinterpret_cast<const void*>(offset + offsetof(GxGpuSpritePolygonVertex, du)));
		} else {
			draw.enableVertexAttribArray(kDy);
			draw.vertexAttribPointer(kDx, 4, GL_UNSIGNED_SHORT, GL_FALSE, stride,
				reinterpret_cast<const void*>(offset + offsetof(GxGpuPolygonVertex, dx)));
			draw.vertexAttribPointer(kDy, 4, GL_UNSIGNED_SHORT, GL_FALSE, stride,
				reinterpret_cast<const void*>(offset + offsetof(GxGpuPolygonVertex, dy)));
		}
		if (state.planes == GX_PLANE_BOTH) {
			draw.enableVertexAttribArray(kUvLow);
			draw.enableVertexAttribArray(kUvHigh);
			draw.vertexAttribPointer(kUvLow, 4, GL_UNSIGNED_SHORT, GL_FALSE, stride,
				reinterpret_cast<const void*>(offset + offsetof(GxGpuShadedTextureVertex, dudx)));
			draw.vertexAttribPointer(kUvHigh, 2, GL_UNSIGNED_SHORT, GL_FALSE, stride,
				reinterpret_cast<const void*>(offset + offsetof(GxGpuShadedTextureVertex, highX)));
		}
	} else if (state.material == GxGpuMaterial::Solid) {
		using Vertex = GxGpuSolidVertex;
		draw.vertexAttribPointer(kPosition, 2, GL_FLOAT, GL_FALSE, stride, reinterpret_cast<const void*>(offset));
		draw.enableVertexAttribArray(kColor);
		draw.vertexAttribPointer(kColor, 3, GL_UNSIGNED_BYTE, GL_FALSE, stride,
			reinterpret_cast<const void*>(offset + offsetof(Vertex, color)));
	} else {
		using Vertex = GxGpuTexturedVertex;
		const bool line = state.material == GxGpuMaterial::Line;
		draw.vertexAttribPointer(kPosition, 2, GL_SHORT, GL_FALSE, stride, reinterpret_cast<const void*>(offset));
		draw.enableVertexAttribArray(kUv);
		draw.vertexAttribPointer(kUv, line ? 4 : 2, line ? GL_SHORT : GL_FLOAT, GL_FALSE, stride,
			reinterpret_cast<const void*>(offset + offsetof(Vertex, u)));
		draw.enableVertexAttribArray(kSource);
		draw.vertexAttribPointer(kSource, 4, GL_UNSIGNED_SHORT, GL_FALSE, stride,
			reinterpret_cast<const void*>(offset + offsetof(Vertex, source)));
		if (!state.rawTexture) {
			draw.enableVertexAttribArray(kColor);
			draw.vertexAttribPointer(kColor, 4, GL_UNSIGNED_BYTE, GL_FALSE, stride,
				reinterpret_cast<const void*>(offset + offsetof(Vertex, color)));
		}
	}
	if (state.material == GxGpuMaterial::Textured) {
		if (window != state.textureWindow) {
			window = state.textureWindow;
			const u32 x = gxGpuTextureWindowAndX(window), y = gxGpuTextureWindowAndY(window);
			const u32 width = std::bit_ceil(x + 1u), height = std::bit_ceil(y + 1u);
			glUniform4f(textureWindow, width, height,
				gxGpuTextureWindowOrX(window) >> gxGpuTextureWordShift(state.textureMode), gxGpuTextureWindowOrY(window));
			if (holesX != -1) {
				const u32 mx = width - 1u - x, my = height - 1u - y;
				glUniform4f(holesX, mx & 8u, mx & 16u, mx & 32u, mx & 64u);
				glUniform4f(holesY, my & 8u, my & 16u, my & 32u, my & 64u);
			}
		}
	}
}

} // namespace bmsx
