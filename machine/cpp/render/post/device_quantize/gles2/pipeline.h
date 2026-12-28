/*
 * pipeline.h - GLES2 device quantize post pass
 */

#ifndef BMSX_DEVICE_QUANTIZE_GLES2_PIPELINE_H
#define BMSX_DEVICE_QUANTIZE_GLES2_PIPELINE_H

#include "render/backend/backend.h"


#include <array>
#include "render/backend/gles2/gl.h"

namespace bmsx {

class OpenGLES2Backend;

namespace DeviceQuantizePipeline {
namespace GLES2 {

struct State {
	GLuint program = 0;
	GLint uniform_resolution = -1;
	GLint uniform_source_transform = -1;
	GLint uniform_display = -1;
	std::array<TextureHandle, 2> lutTextures{};
	TextureHandle activeLutTexture = nullptr;
	u64 publishedConfigurationRevision = 0xffffffffffffffffull;
};

void init(OpenGLES2Backend& backend, State& pipeline);
void shutdown(OpenGLES2Backend& backend, State& pipeline);
void releaseLostTextureHandles(OpenGLES2Backend& backend, State& pipeline);
void renderDeviceQuantizeGLES2(OpenGLES2Backend& backend, State& pipeline, const DeviceQuantizePipelineState& state);

} // namespace GLES2
} // namespace DeviceQuantizePipeline
} // namespace bmsx

#endif // BMSX_DEVICE_QUANTIZE_GLES2_PIPELINE_H
