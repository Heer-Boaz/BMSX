#pragma once

#include "machine/devices/gx/gpu_command_storage.h"
#include "render/backend/gles2/gx_gpu_vram_rect.h"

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

enum class GxGpuMaterial : u8 { Solid, Textured, OpaqueWord, ZeroGain, Transfer };

struct GxGpuBatchState {
	u32 topLeft, bottomRight;
	u32 yAddressWord, maskBitMode, textureWindow;
	GxGpuMaterial material;
	u8 skippedLineParity, textureMode, blendMode;
	bool blend, hardwareBlend, dither, polygon, rawTexture;

	bool operator==(const GxGpuBatchState&) const = default;
};

struct GxGpuPrimitiveBatch {
	GxGpuBatchState state;
	GxGpuVramCopyRect bounds;
	u32 firstPrimitive, primitiveCount;
	u32 firstVertex, vertexCount;
	u32 transferIndex;
	bool readBarrier;
};

struct GxGpuTextureRead {
	u16 x, y, width, height;
	u16 clutX, clutY, clutWidth;
};

// One emission pass, one upload per format. A transfer or a read dependency
// separates draws, not uploads. Only a polyline can span multiple generations.
struct GxGpuGeometry {
	static constexpr u32 kCapacity = GX_GPU_COMMAND_CAPACITY * 2u;
	std::array<GxGpuSolidVertex, kCapacity * 6u> solid;
	std::array<GxGpuTexturedVertex, kCapacity * 6u> textured;
	std::array<GxGpuVramCopyRect, kCapacity> bounds;
	std::array<GxGpuTextureRead, kCapacity> reads;
	std::array<GxGpuPrimitiveBatch, kCapacity> batches;
	u32 solidCount, texturedCount, primitiveCount, batchCount;
	u32 commandIndex, segment;

	void build(const GxGpuCommandStorage& commands, size_t limit, u32 rowMask, bool hardwareBlending);
};

} // namespace bmsx
