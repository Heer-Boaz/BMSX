#pragma once

#include "render/backend/gles2/backend.h"
#include "render/backend/gles2/gx_gpu_vram_rect.h"
#include "render/backend/gx_gpu_dirty_regions.h"
#include "render/backend/gx_gpu_render_rules.h"

namespace bmsx {

// All targets store native RGB5_A1. Each disjoint region owns its words
// until eviction. Scanout and GPUREAD see the owners directly. Texture,
// blend and mask reads share one immutable view of the demanded VRAM cells.
class GxGpuDrawTargets {
public:
	static constexpr size_t kRegionCount = 2;

	// Placed vertices range from -1024 to 2046, independent of VRAM size.
	// The power-of-two viewport keeps integer and half-pixel edges exact
	// through clip space, including mirrored half-texel gradients.
	static constexpr i32 kViewportMin = -GX_GPU_VERTEX_COORD_PERIOD;
	static constexpr i32 kViewportExtent = GX_GPU_VERTEX_COORD_PERIOD * 2;

	void initialize(OpenGLES2Backend& backend, GxGpuDrawTargetMode mode,
		GLES2Texture& base, GLuint baseFramebuffer, GLES2Texture& baseSample, GLuint vertices);
	void shutdown();
	bool enabled() const { return m_mode != GxGpuDrawTargetMode::FullVram; }
	bool hardwareBlending() const { return m_mode == GxGpuDrawTargetMode::SmallRgb5Mali; }
	void bindHardwareBlend(u32 mode);
	void select(const GxGpuVramCopyRect& bounds);
	void markDrawn(const GxGpuVramCopyRect& bounds);
	void markWritten(const GxGpuVramCopyRect& bounds);

	struct Transfer {
		struct Vertex { u16 x, y, u, v; };
		struct Draw { GLuint framebuffer; i32 left, top; u32 firstQuad, quadCount; };
		// A row can cross a source wrap, a destination wrap and both edges
		// of every resident region. Each resulting strip emits one quad.
		static constexpr size_t kRowSegments = 3u + 2u * kRegionCount;
		static constexpr size_t kQuadCapacity = GX_GPU_TRANSFER_MAX_HEIGHT * kRowSegments;
		std::array<Vertex, kQuadCapacity * 4u> vertices;
		std::array<Draw, kRegionCount + 1u> draws;
		u32 quadCount;
		size_t drawCount;
		void append(u32 x, u32 y, u32 width, u32 height, u32 u, u32 v);
	};
	void prepareUpload(Transfer& transfer, u32 sourceOffset, u32 x, u32 y, u32 width,
		u32 rows, u32 tail, u32 yAddressWord);
	void prepareCopy(Transfer& transfer, u32 sourceX, u32 sourceY, u32 x, u32 y, u32 width,
		u32 height, u32 yAddressWord);

	void synchronizeSource(const GxGpuVramCopyRect& bounds);
	void synchronizeSourceLogical(u32 x, u32 y, u32 width, u32 height, u32 yAddressWord);
	void resolveAll();
	void replace(bool fromSnapshot);
	GxGpuVramCopyRect takeSnapshotDamage() { return std::exchange(m_snapshotDirty, {}); }
	void bind(i32 logicalYBase);
	const GxGpuVramCopyRect& bounds() const;
	GLES2Texture& color();
	void bindReadTextures();
	struct ReadUniforms {
		std::array<GLint, kRegionCount> rects{};
		u64 revision = 0;
		void initialize(GLuint program);
	};
	void publishReadUniforms(ReadUniforms& uniforms) const;

private:
	struct Entry {
		GLES2Texture color{};
		GLuint framebuffer = 0;
		GxGpuVramCopyRect bounds{};
		GxGpuDirtyRegions dirty;
		u64 used = 0;
		bool valid = false;
	};
	void allocate(Entry& entry, i32 width, i32 height);
	void materialize(Entry& entry);
	void invalidate(const GxGpuVramCopyRect& bounds);
	template<class Emit>
	void prepareTransfer(Transfer& transfer, u32 x, u32 y, u32 width, u32 rows,
		u32 tail, u32 yAddressWord, Emit emit);
	void copy(GLES2Texture& source, GLuint framebuffer,
		i32 sourceX, i32 sourceY, i32 targetX, i32 targetY, i32 width, i32 height);

	OpenGLES2Backend* m_backend = nullptr;
	GxGpuDrawTargetMode m_mode = GxGpuDrawTargetMode::FullVram;
	GLES2Texture* m_base = nullptr;
	GLuint m_baseFramebuffer = 0, m_sampleFramebuffer = 0, m_vertices = 0;
	GxGpuVramCopyRect m_baseBounds{}, m_snapshotDirty{};
	GxGpuDirtyRegions m_sourceDirty;
	std::array<Entry, kRegionCount> m_entries{};
	GLuint m_copyProgram = 0;
	GLint m_region = -1;
	size_t m_current = 0;
	u64 m_clock = 0, m_revision = 1;
	u64 m_selections = 0, m_resizes = 0, m_resolves = 0, m_sampleCopies = 0;
};

} // namespace bmsx
