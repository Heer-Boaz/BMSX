/*
 * crt/gles2/pipeline.h - GLES2 CRT post-processing pipeline
 */

#ifndef BMSX_CRT_GLES2_PIPELINE_H
#define BMSX_CRT_GLES2_PIPELINE_H

#include "render/backend/gles2/fullscreen_quad.h"

#include <GLES2/gl2.h>
#include <array>
#include <memory>

namespace bmsx {

class OpenGLES2Backend;
class RenderPassLibrary;
struct GLES2Texture;

namespace CRTPipeline {

struct CRTGLES2Program {
	GLuint program = 0;
	GLint attrib_pos = -1;
	GLint attrib_uv = -1;
	GLint uniform_resolution = -1;
	GLint uniform_src_resolution = -1;
	GLint uniform_src_texel = -1;
	GLint uniform_scale = -1;
	GLint uniform_noise_offset = -1;
	GLint uniform_noise_intensity = -1;
	GLint uniform_color_bleed = -1;
	GLint uniform_blur_intensity = -1;
	GLint uniform_glow_color = -1;
	GLint uniform_texture = -1;
	i32 source_width = 0;
	i32 source_height = 0;
};

struct PresentGLES2State {
	GLuint program = 0;
	GLint attrib_pos = -1;
	GLint attrib_uv = -1;
	GLint uniform_resolution = -1;
	GLint uniform_scale = -1;
	GLint uniform_texture = -1;
	FullscreenQuad quad;
};

// Nearest sampling makes every CRT term except fringing constant within a
// source-pixel quadrant, so the CRT program shades a 2x source-resolution
// target once per quadrant and a nearest present draw scales it to the output.
struct CRTGLES2State {
	std::array<CRTGLES2Program, 256> programs{};
	std::unique_ptr<GLES2Texture> noiseTexture;
	std::unique_ptr<GLES2Texture> quadrantTexture;
	GLuint quadrantFramebuffer = 0;
	FullscreenQuad quad;
	PresentGLES2State upscale;
};

void initPresentGLES2(OpenGLES2Backend& backend, PresentGLES2State& pipeline);
void shutdownPresentGLES2(OpenGLES2Backend& backend, PresentGLES2State& pipeline);
void initCRTGLES2(OpenGLES2Backend& backend, CRTGLES2State& pipeline);
void shutdownCRTGLES2(OpenGLES2Backend& backend, CRTGLES2State& pipeline);
void registerPresentationHistoryGLES2Passes(RenderPassLibrary& registry, PresentGLES2State& pipeline);
void registerPresentGLES2Pass(RenderPassLibrary& registry, PresentGLES2State& pipeline);
void registerCRTGLES2Pass(RenderPassLibrary& registry, CRTGLES2State& pipeline);

} // namespace CRTPipeline
} // namespace bmsx

#endif // BMSX_CRT_GLES2_PIPELINE_H
