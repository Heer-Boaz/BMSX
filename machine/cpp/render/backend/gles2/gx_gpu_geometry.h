#pragma once

#include "machine/devices/gx/gpu_command_storage.h"
#include "render/backend/gles2/gx_gpu_vram_rect.h"
#include "render/backend/gx_gpu_dirty_regions.h"

#include <cstddef>

namespace bmsx {

// GLES2 converts integer attributes in the vertex fetch unit. The low three
// bytes of the packet word are RGB; its opcode byte isn't a vertex attribute.
struct GxGpuSolidVertex {
	f32 x, y;
	u32 color;
};

struct GxGpuTextureSource {
	u16 pageX, pageY;
	u16 clutX, clutY;
};

struct GxGpuTexturedVertex {
	i16 x, y;
	u32 color;
	i16 u, v, du, dv;
	GxGpuTextureSource source;
};

static_assert(sizeof(GxGpuSolidVertex) == 12);
static_assert(sizeof(GxGpuTexturedVertex) == 24);

// The same winding and diagonal for streamed geometry and the fixed
// transfer index buffer.
inline void gxGpuWriteQuadIndices(u16* indices, u32 base) {
	indices[0] = base;     indices[1] = base + 1; indices[2] = base + 2;
	indices[3] = base + 2; indices[4] = base + 1; indices[5] = base + 3;
}

enum class GxGpuMaterial : u8 { Solid, Textured, Transfer };

enum class GxGpuRenderMode : u8 { Opaque, Hardware, TwoPass, ShaderBlend };

struct GxGpuBatchState {
	u32 topLeft, bottomRight;
	u32 yAddressWord, maskBitMode, textureWindow;
	GxGpuMaterial material;
	GxGpuRenderMode renderMode;
	u8 skippedLineParity, textureMode, blendMode;
	bool dither, rawTexture;

	bool operator==(const GxGpuBatchState&) const = default;
};

struct GxGpuPrimitiveBatch {
	GxGpuBatchState state;
	GxGpuVramCopyRect bounds;
	u16 firstPrimitive, primitiveCount;
	u32 firstIndex, indexCount;
	// GP0(02) retains its opcode, so even a black clear has a nonzero word.
	// clearIndices is the replaceable prefix of a proven full-coverage run.
	u32 clearWord;
	union { u16 clearIndices; u16 transferIndex; };
	u8 vertexOffset;
	bool readBarrier;
};

struct GxGpuTextureRead {
	// A page spans at most 16 cell rows; a palette spans one.
	u64 columns;
	u16 rows;
	u8 firstRow, clutRow, clutColumn, clutCount;

	GxGpuVramCells texels() const { return {columns, static_cast<u64>(rows) << firstRow}; }
	GxGpuVramCells palette() const {
		return {std::rotl((u64{1} << clutCount) - 1u, clutColumn), u64{1} << clutRow};
	}
};

// One packed vertex stream and one u16 index stream, across all batches.
// One slot fits a textured quad or a Gouraud line with its two end caps.
// A sprite crossing texture page seams consumes one slot per emitted quad,
// but remains one primitive for sampler dependencies and damage.
struct GxGpuGeometry {
	static constexpr u32 kCapacity = GX_GPU_COMMAND_CAPACITY * 2u;
	static constexpr u32 kVertexBytes = kCapacity * 4u * sizeof(GxGpuTexturedVertex);
	static_assert(kCapacity * 6u < 65536u); // One quad per fill primitive.
	static_assert(kVertexBytes / sizeof(GxGpuSolidVertex) <= 65536u);
	alignas(32) std::array<std::byte, kVertexBytes> vertices;
	alignas(32) std::array<u16, kCapacity * 12u> indices;
	std::array<GxGpuVramCopyRect, kCapacity> bounds;
	std::array<GxGpuTextureRead, kCapacity> reads;
	std::array<GxGpuPrimitiveBatch, kCapacity> batches;
	u32 vertexBytes, indexCount, primitiveCount, batchCount;
	u32 commandIndex, segment;

	void build(const GxGpuCommandStorage& commands, size_t limit, u32 rowMask, bool coherentFetch);
};

} // namespace bmsx
