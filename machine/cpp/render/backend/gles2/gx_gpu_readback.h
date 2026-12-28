#pragma once

#include "render/backend/gles2/gx_gpu_draw_targets.h"
#if BMSX_PLATFORM_SNESMINI
#include "render/backend/gles2/snesmini/mali_mapped_image.h"
#endif
#include <span>

namespace bmsx {

// Download two physical GX words per RGBA8 fragment. GPUREAD and full
// snapshots both update the machine's VRAM mirror in place.
class GxGpuReadback {
public:
	void initialize(OpenGLES2Backend& backend, GLuint vertex, const char* defines);
	void shutdown();
	void download(OpenGLES2Backend& backend, GxGpuDrawTargets& targets,
		const GxGpuReadbackRequest& request, std::span<u16> vram, std::span<u16> staging);

private:
	GLuint m_program = 0;
	GLint m_params = -1;
	GxGpuDrawTargets::ReadUniforms m_vram;
	GLES2Texture m_texture{};
#if BMSX_PLATFORM_SNESMINI
	MaliMappedImage m_image;
#endif
};

} // namespace bmsx
