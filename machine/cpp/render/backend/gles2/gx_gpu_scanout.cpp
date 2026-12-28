#include "render/backend/gles2/gx_gpu_scanout.h"

#include "machine/devices/gx/gpu_pcrtc.h"
#include "render/backend/gles2/shaders/gx_gpu_shaders.h"
#include "render/presentation_chain.h"
#include <algorithm>
#include <bit>
#include <cstdio>

namespace bmsx {

void GxGpuScanout::initialize(OpenGLES2Backend& backend, GLuint vertex, const char* defines) {
	for (u32 i = 0; i < m_programs.size(); ++i) {
		char options[384], label[32];
		std::snprintf(options, sizeof(options),
			"%s#define GX_GPU_SCANOUT_LINEAR %u\n#define GX_GPU_INTERLACED_FIELD %u\n", defines, i & 1u, i >> 1u);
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
	if (program.circuit != static_cast<i8>(index) || program.revision != scanout.revision
			|| (scanout.interlaced && program.field != scanout.field)) {
		// One period covers a power of two source steps and 9..16
		// output pixels. Split X at that alignment: even a 4095-dot
		// span has exact period origins on mediump fragment hardware.
		const u32 steps = circuit.linearSampling ? 1u : std::bit_floor(16u / circuit.magnificationX);
		const u32 x = circuit.framebufferX & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u);
		const u32 phase = circuit.sourcePhaseX + (x % steps) * circuit.magnificationX;
		const u32 y = circuit.linearFieldSourceY + (circuit.framebufferX >> 10u);
		const GLint words[] = {
			static_cast<GLint>(x - x % steps),
			static_cast<GLint>(y & (backend.gxGpuVramTextureRows() - 1u)),
			static_cast<GLint>(circuit.displayX), static_cast<GLint>(circuit.fieldDisplayY),
			static_cast<GLint>(phase), static_cast<GLint>(circuit.sourceStepX),
			static_cast<GLint>(circuit.magnificationX), static_cast<GLint>(circuit.magnificationY),
			static_cast<GLint>(circuit.fieldSourceStride), !sourceAlpha,
			static_cast<GLint>(scanout.outputHeight), static_cast<GLint>(steps),
		};
		glUniform4iv(program.circuitUniform, 3, words);
		program.circuit = static_cast<i8>(index);
		program.revision = scanout.revision;
		program.field = static_cast<u8>(scanout.field);
	}
	targets.publishReadUniforms(program.vram);

	if (scanout.interlaced) {
		// Bob directly into history. Row zero also samples the first odd line.
		const u32 start = circuit.fieldDisplayLineStart;
		const u32 first = start == 0 ? 0 : scanout.field + start * 2u;
		const u32 end = std::min(scanout.outputHeight, scanout.field + (start + circuit.fieldDisplayLineCount) * 2u);
		draw.scissor(circuit.displayX, scanout.outputHeight - end, circuit.displayWidth, end - first);
	} else {
		draw.scissor(circuit.displayX, scanout.outputHeight - circuit.displayBottom, circuit.displayWidth, circuit.displayHeight);
	}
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
	glDrawArrays(GL_TRIANGLES, 0, 3);
}

void GxGpuScanout::draw(OpenGLES2Backend& backend, GxGpuDrawTargets& targets, GLuint framebuffer,
	const GxGpuPipelineState& size, const GxGpuPcrtcScanout& scanout) {
	backend.setRenderTarget(framebuffer, size.width, size.height);
	auto& draw = backend.drawState;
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
