#pragma once

#include "render/backend/gles2/gl.h"
#include "render/backend/gles2/gx_gpu_geometry.h"

namespace bmsx {
class OpenGLES2Backend;
struct GLES2Texture;

struct GxGpuRasterProgram {
	GLuint id = 0;
	GLint target = -1, control = -1;
	GLint blendClass = -1;
	GLint textureWindow = -1, holesX = -1, holesY = -1;
	std::array<i32, 4> targetRect{};
	u32 window = 0, maskBitMode = 0;
	u8 skippedLineParity = GX_GPU_SKIPPED_LINE_NONE;

	void bind(OpenGLES2Backend& backend, const GxGpuPrimitiveBatch& batch,
		const GxGpuVramCopyRect& bounds, const GLES2Texture& color, GLuint vertexBuffer);
};

// Share the vertex shaders across a dense table of linked programs.
// Only a batch which uses a fragment specialization pays to compile it.
class GxGpuRasterPrograms {
public:
	void initialize(OpenGLES2Backend& backend, const char* vramDefines);
	void shutdown();
	GxGpuRasterProgram& select(OpenGLES2Backend& backend, const GxGpuBatchState& state);

private:
	// Solid and line with or without dither, or three texture formats with
	// regular/irregular E2 windows and raw/modulated/dithered color.
	static constexpr u32 kSources = 4 + 3 * 2 * 3;
	// Fixed function or quarter-add, each single or split, and shader average.
	static constexpr u32 kOutputs = 2 * 2 + 1;
	static constexpr u32 kFields = 2;
	std::array<GxGpuRasterProgram, kSources * kOutputs * kFields> m_programs;
	std::array<GLuint, 3> m_vertexShaders{};
	char m_defines[384]{};
};

} // namespace bmsx
