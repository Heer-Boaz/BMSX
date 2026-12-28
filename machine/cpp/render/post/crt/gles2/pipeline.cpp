/*
 * crt/gles2/pipeline.cpp - GLES2 CRT post-processing pipeline
 */

#include "pipeline.h"
#include "render/post/crt/noise.h"
#include "render/backend/texture_params.h"

#include "render/backend/gles2/backend.h"
#include "render/presentation_chain.h"
#include "render/video_presenter.h"
#include "render/backend/gles2/texture_units.h"
#include "render/post/crt/gles2/shaders/crt_post_shaders.h"

#include <cstdio>

#include "render/backend/gles2/gl.h"

namespace bmsx {
namespace CRTPipeline {

void initPresentGLES2(OpenGLES2Backend& backend, PresentGLES2State& pipeline) {
	pipeline.program = backend.buildProgram(kPostGLES2FullscreenVertexShader, kPresentFragmentShader, "present", nullptr, GLES2_FULLSCREEN_ATTRIBUTES);

	pipeline.uniform_source_transform = glGetUniformLocation(pipeline.program, "u_sourceTransform");
	pipeline.uniform_display = glGetUniformLocation(pipeline.program, "u_display");

	backend.drawState.useProgram(pipeline.program);
	glUniform1f(glGetUniformLocation(pipeline.program, "u_rowDirection"), 1.0f);
	glUniform1i(glGetUniformLocation(pipeline.program, "u_texture"), GLES2_TEXTURE_UNIT_POST_PROCESSING_SOURCE);
}

static void initializeCrtProgram(OpenGLES2Backend& backend, CRTGLES2Program& pipeline, u32 effects) {
	char defines[320];
	std::snprintf(defines, sizeof(defines),
		"#define u_enableNoise %s\n#define u_enableColorBleed %s\n"
		"#define u_enableScanlines %s\n#define u_enableBlur %s\n"
		"#define u_enableGlow %s\n#define u_enableFringing %s\n#define u_enableAperture %s\n"
		"#define BMSX_CRT_NOISE_SIZE vec2(%u.0, %u.0)\n",
		(effects & 1u) ? "true" : "false", (effects & 2u) ? "true" : "false",
		(effects & 4u) ? "true" : "false", (effects & 8u) ? "true" : "false",
		(effects & 16u) ? "true" : "false", (effects & 32u) ? "true" : "false",
		(effects & 64u) ? "true" : "false", NOISE_WIDTH, NOISE_HEIGHT);
	pipeline.program = backend.buildProgram(kCRTVertexShader, kCRTFragmentShader, "crt", defines, GLES2_FULLSCREEN_ATTRIBUTES);

	pipeline.uniform_resolution = glGetUniformLocation(pipeline.program, "u_resolution");
	pipeline.uniform_source_transform = glGetUniformLocation(pipeline.program, "u_sourceTransform");
	pipeline.uniform_display = glGetUniformLocation(pipeline.program, "u_display");
	pipeline.uniform_src_texel_x = glGetUniformLocation(pipeline.program, "u_srcTexelX");
	pipeline.uniform_noise_offset = glGetUniformLocation(pipeline.program, "u_noiseOffset");
	pipeline.uniform_noise_intensity = glGetUniformLocation(pipeline.program, "u_noiseIntensity");
	pipeline.uniform_color_bleed = glGetUniformLocation(pipeline.program, "u_colorBleed");
	pipeline.uniform_blur_intensity = glGetUniformLocation(pipeline.program, "u_blurIntensity");
	pipeline.uniform_glow_color = glGetUniformLocation(pipeline.program, "u_glowColor");

	backend.drawState.useProgram(pipeline.program);
	glUniform1i(glGetUniformLocation(pipeline.program, "u_texture"), GLES2_TEXTURE_UNIT_POST_PROCESSING_SOURCE);
	glUniform1i(glGetUniformLocation(pipeline.program, "u_noise"), GLES2_TEXTURE_UNIT_CRT_NOISE);
}

// The same channel taps serve every presentation scale.
static CRTGLES2Program& crtProgram(OpenGLES2Backend& backend, CRTGLES2State& pipeline, const CRTPipelineState& state) {
	const auto& options = state.options;
	const u32 effects = static_cast<u32>(options.applyNoise)
		| (static_cast<u32>(options.applyColorBleed) << 1u)
		| (static_cast<u32>(options.applyScanlines) << 2u)
		| (static_cast<u32>(options.applyBlur) << 3u)
		| (static_cast<u32>(options.applyGlow) << 4u)
		| (static_cast<u32>(options.applyFringing) << 5u)
		| (static_cast<u32>(options.applyAperture) << 6u);
	auto& program = pipeline.programs[effects];
	if (program.program == 0) initializeCrtProgram(backend, program, effects);
	return program;
}

static GLES2Texture* crtNoiseTexture(OpenGLES2Backend& backend, CRTGLES2State& pipeline) {
	if (pipeline.noiseTexture == nullptr) {
		pipeline.noiseTexture.reset(OpenGLES2Backend::asTexture(
			backend.createTexture(noiseTextureBytes().data(), NOISE_WIDTH, NOISE_HEIGHT,
				TextureParams{.wrapS = GL_REPEAT, .wrapT = GL_REPEAT, .format = GL_LUMINANCE})));
	}
	return pipeline.noiseTexture.get();
}

// The program and noise texture the presenter's options ask for are built with the pass, not
// in the first frame that draws with them. A later change of options builds its own on use.
void prepareCRTGLES2(OpenGLES2Backend& backend, CRTGLES2State& pipeline, VideoPresenter& presenter) {
	if (!presenter.crtActive()) return;
	CRTPipelineState state;
	writeCRTPresenterState(presenter, state);
	crtProgram(backend, pipeline, state);
	if (state.options.applyNoise) crtNoiseTexture(backend, pipeline);
}

void shutdownCRTGLES2(OpenGLES2Backend& backend, CRTGLES2State& pipeline) {
	if (pipeline.noiseTexture != nullptr) backend.destroyTexture(pipeline.noiseTexture.release());
	for (const auto& program : pipeline.programs)
		if (program.program != 0) {
			backend.drawState.forgetProgram(program.program);
			glDeleteProgram(program.program);
		}
	pipeline = CRTGLES2State{};
}

void shutdownPresentGLES2(OpenGLES2Backend& backend, PresentGLES2State& pipeline) {
	if (pipeline.program != 0) {
		backend.drawState.forgetProgram(pipeline.program);
		glDeleteProgram(pipeline.program);
	}
	pipeline = PresentGLES2State{};
}

void renderCRTGLES2State(OpenGLES2Backend& backend, CRTGLES2State& pipeline, const CRTPipelineState& state) {
	auto& program = crtProgram(backend, pipeline, state);
	backend.drawState.useProgram(program.program);
	glUniform2f(program.uniform_resolution, static_cast<float>(state.width), static_cast<float>(state.height));
	if (program.source_width != state.srcWidth) {
		program.source_width = state.srcWidth;
		glUniform1f(program.uniform_src_texel_x, 1.0f / static_cast<float>(state.srcWidth));
	}
	if (state.options.applyNoise) {
		GLES2Texture* noiseTexture = crtNoiseTexture(backend, pipeline);
		glUniform2f(program.uniform_noise_offset, static_cast<f32>(state.noisePhase & (NOISE_WIDTH - 1u)),
			static_cast<f32>(state.noisePhase / NOISE_WIDTH));
		backend.setActiveTextureUnit(GLES2_TEXTURE_UNIT_CRT_NOISE);
		backend.bindTexture2D(noiseTexture);
		glUniform1f(program.uniform_noise_intensity, state.options.noiseIntensity);
	}

	if (state.options.applyColorBleed) {
		const auto& color = state.options.colorBleed;
		glUniform3f(program.uniform_color_bleed, color[0], color[1], color[2]);
	}
	if (state.options.applyBlur) glUniform1f(program.uniform_blur_intensity, state.options.blurIntensity);
	if (state.options.applyGlow) {
		const auto& color = state.options.glowColor;
		glUniform3f(program.uniform_glow_color, color[0], color[1], color[2]);
	}

	backend.drawFullscreenTexture(state.colorTex, program.uniform_source_transform, program.uniform_display);
}

} // namespace CRTPipeline
} // namespace bmsx
