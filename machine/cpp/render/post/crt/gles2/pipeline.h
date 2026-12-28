/*
 * crt/gles2/pipeline.h - GLES2 CRT post-processing pipeline
 */

#ifndef BMSX_CRT_GLES2_PIPELINE_H
#define BMSX_CRT_GLES2_PIPELINE_H

#include "render/backend/gles2/fullscreen_quad.h"

#include "render/backend/gles2/gl.h"
#include <array>
#include <memory>

namespace bmsx {

class OpenGLES2Backend;
class RenderPassLibrary;
class VideoPresenter;
struct GLES2Texture;

namespace CRTPipeline {

struct CRTGLES2Program {
	GLuint program = 0;
	GLint attrib_pos = -1;
	GLint attrib_uv = -1;
	GLint uniform_resolution = -1;
#if BMSX_GLES2_SOFTWARE_GX
	GLint uniform_source_rows = -1;
#endif
	GLint uniform_src_resolution = -1;
	GLint uniform_src_texel = -1;
	GLint uniform_noise_offset = -1;
	GLint uniform_noise_intensity = -1;
	GLint uniform_color_bleed = -1;
	GLint uniform_blur_intensity = -1;
	GLint uniform_glow_color = -1;
	GLint uniform_texture = -1;
	i32 source_width = 0;
	i32 source_height = 0;
};

struct CRTGLES2State {
	std::array<CRTGLES2Program, 256> programs{};
	std::unique_ptr<GLES2Texture> noiseTexture;
	FullscreenQuad quad;
};

struct PresentGLES2State {
	GLuint program = 0;
	GLint attrib_pos = -1;
	GLint attrib_uv = -1;
	GLint uniform_resolution = -1;
#if BMSX_GLES2_SOFTWARE_GX
	GLint uniform_source_rows = -1;
#endif
	GLint uniform_row_direction = -1;
	GLint uniform_texture = -1;
	FullscreenQuad quad;
};

void initPresentGLES2(OpenGLES2Backend& backend, PresentGLES2State& pipeline);
void shutdownPresentGLES2(OpenGLES2Backend& backend, PresentGLES2State& pipeline);
void initCRTGLES2(OpenGLES2Backend& backend, CRTGLES2State& pipeline);
void prepareCRTGLES2(OpenGLES2Backend& backend, CRTGLES2State& pipeline, VideoPresenter& presenter);
void shutdownCRTGLES2(OpenGLES2Backend& backend, CRTGLES2State& pipeline);
void registerPresentationHistoryGLES2Passes(RenderPassLibrary& registry, PresentGLES2State& pipeline);
void registerPresentGLES2Pass(RenderPassLibrary& registry, PresentGLES2State& pipeline);
void registerCRTGLES2Pass(RenderPassLibrary& registry, CRTGLES2State& pipeline);

} // namespace CRTPipeline
} // namespace bmsx

#endif // BMSX_CRT_GLES2_PIPELINE_H
