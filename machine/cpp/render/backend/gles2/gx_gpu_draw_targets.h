#pragma once

#include "render/backend/gles2/backend.h"
#include "render/backend/gles2/gx_gpu_vram_rect.h"
#include "render/backend/gx_gpu_dirty_regions.h"
#include "render/backend/gx_gpu_render_rules.h"
#include <vector>

namespace bmsx {

struct GxGpuBatchState;

// All targets store native RGB5_A1. Each disjoint region owns its words
// until eviction. Scanout, GPUREAD and checkpoints see the owners directly. Sampling
// reads the base, resolving only demanded cells still owned by a target.
class GxGpuDrawTargets {
public:
	static constexpr size_t kRegionCount = 2;

	// Placed vertices range from -1024 to 2046, independent of VRAM size.
	// The power-of-two viewport keeps integer and half-pixel edges exact
	// through clip space, including mirrored half-texel gradients.
	static constexpr i32 kViewportMin = -GX_GPU_VERTEX_COORD_PERIOD;
	static constexpr i32 kViewportExtent = GX_GPU_VERTEX_COORD_PERIOD * 2;

	void initialize(OpenGLES2Backend& backend,
		GLES2Texture& base, GLuint baseFramebuffer);
	void shutdown();
	void bindOpaque(u32 maskBitMode);
	void bindHardwareBlend(const GxGpuBatchState& state);
	bool select(const GxGpuVramCopyRect& bounds, bool overwrite = false);
	void clear(u32 word);
	void selectCopy(u32 x, u32 y, u32 width, u32 height, u32 yAddressWord);
	void markDrawn(const GxGpuVramCopyRect& bounds);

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
	void prepareCopy(Transfer& transfer, GxGpuDirtyRegions& demand, u32 sourceX, u32 sourceY,
		u32 x, u32 y, u32 width, u32 height, u32 yAddressWord, u32 feedbackX);

	bool hasDirtyTargets() const;
	void synchronizeSource(GxGpuDirtyRegions& demand);
	void replace(bool fromSnapshot);
	GxGpuVramCopyRect takeSnapshotDamage();
	void prepareCheckpoint(Transfer& transfer, size_t slot);
	GLES2Texture& prepareRestore(Transfer& transfer, size_t slot);
	void releaseCheckpoints();
	void bind(i32 logicalYBase);
	const GxGpuVramCopyRect& bounds() const;
	GLES2Texture& color();
	void bindReadTextures();
	struct ReadUniforms {
		std::array<GLint, kRegionCount> rects{};
		GLint sizes = -1;
		u64 revision = 0;
		void initialize(GLuint program);
	};
	void publishReadUniforms(ReadUniforms& uniforms) const;

private:
	struct Entry {
		GLES2Texture color{};
		GxGpuVramCopyRect bounds{};
		GxGpuDirtyRegions dirty;
		u64 used = 0;
		bool valid = false;
	};
	struct Checkpoint {
		GLES2Texture color{};
		GxGpuDirtyRegions damage;
	};
	void allocate(GLES2Texture& color, i32 width, i32 height);
	void publishDamage();
	void materialize(Entry& entry, const GxGpuDirtyRegions* demand = nullptr);
	void invalidate(const GxGpuVramCopyRect& bounds, bool overwrite);
	template<u8 Kind, class Emit>
	void prepareTransfer(Transfer& transfer, u32 x, u32 y, u32 width, u32 rows,
		u32 tail, u32 yAddressWord, Emit emit);
	void copy(GLuint framebuffer, GLES2Texture& target,
		i32 sourceX, i32 sourceY, i32 targetX, i32 targetY, i32 width, i32 height);

	OpenGLES2Backend* m_backend = nullptr;
	GLES2Texture* m_base = nullptr;
	GLuint m_baseFramebuffer = 0;
	GxGpuVramCopyRect m_baseBounds{}, m_snapshotDirty{};
	// Accumulate bounds per draw target and for transfers. Only a capture
	// distributes those writes to the CPU snapshot and individual history slots.
	std::array<GxGpuVramCopyRect, kRegionCount + 1u> m_damage{};
	std::vector<Checkpoint> m_checkpoints;
	std::array<Entry, kRegionCount> m_entries{};
	size_t m_current = 0;
	u64 m_clock = 0, m_revision = 1;
	u64 m_selections = 0, m_resizes = 0, m_resolves = 0;
};

} // namespace bmsx
