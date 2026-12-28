#pragma once

#include "render/backend/gles2/gx_gpu_geometry.h"
#include "render/backend/gles2/gx_gpu_target_uniforms.h"

namespace bmsx {
class OpenGLES2Backend;

struct GxGpuRasterProgram {
	GLuint id = 0;
	GxGpuTargetUniforms target;
	GLint blendClass = -1;
	GLint logicalYBase = -1;
	GLint blendEnable = -1, blendMode = -1;
	GLint checkMaskBit = -1, setMaskBit = -1;
	GLint ditherEnable = -1, skippedLineParity = -1;
	GLint rasterPhase = -1;
	GLint textureWindowAnd = -1, textureWindowOr = -1;
	GLint textureMode = -1, rawTexture = -1;
	GxGpuBatchState previous{};

	void initialize(OpenGLES2Backend& backend, bool textured, bool textureBarrier,
		const char* label, const char* defines);
	void bind(OpenGLES2Backend& backend, const GxGpuPrimitiveBatch& batch,
		const GxGpuVramCopyRect& bounds, GLuint vertexBuffer);
};

} // namespace bmsx
