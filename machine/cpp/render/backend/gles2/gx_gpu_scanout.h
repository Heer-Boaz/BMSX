#pragma once

#include "render/backend/gles2/gx_gpu_draw_targets.h"

namespace bmsx {

struct GxGpuPcrtcScanout;

// Read the two physical VRAM owners while composing the display circuits.
// Each program holds the circuit uniforms for its last revision/field.
class GxGpuScanout {
public:
	void initialize(OpenGLES2Backend& backend, GLuint vertex, const char* defines);
	void shutdown();
	void draw(OpenGLES2Backend& backend, GxGpuDrawTargets& targets, GLuint framebuffer,
		const GxGpuPipelineState& size, const GxGpuPcrtcScanout& scanout);

private:
	struct Program {
		GLuint id;
		GLint circuitUniform;
		GxGpuDrawTargets::ReadUniforms vram;
		u32 revision;
		i8 circuit = -1;
		u8 field;
	};
	std::array<Program, 4> m_programs{};

	void drawCircuit(OpenGLES2Backend& backend, GxGpuDrawTargets& targets,
		const GxGpuPcrtcScanout& scanout, u32 index, u32 path);
};

} // namespace bmsx
