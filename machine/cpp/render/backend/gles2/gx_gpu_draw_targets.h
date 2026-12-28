#pragma once

#include "render/backend/gles2/backend.h"
#include "render/backend/gles2/gx_gpu_vram_rect.h"
#include "render/backend/gx_gpu_dirty_regions.h"
#include "render/backend/gx_gpu_render_rules.h"

namespace bmsx {

// All targets store native RGB5_A1. Each disjoint region owns its words
// until eviction. Sampling, scanout and GPUREAD can use the owner directly.
class GxGpuDrawTargets {
public:
	// Placed vertices range from -1024 to 2046, independent of VRAM size.
	// Keep them inside the clip volume without changing the pixel grid.
	static constexpr i32 kViewportMin = -GX_GPU_VERTEX_COORD_PERIOD / 2;
	static constexpr i32 kViewportExtent = GX_GPU_VERTEX_COORD_PERIOD - kViewportMin;

	void initialize(OpenGLES2Backend& backend, GxGpuDrawTargetMode mode,
		GLES2Texture& base, GLuint baseFramebuffer, GLES2Texture& baseSample, GLuint vertices);
	void shutdown();
	bool enabled() const { return m_mode != GxGpuDrawTargetMode::FullVram; }
	bool hardwareBlending() const { return m_mode == GxGpuDrawTargetMode::SmallRgb5Mali; }
	void bindHardwareBlend(u32 mode);
	void select(const GxGpuVramCopyRect& bounds);
	void markDrawn(const GxGpuVramCopyRect& bounds);
	void markWritten(const GxGpuVramCopyRect& bounds);
	void drawTransfer(u32 x, u32 y, u32 width, u32 height, u32 yAddressWord,
		GLint targetOrigin, GLsizei vertexCount);
	void synchronizeSource(const GxGpuVramCopyRect& bounds);
	void synchronizeSourceLogical(u32 x, u32 y, u32 width, u32 height, u32 yAddressWord);
	void synchronizeDestination(const GxGpuVramCopyRect& bounds);
	void resolveAll();
	void replace(bool fromSnapshot);
	GxGpuVramCopyRect takeSnapshotDamage() { return std::exchange(m_snapshotDirty, {}); }
	void bind(i32 logicalYBase);
	const GxGpuVramCopyRect& bounds() const;
	GLES2Texture& destinationSample();
	GLES2Texture& color();
	void bindReadTextures();
	struct ReadUniforms {
		std::array<GLint, 2> rects{};
		u64 revision = 0;
		void initialize(GLuint program);
	};
	void publishReadUniforms(ReadUniforms& uniforms) const;

private:
	struct Entry {
		GLES2Texture color{}, sample{};
		GLuint framebuffer = 0, sampleFramebuffer = 0;
		GxGpuVramCopyRect bounds{};
		GxGpuDirtyRegions dirty, sampleDirty;
		u64 used = 0;
		bool valid = false;
	};
	void allocate(Entry& entry, i32 width, i32 height);
	void materialize(Entry& entry);
	void invalidate(const GxGpuVramCopyRect& bounds);
	void drawOutsideCache(GxGpuVramCopyRect bounds, u32 owners, GLsizei vertexCount);
	void copy(GLES2Texture& source, GLuint framebuffer,
		i32 sourceX, i32 sourceY, i32 targetX, i32 targetY, i32 width, i32 height);

	OpenGLES2Backend* m_backend = nullptr;
	GxGpuDrawTargetMode m_mode = GxGpuDrawTargetMode::FullVram;
	GLES2Texture* m_base = nullptr;
	GLES2Texture* m_baseSample = nullptr;
	GLuint m_baseFramebuffer = 0, m_baseSampleFramebuffer = 0, m_vertices = 0;
	GxGpuVramCopyRect m_baseBounds{}, m_snapshotDirty{};
	GxGpuDirtyRegions m_sourceDirty;
	std::array<Entry, 2> m_entries{};
	GLuint m_copyProgram = 0;
	GLint m_region = -1;
	size_t m_current = 0;
	u64 m_clock = 0, m_revision = 1;
	u64 m_selections = 0, m_resizes = 0, m_resolves = 0, m_sampleCopies = 0;
};

} // namespace bmsx
