#pragma once

#include "render/backend/backend.h"
#include "render/presentation_chain.h"
#include "render/host_overlay/commands.h"
#include "render/host_overlay/clip.h"
#include "render/host_overlay/transform.h"
#include "render/host_overlay/atlas.h"
#include "render/host_overlay/bitmap.h"
#include "render/host_overlay/gles2/draw_list.h"
#include "render/shared/bitmap_font.h"
#include <unordered_map>

#if BMSX_ENABLE_GLES2
#include "render/backend/gles2/backend.h"
#endif

namespace bmsx {

#if BMSX_ENABLE_GLES2
struct HostBitmapGLES2Texture {
	TextureHandle texture = nullptr;
	u32 revision = 0u;
};

struct HostOverlayGLES2State {
	HostOverlayClipState clip;
	HostOverlayTransform transform;
	HostOverlayGLES2DrawList drawList;
	u32 generation = 0u;
	GLuint program = 0;
	GLint attribPos = -1;
	GLint attribUv = -1;
	GLint attribColor = -1;
	GLint uniformResolution = -1;
	GLint uniformSampleMode = -1;
	GLint uniformDisplay = -1;
	GLint uniformScreenRange = -1;
	f32 pixelScale = 1;
	GLuint vbo = 0;
	TextureHandle whiteTexture = nullptr;
	std::unordered_map<const HostAtlas*, HostAtlasGLES2Texture> atlases;
	std::unordered_map<const HostBitmap*, HostBitmapGLES2Texture> bitmaps;
	TextureHandle frameTexture = nullptr;
};

void bootstrapHostOverlayGLES2(OpenGLES2Backend& backend, HostOverlayGLES2State& pipeline);
void shutdownHostOverlayGLES2(OpenGLES2Backend& backend, HostOverlayGLES2State& pipeline);
void beginHostOverlayGLES2(OpenGLES2Backend& backend, HostOverlayGLES2State& pipeline, const Host2DPipelineState& state);
void renderHost2DEntryGLES2(OpenGLES2Backend& backend, HostOverlayGLES2State& pipeline, Host2DKind kind, Host2DRef ref);
void endHostOverlayGLES2(OpenGLES2Backend& backend, HostOverlayGLES2State& pipeline);
#endif

} // namespace bmsx
