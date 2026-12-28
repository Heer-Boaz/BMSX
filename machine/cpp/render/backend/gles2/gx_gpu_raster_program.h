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
	i32 bandY = 0;

	void bind(OpenGLES2Backend& backend, const GxGpuPrimitiveBatch& batch,
		const GxGpuVramCopyRect& bounds, const GLES2Texture& color, GLuint vertexBuffer, i32 band);
};

// Share the vertex shaders across a dense table of linked programs.
// Only a batch which uses a fragment specialization pays to compile it.
class GxGpuRasterPrograms {
public:
	void initialize(OpenGLES2Backend& backend, const char* vramDefines);
	void shutdown();
	GxGpuRasterProgram& select(OpenGLES2Backend& backend, const GxGpuBatchState& state);

private:
	// Flat, line or shaded with optional dither. Per texture/window:
	// 3 each for rectangles, general UV and sprite polygons, 2 for UV+RGB.
	static constexpr u32 kTextureSources = 3 * 3 + 2;
	static constexpr u32 kSources = 6 + 3 * 2 * kTextureSources;
	// Fixed function or quarter-add, each single or split, and shader average.
	static constexpr u32 kOutputs = 2 * 2 + 1;
	static constexpr u32 kFields = 2;
	std::array<GxGpuRasterProgram, kSources * kOutputs * kFields> m_programs;
	std::array<GLuint, 3 + GX_PLANE_SPRITE> m_vertexShaders{};
	char m_defines[384]{};
};

} // namespace bmsx
