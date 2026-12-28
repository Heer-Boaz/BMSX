#pragma once

#include "common/primitives.h"
#include "render/backend/gles2/gl.h"
#include <array>

namespace bmsx {

// The viewport relocates unchanged guest vertices into a cached VRAM region.
// Framebuffer barriers address the local texture; all other reads use VRAM.
struct GxGpuTargetUniforms {
	GLint rect = -1;
	std::array<i32, 4> retained{-1, -1, -1, -1};

	void initialize(GLuint program) {
		rect = glGetUniformLocation(program, "u_target");
	}
	void write(i32 x, i32 y, i32 width, i32 height) {
		const std::array<i32, 4> value{x, y, width, height};
		if (value == retained) return;
		glUniform4i(rect, x, y, width, height);
		retained = value;
	}
};

} // namespace bmsx
