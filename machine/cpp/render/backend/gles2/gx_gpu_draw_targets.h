#pragma once

#include "render/backend/gles2/backend.h"
#include "render/backend/gles2/gx_gpu_vram_rect.h"
#include "render/backend/gx_gpu_dirty_regions.h"
#include "render/backend/gx_gpu_render_rules.h"
#if BMSX_PLATFORM_SNESMINI
#include "render/backend/gles2/snesmini/mali_fence.h"
#endif
#include <span>
#include <vector>

namespace bmsx {

struct GxGpuBatchState;
struct GxGpuGeometry;
struct GxGpuPcrtcScanout;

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

	void initialize(OpenGLES2Backend& backend, GLES2Texture& base,
		const char* vramShaderDefines, std::span<u16> quadIndices);
	void shutdown();
	void bindOpaque(u32 maskBitMode);
	void bindHardwareBlend(const GxGpuBatchState& state);
	bool select(const GxGpuVramCopyRect& bounds, u32 clearWord = 0u, GxGpuGeometry* geometry = nullptr, u32 index = 0u);
	void selectCopy(u32 x, u32 y, u32 width, u32 height, u32 yAddressWord);
	void markDrawn(const GxGpuVramCopyRect& bounds);

	void upload(GLES2Texture& source, u32 sourceOffset, u32 x, u32 y, u32 width,
		u32 rows, u32 tail, u32 yAddressWord, u32 maskBitMode);
	void copy(GxGpuDirtyRegions& demand, u32 sourceX, u32 sourceY, u32 x, u32 y,
		u32 width, u32 height, u32 yAddressWord, u32 feedbackX, u32 maskBitMode);

	bool hasDirtyTargets() const;
	void synchronizeSource(GxGpuDirtyRegions& demand);
	void replace(bool fromSnapshot);
	GxGpuVramCopyRect takeSnapshotDamage();
	bool captureCheckpoint(size_t slot, std::span<GxGpuVramCopyRect> regions);
	void restoreCheckpoint(size_t slot);
	void releaseCheckpoints();
	void bind(i32 logicalYBase);
	const GxGpuVramCopyRect& bounds() const;
	GLES2Texture& color();
	void bindReadTextures();
	// A borrowed VFB or an extracted field in the display spare.
	// Wrapped or split sources need full PCRTC composition instead.
	GLES2Texture* selectDisplay(const GxGpuPcrtcScanout& scanout, i32 width, i32 height, bool quantize);
	void releaseDisplay() { m_displayOwner = nullptr; }
	struct ReadUniforms {
		std::array<GLint, kRegionCount> rects{};
		GLint sizes = -1;
		u64 revision = 0;
		void initialize(GLuint program);
	};
	void publishReadUniforms(ReadUniforms& uniforms) const;

private:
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
		GLuint vertexBuffer = 0, indexBuffer = 0;
		GLuint program = 0;
		GLint setMaskBitUniform = -1, sourceScale = -1;
		i32 sourceWidth = 0, sourceHeight = 0, rowStep = 1, sourceY = 0;
		bool setMaskBit = false;

		void initialize(OpenGLES2Backend& backend, const char* vramShaderDefines, std::span<u16> quadIndices);
		void append(u32 x, u32 y, u32 width, u32 height, u32 u, u32 v);
	};
	struct Entry {
		GLES2Texture color{};
		GxGpuVramCopyRect bounds{};
		GxGpuDirtyRegions dirty;
#if BMSX_PLATFORM_SNESMINI
		MaliFence readers;
#endif
		u64 used = 0;
		bool valid = false;
	};
	struct Checkpoint {
		GLES2Texture color{};
		GxGpuDirtyRegions damage;
	};
	void allocate(GLES2Texture& color, i32 width, i32 height);
	void replaceBacking(Entry& entry, i32 width, i32 height);
	void detachDisplay(Entry& entry, bool overwrite);
	void clear(u32 word);
	void restoreDisplayMargins(const Entry& entry, const GxGpuVramCopyRect& cut);
	void loadBacking(GLES2Texture& target, GLES2Texture& source, i32 width, i32 rows, i32 x, i32 y, i32 rowStep);
	void publishDamage();
	void materialize(Entry& entry, const GxGpuDirtyRegions* demand = nullptr);
	void invalidate(const GxGpuVramCopyRect& bounds, bool overwrite);
	template<class Emit>
	void visitBase(const GxGpuVramCopyRect& bounds, const Emit& emit, size_t index = 0) const;
	template<u8 Kind, class Emit>
	void prepareTransfer(u32 x, u32 y, u32 width, u32 rows,
		u32 tail, u32 yAddressWord, Emit emit);
	void blit(GLES2Texture& source, u32 maskBitMode, i32 rowStep = 1, i32 sourceY = 0);

	OpenGLES2Backend* m_backend = nullptr;
	GLES2Texture* m_base = nullptr;
	Transfer m_transfer;
	GxGpuVramCopyRect m_baseBounds{}, m_snapshotDirty{};
	// Accumulate bounds per draw target and for transfers. Only a capture
	// distributes those writes to the CPU snapshot and individual history slots.
	std::array<GxGpuVramCopyRect, kRegionCount + 1u> m_damage{};
	std::vector<Checkpoint> m_checkpoints;
	std::array<Entry, kRegionCount> m_entries{};
	// The view borrows the owner's color until its first write. The
	// detached color then lives in m_front through any number of holds.
	Entry* m_displayOwner = nullptr;
	GLES2Texture m_view{}, m_front{};
#if BMSX_PLATFORM_SNESMINI
	MaliFence m_frontReaders;
#endif
	size_t m_current = 0;
	u64 m_clock = 0, m_revision = 1;
	u64 m_selections = 0, m_resizes = 0, m_resolves = 0;
};

} // namespace bmsx
