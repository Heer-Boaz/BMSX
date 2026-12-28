/*
 * crt/gles2/pipeline.cpp - GLES2 CRT post-processing pipeline
 */

#include "pipeline.h"
#include "render/post/crt/noise.h"
#include "render/post/crt/signal.h"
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

#if BMSX_PLATFORM_SNESMINI
// A filtered luminance/alpha pair supplies both smoothstep curves
// without per-fragment polynomial arithmetic. Sample the first
// eighth of the signal; both channels are already saturated above 0.06.
static constexpr auto beamResponse = [] {
	std::array<u8, 256 * 2> data{};
	for (u32 i = 0; i < 256; ++i) {
		const f32 input = (i + 0.5f) / 2048.0f;
		data[2 * i] = signalByte(beamEdge(input));
		data[2 * i + 1] = signalByte(beamLight(input));
	}
	return data;
}();

// A repeating GLES2 texture must be power-of-two. At 16 samples per
// triad the nearest texel places both transitions within 1/16 pixel of
// the channel boundary. Alpha supplies the alternating beam/gap sign.
static constexpr auto shadowMask = [] {
	std::array<u8, 16 * 2 * 4> mask{};
	for (u32 i = 0; i < 32; ++i) {
		const u32 channel = ((i & 15u) * 3u + 1u) / 16u;
		mask[4 * i + channel] = 255;
		mask[4 * i + 3] = i < 16 ? 255 : 0;
	}
	return mask;
}();
#endif

static void initializeCrtProgram(OpenGLES2Backend& backend, CRTGLES2State& state, CRTGLES2Program& pipeline, u32 effects) {
	char defines[448];
	std::snprintf(defines, sizeof(defines),
#if BMSX_PLATFORM_SNESMINI
		"#define BMSX_CRT_MALI 1\n%s#define BMSX_CRT_FIELD %s\n"
#endif
		"#define u_enableNoise %s\n#define u_enableColorBleed %s\n"
		"#define u_enableScanlines %s\n#define u_enableBlur %s\n"
		"#define u_enableGlow %s\n#define u_enableFringing %s\n#define u_enableAperture %s\n"
		"#define BMSX_CRT_NOISE_SIZE vec2(%u.0, %u.0)\n",
#if BMSX_PLATFORM_SNESMINI
		(effects & CRTGLES2State::Crop) ? "#define BMSX_CRT_CROP 1\n" : "",
		(effects & CRTGLES2State::Field) ? "true" : "false",
#endif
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
	if (effects & 1u) {
		glUniform1i(glGetUniformLocation(pipeline.program, "u_noise"), GLES2_TEXTURE_UNIT_CRT_NOISE);
		if (!state.noiseTexture) state.noiseTexture.reset(OpenGLES2Backend::asTexture(
			backend.createTexture(noiseTextureBytes().data(), NOISE_WIDTH, NOISE_HEIGHT,
				TextureParams{.wrapS = GL_REPEAT, .wrapT = GL_REPEAT, .format = GL_LUMINANCE})));
	}
#if BMSX_PLATFORM_SNESMINI
	glUniform1i(glGetUniformLocation(pipeline.program, "u_response"), GLES2_TEXTURE_UNIT_CRT_RESPONSE);
	if (!state.responseTexture) state.responseTexture.reset(OpenGLES2Backend::asTexture(
		backend.createTexture(beamResponse.data(), 256, 1,
			TextureParams{.minFilter = GL_LINEAR, .magFilter = GL_LINEAR, .format = GL_LUMINANCE_ALPHA})));
	if (effects & (4u | 64u)) {
		glUniform1i(glGetUniformLocation(pipeline.program, "u_mask"), GLES2_TEXTURE_UNIT_CRT_MASK);
		if (!state.maskTexture) state.maskTexture.reset(OpenGLES2Backend::asTexture(
			backend.createTexture(shadowMask.data(), 16, 2, TextureParams{.wrapS = GL_REPEAT, .wrapT = GL_REPEAT})));
	}
#endif
}

// The same channel taps serve every presentation scale.
static CRTGLES2Program& crtProgram(OpenGLES2Backend& backend, CRTGLES2State& pipeline, const CRTPipelineState& state) {
	const auto& options = state.options;
	u32 effects = static_cast<u32>(options.applyNoise)
		| (static_cast<u32>(options.applyColorBleed) << 1u)
		| (static_cast<u32>(options.applyScanlines) << 2u)
		| (static_cast<u32>(options.applyBlur) << 3u)
		| (static_cast<u32>(options.applyGlow) << 4u)
		| (static_cast<u32>(options.applyFringing) << 5u)
		| (static_cast<u32>(options.applyAperture) << 6u);
#if BMSX_PLATFORM_SNESMINI
	// Preparation has no source yet; warm the ordinary full-frame pass.
	if (state.colorTex) {
		const auto& texture = *OpenGLES2Backend::asTexture(state.colorTex);
		if (texture.sourceTransform.x != 1.0f) effects |= CRTGLES2State::Crop;
#if !BMSX_GLES2_SOFTWARE_GX
		if (texture.displayStride != 0) effects |= CRTGLES2State::Field;
#endif
	}
#endif
	auto& program = pipeline.programs[effects];
	if (program.program == 0) initializeCrtProgram(backend, pipeline, program, effects);
	return program;
}

// The program and textures the presenter's options ask for are built with the pass, not
// in the first frame that draws with them. A later change of options builds its own on use.
void prepareCRTGLES2(OpenGLES2Backend& backend, CRTGLES2State& pipeline, VideoPresenter& presenter) {
	if (!presenter.crtActive()) return;
	CRTPipelineState state;
	writeCRTPresenterState(presenter, state);
	crtProgram(backend, pipeline, state);
}

void shutdownCRTGLES2(OpenGLES2Backend& backend, CRTGLES2State& pipeline) {
	if (pipeline.noiseTexture) backend.destroyTexture(pipeline.noiseTexture.release());
#if BMSX_PLATFORM_SNESMINI
	if (pipeline.responseTexture) backend.destroyTexture(pipeline.responseTexture.release());
	if (pipeline.maskTexture) backend.destroyTexture(pipeline.maskTexture.release());
#endif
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
#if BMSX_PLATFORM_SNESMINI
	backend.setActiveTextureUnit(GLES2_TEXTURE_UNIT_CRT_RESPONSE);
	backend.bindTexture2D(pipeline.responseTexture.get());
	if (state.options.applyScanlines || state.options.applyAperture) {
		backend.setActiveTextureUnit(GLES2_TEXTURE_UNIT_CRT_MASK);
		backend.bindTexture2D(pipeline.maskTexture.get());
	}
#endif
	if (state.options.applyNoise) {
		glUniform2f(program.uniform_noise_offset, static_cast<f32>(state.noisePhase & (NOISE_WIDTH - 1u)),
			static_cast<f32>(state.noisePhase / NOISE_WIDTH));
		backend.setActiveTextureUnit(GLES2_TEXTURE_UNIT_CRT_NOISE);
		backend.bindTexture2D(pipeline.noiseTexture.get());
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
