#pragma once

#include "machine/devices/gx/gpu_command_storage.h"
#include "render/backend/gles2/gx_gpu_vram_rect.h"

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

enum class GxGpuMaterial : u8 { Solid, Textured, OpaqueWord, ZeroGain, Transfer };

enum class GxGpuRenderMode : u8 { Opaque, Hardware, TwoPass, ShaderBlend };

struct GxGpuBatchState {
	u32 topLeft, bottomRight;
	u32 yAddressWord, maskBitMode, textureWindow;
	GxGpuMaterial material;
	GxGpuRenderMode renderMode;
	u8 skippedLineParity, textureMode, blendMode;
	bool dither, polygon, rawTexture;

	bool operator==(const GxGpuBatchState&) const = default;
};

struct GxGpuPrimitiveBatch {
	GxGpuBatchState state;
	GxGpuVramCopyRect bounds;
	u32 firstPrimitive, primitiveCount;
	u32 firstIndex, indexCount;
	u16 transferIndex;
	u8 vertexOffset;
	bool readBarrier;
};

struct GxGpuTextureRead {
	u16 x, y, width, height;
	u16 clutX, clutY, clutWidth;
};

// One packed vertex stream and one u16 index stream, across all batches.
// The largest primitive by bytes is a four-corner sprite; the largest
// index list is a Gouraud line with its two end caps. Polylines can span
// multiple uploads; the command boundary also has room for a wrapped fill.
struct GxGpuGeometry {
	static constexpr u32 kCapacity = GX_GPU_COMMAND_CAPACITY * 2u;
	static constexpr u32 kVertexBytes = kCapacity * 4u * sizeof(GxGpuTexturedVertex);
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
