/*
 * pipeline.cpp - GLES2 device quantize post pass
 */

#include "pipeline.h"

#include "render/backend/gles2/backend.h"
#include "render/backend/pass/library.h"
#include "render/backend/gles2/texture_units.h"
#include "render/backend/texture_params.h"
#include "render/post/device_quantize/lut.h"
#include "render/post/device_quantize/gles2/shaders/device_quantize_shaders.h"

#include "render/backend/gles2/gl.h"

namespace bmsx {
namespace DeviceQuantizePipeline {
namespace GLES2 {

void init(OpenGLES2Backend& backend, State& pipeline) {
	pipeline.program = backend.buildProgram(kPostGLES2FullscreenVertexShader, kDeviceQuantizeFragmentShader, "device_quantize", nullptr, GLES2_FULLSCREEN_ATTRIBUTES);

	pipeline.uniform_resolution = glGetUniformLocation(pipeline.program, "u_resolution");
#if BMSX_GLES2_SOFTWARE_GX
	pipeline.uniform_source_transform = glGetUniformLocation(pipeline.program, "u_sourceTransform");
#endif
	pipeline.lutTextures[0] = backend.createTexture(
		DEVICE_QUANTIZE_LUTS[0].texture.data(),
		static_cast<i32>(DEVICE_QUANTIZE_LUT_WIDTH),
		static_cast<i32>(DEVICE_QUANTIZE_LUT_HEIGHT),
		RGBA8_LINEAR_TEXTURE_PARAMS);
	pipeline.lutTextures[1] = backend.createTexture(
		DEVICE_QUANTIZE_LUTS[1].texture.data(),
		static_cast<i32>(DEVICE_QUANTIZE_LUT_WIDTH),
		static_cast<i32>(DEVICE_QUANTIZE_LUT_HEIGHT),
		RGBA8_LINEAR_TEXTURE_PARAMS);

	backend.drawState.useProgram(pipeline.program);
	glUniform1i(glGetUniformLocation(pipeline.program, "u_texture"), GLES2_TEXTURE_UNIT_POST_PROCESSING_SOURCE);
	glUniform1i(glGetUniformLocation(pipeline.program, "u_quantize_lut"), GLES2_TEXTURE_UNIT_DEVICE_QUANTIZE_LUT);
	glUniform1f(glGetUniformLocation(pipeline.program, "u_rowDirection"), -1.0f);
}

void shutdown(OpenGLES2Backend& backend, State& pipeline) {
	backend.destroyTexture(pipeline.lutTextures[0]);
	backend.destroyTexture(pipeline.lutTextures[1]);
	if (pipeline.program != 0) {
		backend.drawState.forgetProgram(pipeline.program);
		glDeleteProgram(pipeline.program);
	}
	pipeline = State{};
}

void releaseLostTextureHandles(OpenGLES2Backend& backend, State& pipeline) {
	for (TextureHandle& texture : pipeline.lutTextures) {
		if (texture != nullptr) {
			backend.destroyTexture(texture);
			texture = nullptr;
		}
	}
}

void renderDeviceQuantizeGLES2(OpenGLES2Backend& backend, State& pipeline, const DeviceQuantizePipelineState& state);

void registerPass(RenderPassLibrary& registry, State& pipeline) {
	RenderPassDef desc;
	desc.context = &pipeline;
	desc.exec = executePipelineRenderPass<
		OpenGLES2Backend,
		State,
		DeviceQuantizePipelineState,
		&RenderPassStateStorage::deviceQuantize,
		renderDeviceQuantizeGLES2>;
#if BMSX_GLES2_SOFTWARE_GX
	// Quantization is the only hybrid pass that writes history by drawing.
	desc.id = "device_quantize_a";
	desc.name = "DeviceQuantizeA";
	setDeviceQuantizeGraph(desc, RenderGraphSlot::FrameHistoryA);
	desc.shouldExecute = [](VideoPresenter* presenter, void* context) {
		return shouldUpdatePresentationHistoryA(presenter, context) && shouldExecuteDeviceQuantizePass(presenter, context);
	};
	registry.registerPass(desc);
	desc.id = "device_quantize_b";
	desc.name = "DeviceQuantizeB";
	setDeviceQuantizeGraph(desc, RenderGraphSlot::FrameHistoryB);
	desc.shouldExecute = [](VideoPresenter* presenter, void* context) {
		return shouldUpdatePresentationHistoryB(presenter, context) && shouldExecuteDeviceQuantizePass(presenter, context);
	};
#else
	desc.id = "device_quantize";
	desc.name = "DeviceQuantize";
	setDeviceQuantizeGraph(desc, RenderGraphSlot::DeviceColor);
	desc.shouldExecute = shouldExecuteDeviceQuantizePass;
#endif
	registry.registerPass(desc);
}

void renderDeviceQuantizeGLES2(OpenGLES2Backend& backend, State& pipeline, const DeviceQuantizePipelineState& state) {
	backend.drawState.useProgram(pipeline.program);

	if (pipeline.publishedConfigurationRevision != state.configurationRevision) {
		glUniform2f(pipeline.uniform_resolution, static_cast<float>(state.width), static_cast<float>(state.height));
		pipeline.activeLutTexture = state.luts == &DEVICE_QUANTIZE_LUTS[0]
			? pipeline.lutTextures[0]
			: pipeline.lutTextures[1];
		pipeline.publishedConfigurationRevision = state.configurationRevision;
	}

	backend.setActiveTextureUnit(GLES2_TEXTURE_UNIT_DEVICE_QUANTIZE_LUT);
	backend.bindTexture2D(pipeline.activeLutTexture);

	backend.drawFullscreenTexture(state.colorTex, pipeline.uniform_source_transform);
}

} // namespace GLES2
} // namespace DeviceQuantizePipeline
} // namespace bmsx
