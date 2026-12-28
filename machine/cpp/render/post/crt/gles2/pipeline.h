/*
 * crt/gles2/pipeline.h - GLES2 CRT post-processing pipeline
 */

#ifndef BMSX_CRT_GLES2_PIPELINE_H
#define BMSX_CRT_GLES2_PIPELINE_H

#include "common/types.h"

#include "render/backend/gles2/gl.h"
#include <array>
#include <memory>

namespace bmsx {

class OpenGLES2Backend;
struct CRTPipelineState;
class VideoPresenter;
struct GLES2Texture;

namespace CRTPipeline {

struct CRTGLES2Program {
	GLuint program = 0;
	GLint uniform_resolution = -1;
	GLint uniform_source_transform = -1;
	GLint uniform_display = -1;
	GLint uniform_src_texel_x = -1;
	GLint uniform_noise_offset = -1;
	GLint uniform_noise_intensity = -1;
	GLint uniform_color_bleed = -1;
	GLint uniform_blur_intensity = -1;
	GLint uniform_glow_color = -1;
	i32 source_width = 0;
};

struct CRTGLES2State {
#if BMSX_PLATFORM_SNESMINI
	// Compile the Mali address mode with the effects. Hybrid field
	// textures are compact: only a resident VFB needs strided rows.
#if BMSX_GLES2_SOFTWARE_GX
	static constexpr u32 AddressModes = 2;
#else
	static constexpr u32 AddressModes = 4;
#endif
#else
	static constexpr u32 AddressModes = 1;
#endif
	// A direct pass combines all seven switches. When split, only the
	// three source effects depend on the GX texture address mode.
	static constexpr u32 DirectCount = 128 * AddressModes;
	static constexpr u32 SignalCount = 8 * AddressModes;
	static constexpr u32 ScreenCount = 16;
	std::array<CRTGLES2Program, DirectCount + SignalCount + ScreenCount> programs{};
	std::unique_ptr<GLES2Texture> signalTexture;
	std::unique_ptr<GLES2Texture> noiseTexture;
#if BMSX_PLATFORM_SNESMINI
	std::unique_ptr<GLES2Texture> responseTexture;
	std::unique_ptr<GLES2Texture> maskTexture;
#endif
};

struct PresentGLES2State {
	GLuint program = 0;
	GLint uniform_source_transform = -1;
	GLint uniform_display = -1;
};

void initPresentGLES2(OpenGLES2Backend& backend, PresentGLES2State& pipeline);
void shutdownPresentGLES2(OpenGLES2Backend& backend, PresentGLES2State& pipeline);
void prepareCRTGLES2(OpenGLES2Backend& backend, CRTGLES2State& pipeline, VideoPresenter& presenter);
void shutdownCRTGLES2(OpenGLES2Backend& backend, CRTGLES2State& pipeline);
void renderCRTGLES2State(OpenGLES2Backend& backend, CRTGLES2State& pipeline, const CRTPipelineState& state);

} // namespace CRTPipeline
} // namespace bmsx

#endif // BMSX_CRT_GLES2_PIPELINE_H
