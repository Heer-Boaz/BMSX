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
	f32 u, v;
	GxGpuTextureSource source;
};

// Lines use the wide stride for signed dy, unsigned dx and a split RGB
// slope. The opcode byte selects the corner of the conservative line quad.
struct GxGpuLineVertex {
	i16 x, y;
	u32 color;
	i16 dy, drHigh, dgHigh, dbHigh;
	u16 dx, drLow, dgLow, dbLow;
};

// Native triangle planes, relative to their common leftmost vertex.
// The low halfwords of a step vector are followed by its three high
// nibbles. Textured Gouraud triangles append a second pair for U/V.
constexpr u8 GX_PLANE_RGB = 1u;
constexpr u8 GX_PLANE_UV = 2u;
constexpr u8 GX_PLANE_BOTH = GX_PLANE_RGB | GX_PLANE_UV;
constexpr u8 GX_PLANE_SPRITE = 4u;

struct GxGpuPlaneOrigin {
	i16 x, y, anchorX, anchorY;
	u32 color;
	u16 pageU, pageV, clutX, clutY;
};

// Unit ramps need just their diagonal steps. Q12 fits in signed
// halfwords here, so the fetch unit sign-extends both in one attribute.
struct GxGpuSpritePolygonVertex {
	GxGpuPlaneOrigin origin;
	i16 du, dv;
};

struct GxGpuPolygonVertex {
	GxGpuPlaneOrigin origin;
	u16 dx[4], dy[4];
};

struct GxGpuShadedTextureVertex {
	GxGpuPolygonVertex polygon;
	u16 dudx, dvdx, dudy, dvdy, highX, highY;
};

static_assert(sizeof(GxGpuSpritePolygonVertex) == 24);
static_assert(sizeof(GxGpuPolygonVertex) == 36);
static_assert(sizeof(GxGpuShadedTextureVertex) == 48);
static_assert(sizeof(GxGpuLineVertex) == sizeof(GxGpuTexturedVertex));
static_assert(sizeof(GxGpuSolidVertex) == 12);
static_assert(sizeof(GxGpuTexturedVertex) == 24);

// The same winding and diagonal for streamed geometry and the fixed
// transfer index buffer.
inline void gxGpuWriteQuadIndices(u16* indices, u32 base) {
	indices[0] = base;     indices[1] = base + 1; indices[2] = base + 2;
	indices[3] = base + 2; indices[4] = base + 1; indices[5] = base + 3;
}

enum class GxGpuMaterial : u8 { Solid, Textured, Line, Transfer };

enum class GxGpuRenderMode : u8 { Opaque, Hardware, TwoPass, ShaderBlend };

struct GxGpuBatchState {
	u32 topLeft, bottomRight;
	u32 yAddressWord, maskBitMode, textureWindow;
	GxGpuMaterial material;
	GxGpuRenderMode renderMode;
	u8 skippedLineParity, textureMode, blendMode, planes;
	bool dither, rawTexture;

	GxGpuVramCopyRect drawingArea() const {
		return {static_cast<i32>(gxGpuDrawingAreaLeft(topLeft, bottomRight)),
			static_cast<i32>(gxGpuDrawingAreaTop(topLeft, bottomRight, yAddressWord)),
			static_cast<i32>(gxGpuDrawingAreaRightExclusive(topLeft, bottomRight)),
			static_cast<i32>(gxGpuDrawingAreaBottomExclusive(topLeft, bottomRight, yAddressWord))};
	}

	bool sameDrawingArea(const GxGpuBatchState& other) const {
		return topLeft == other.topLeft && bottomRight == other.bottomRight && yAddressWord == other.yAddressWord;
	}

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
	u8 vertexOffset, vertexStride;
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
// One index slot fits one quad. Reserve bytes independently for planes.
// A sprite crossing texture page seams consumes one slot per emitted quad,
// but remains one primitive for sampler dependencies and damage.
struct GxGpuGeometry {
	static constexpr u32 kCapacity = GX_GPU_COMMAND_CAPACITY * 2u;
	static constexpr u32 kVertexBytes = kCapacity * 4u * sizeof(GxGpuTexturedVertex);
	static_assert(kCapacity * 6u < 65536u); // One quad per fill primitive.
	static_assert(kVertexBytes / sizeof(GxGpuSolidVertex) <= 65536u);
	alignas(32) std::array<std::byte, kVertexBytes> vertices;
	alignas(32) std::array<u16, kCapacity * 6u> indices;
	std::array<GxGpuVramCopyRect, kCapacity> bounds;
	std::array<GxGpuTextureRead, kCapacity> reads;
	std::array<GxGpuPrimitiveBatch, kCapacity> batches;
	u32 vertexBytes, indexCount, primitiveCount, batchCount;
	u32 commandIndex;

	struct DrawArea { u32 first, columns, rows; };
	DrawArea primaryArea, secondaryArea;
	u32 projectedEnd;

	GxGpuVramCopyRect projectDrawRegion(u32 index, const GxGpuVramCopyRect& draw, i32 rows);
	void build(const GxGpuCommandStorage& commands, size_t limit, u32 rowMask, bool coherentFetch);
};

} // namespace bmsx
