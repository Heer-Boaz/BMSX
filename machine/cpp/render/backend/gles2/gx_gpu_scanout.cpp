#include "render/backend/gles2/gx_gpu_scanout.h"

#include "machine/devices/gx/gpu_pcrtc.h"
#include "render/backend/gles2/shaders/gx_gpu_shaders.h"
#include "render/presentation_chain.h"
#include <algorithm>
#include <bit>
#include <cstdio>

namespace bmsx {

// Ten fractional bits retain half-pixel centres within this viewport.
static constexpr u32 kScanoutExtent = 1u << 10;

void GxGpuScanout::initialize(OpenGLES2Backend& backend, GLuint vertex, const char* defines) {
	for (u32 i = 0; i < m_programs.size(); ++i) {
		char options[384], label[32];
		std::snprintf(options, sizeof(options),
			"%s#define GX_SCANOUT_EXTENT %u\n#define GX_GPU_SCANOUT_LINEAR %u\n#define GX_GPU_INTERLACED_FIELD %u\n", defines, kScanoutExtent, i & 1u, i >> 1u);
		std::snprintf(label, sizeof(label), "gx_gpu_scanout_%u", i);
		auto& program = m_programs[i];
		program.id = backend.buildProgramWithVertexShader(vertex, kGxGpuScanoutFragmentShader,
			label, options, GLES2_FULLSCREEN_ATTRIBUTES);
		program.circuitUniform = glGetUniformLocation(program.id, "u_circuit[0]");
		backend.drawState.useProgram(program.id);
		program.vram.initialize(program.id);
	}
}

void GxGpuScanout::shutdown() {
	for (const auto& program : m_programs) glDeleteProgram(program.id);
}

void GxGpuScanout::drawCircuit(OpenGLES2Backend& backend, GxGpuDrawTargets& targets,
	const GxGpuPcrtcScanout& scanout, u32 index, u32 path) {
	// PCRTC alpha selects an RGB source, not host display opacity.
	if (path == GX_GPU_PCRTC_SCANOUT_DRAW_NONE || path == GX_GPU_PCRTC_SCANOUT_DRAW_RAW_ALPHA) return;
	const auto& circuit = scanout.circuits[index];
	const bool sourceAlpha = path == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGB
		|| path == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_SOURCE_RGBA;
	auto& program = m_programs[(scanout.interlaced ? 2 : 0) + circuit.linearSampling];
	auto& draw = backend.drawState;
	draw.useProgram(program.id);
	targets.publishReadUniforms(program.vram);
	if (sourceAlpha) {
		draw.enable(GLES2Capability::Blend);
		draw.blendFuncSeparate(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA, GL_ZERO, GL_ONE);
	} else if (path == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGB || path == GX_GPU_PCRTC_SCANOUT_DRAW_BLEND_CONSTANT_RGBA) {
		draw.enable(GLES2Capability::Blend);
		draw.blendColor(0, 0, 0, static_cast<GLfloat>(scanout.blendAlpha) / 255.0f);
		draw.blendFuncSeparate(GL_CONSTANT_ALPHA, GL_ONE_MINUS_CONSTANT_ALPHA, GL_ONE, GL_ZERO);
	} else {
		draw.disable(GLES2Capability::Blend);
	}

	// Use viewport-local texel centres, moving the origin in whole
	// magnification periods when a circuit exceeds mediump precision.
	const u32 first = scanout.interlaced && !circuit.fieldDisplayLineStart ? 0u : circuit.fieldDisplayY;
	const u32 bottom = scanout.interlaced
		? std::min(scanout.outputHeight, circuit.fieldDisplayY + circuit.fieldDisplayLineCount * 2u)
		: circuit.displayBottom;
	const u32 periodY = circuit.magnificationY * scanout.outputRowStep;
	const u32 periodX = circuit.magnificationX;
	for (u32 top = first; top < bottom;) {
		// In the odd field, bob row zero also reads the first odd line.
		const u32 inset = top < circuit.fieldDisplayY;
		u32 height = bottom - top;
		if (height > kScanoutExtent) height = kScanoutExtent - (kScanoutExtent - inset) % periodY;
		for (u32 left = circuit.displayX; left < circuit.displayRight;) {
			u32 width = circuit.displayRight - left;
			if (width > kScanoutExtent) width = kScanoutExtent - kScanoutExtent % periodX;
			const bool firstRect = left == circuit.displayX && top == first;
			if (!firstRect || program.circuit != static_cast<i8>(index) || program.revision != scanout.revision
					|| (scanout.interlaced && program.field != scanout.field)) {
				const u32 column = circuit.framebufferX + (left - circuit.displayX) / periodX * circuit.sourceStepX;
				const u32 row = circuit.linearFieldSourceY + (top + inset - circuit.fieldDisplayY) / periodY * circuit.fieldSourceStride;
				// Align origins to a power of two source steps. Each fragment
				// divides only the residual subperiod, never the full dot count.
				const u32 steps = circuit.linearSampling ? 1u : std::bit_floor(16u / periodX);
				const u32 offset = column & (steps - 1u);
				const u32 phase = circuit.sourcePhaseX + offset * periodX;
				const GLint words[] = {
					static_cast<GLint>((column & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u)) - offset),
					static_cast<GLint>((row + column / GX_GPU_VRAM_X_ADDRESS_PERIOD) & (backend.gxGpuVramTextureRows() - 1u)),
					static_cast<GLint>(inset), !sourceAlpha,
					static_cast<GLint>(phase), static_cast<GLint>(circuit.sourceStepX),
					static_cast<GLint>(periodX), static_cast<GLint>(circuit.magnificationY),
					static_cast<GLint>(circuit.fieldSourceStride), static_cast<GLint>(steps), 0, 0,
				};
				glUniform4iv(program.circuitUniform, 3, words);
				program.circuit = firstRect ? static_cast<i8>(index) : -1;
				program.revision = scanout.revision;
				program.field = static_cast<u8>(scanout.field);
			}
			draw.viewport(left, static_cast<i32>(scanout.outputHeight - top) - static_cast<i32>(kScanoutExtent), kScanoutExtent, kScanoutExtent);
			draw.scissor(left, scanout.outputHeight - top - height, width, height);
			glDrawArrays(GL_TRIANGLES, 0, 3);
			left += width;
		}
		top += height;
	}
}

void GxGpuScanout::draw(OpenGLES2Backend& backend, GxGpuDrawTargets& targets, GLuint framebuffer,
	const GxGpuPcrtcScanout& scanout) {
	auto& draw = backend.drawState;
	draw.bindFramebuffer(framebuffer);
	draw.disable(GLES2Capability::DepthTest);
	draw.disable(GLES2Capability::CullFace);
	draw.blendEquationSeparate(GL_FUNC_ADD, GL_FUNC_ADD);
	draw.colorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
	if (scanout.backgroundRequired) {
		const u32 rgb = scanout.backgroundColor;
		draw.disable(GLES2Capability::ScissorTest);
		glClearColor((rgb & 255u) / 255.0f, ((rgb >> 8u) & 255u) / 255.0f, ((rgb >> 16u) & 255u) / 255.0f, 1.0f);
		glClear(GL_COLOR_BUFFER_BIT);
	}
	targets.bindReadTextures();
	backend.bindFullscreenTriangle();
	draw.enable(GLES2Capability::ScissorTest);
	drawCircuit(backend, targets, scanout, 1, scanout.circuit2OutputPath);
	drawCircuit(backend, targets, scanout, 0, scanout.circuit1OutputPath);
	draw.disable(GLES2Capability::ScissorTest);
	draw.disable(GLES2Capability::Blend);
}

} // namespace bmsx
