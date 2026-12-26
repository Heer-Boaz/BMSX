#pragma once

#include "machine/devices/gx/gpu_command_buffer.h"
#include "spec/gx/vram.h"
#include "machine/devices/gx/gpu_display.h"

#include <algorithm>
#include <array>

namespace bmsx {

constexpr i32 GX_GPU_MAX_PRIMITIVE_WIDTH = 1024;
constexpr i32 GX_GPU_MAX_PRIMITIVE_HEIGHT = 512;
constexpr i32 GX_GPU_VERTEX_COORD_PERIOD = 0x800;
constexpr size_t GX_GPU_TRIANGLE_ATTRIBUTE_PLANE_PHASES = 3u;
constexpr size_t GX_GPU_TRIANGLE_UV_COMPONENTS = 2u;
constexpr size_t GX_GPU_TRIANGLE_COLOR_COMPONENTS = 3u;
constexpr i32 GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS = 12;
constexpr i64 GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE = 1 << GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
constexpr u32 GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK = 0xfffffu;
constexpr u32 GX_GPU_TEXTURE_SOURCE_COMMAND_OVERLAP = 1u;
constexpr u32 GX_GPU_TEXTURE_SOURCE_BATCH_OVERLAP = 2u;

inline i32 gxGpuTriangleAttributeSignedStep(u32 word) {
	return (word & 0x80000u) != 0u ? static_cast<i32>(word) - 0x100000 : static_cast<i32>(word);
}

// Conservative texel bounds for an affine fixed-point plane over a draw box.
inline void gxGpuTextureAxisBounds(std::array<i32, 4u>& out, size_t offset,
	u32 base, u32 stepX, u32 stepY, i32 width, i32 height, u32 andMask, u32 orMask) {
	const i32 start = static_cast<i32>(base & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK);
	const i32 dx = gxGpuTriangleAttributeSignedStep(stepX & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK) * (width - 1);
	const i32 dy = gxGpuTriangleAttributeSignedStep(stepY & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK) * (height - 1);
	const i32 low = start + std::min(0, dx) + std::min(0, dy);
	const i32 high = start + std::max(0, dx) + std::max(0, dy);
	if (andMask != 0xffu || orMask != 0u || low < 0 || high > static_cast<i32>(GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK)) {
		out[offset] = static_cast<i32>(orMask);
		out[offset + 1u] = static_cast<i32>((andMask | orMask) + 1u);
	} else {
		out[offset] = low >> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
		out[offset + 1u] = (high >> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS) + 1;
	}
}

enum class GxGpuRasterKind : u8 {
	Polygon,
	Rectangle,
	Line,
};

inline i32 gxGpuTriangleRasterShift(i32 coord0, i32 coord1, i32 coord2) {
	const i32 minimum = coord0 < coord1 ? (coord0 < coord2 ? coord0 : coord2) : (coord1 < coord2 ? coord1 : coord2);
	return minimum < -(GX_GPU_VERTEX_COORD_PERIOD >> 1) ? GX_GPU_VERTEX_COORD_PERIOD : 0;
}

inline void gxGpuTriangleAttributePlane(
	u32* out,
	size_t outOffset,
	size_t componentCount,
	i64 determinant,
	i32 x0,
	i32 y0,
	i32 x1,
	i32 y1,
	i32 x2,
	i32 y2) {
	const i32 anchor = x1 <= x0 ? (x2 <= x1 ? 2 : 1) : (x2 < x0 ? 2 : 0);
	const i32 anchorX = anchor == 0 ? x0 : (anchor == 1 ? x1 : x2);
	const i32 anchorY = anchor == 0 ? y0 : (anchor == 1 ? y1 : y2);
	for (size_t component = 0; component < componentCount; component += 1u) {
		const i64 value0 = out[outOffset + component];
		const i64 value1 = out[outOffset + componentCount + component];
		const i64 value2 = out[outOffset + componentCount * 2u + component];
		const i64 stepXQuotient = ((value1 - value0) * static_cast<i64>(y2 - y1) - (value2 - value1) * static_cast<i64>(y1 - y0)) * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE / determinant;
		const i64 stepYQuotient = (static_cast<i64>(x1 - x0) * (value2 - value1) - static_cast<i64>(x2 - x1) * (value1 - value0)) * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE / determinant;
		const u32 stepXRaw = static_cast<u32>(stepXQuotient) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
		const u32 stepYRaw = static_cast<u32>(stepYQuotient) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
		const i32 stepX = gxGpuTriangleAttributeSignedStep(stepXRaw);
		const i32 stepY = gxGpuTriangleAttributeSignedStep(stepYRaw);
		const i64 anchorValue = anchor == 0 ? value0 : (anchor == 1 ? value1 : value2);
		out[outOffset + component] = static_cast<u32>(anchorValue * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE + (GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE >> 1u) - static_cast<i64>(anchorX) * stepX - static_cast<i64>(anchorY) * stepY) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
		out[outOffset + componentCount + component] = stepXRaw;
		out[outOffset + componentCount * 2u + component] = stepYRaw;
	}
}

inline i32 gxGpuVertexY(u32 word) {
	return gxGpuSigned11(word >> 16u);
}

inline i32 gxGpuDrawingOffsetY(u32 word) {
	return gxGpuSigned11(word >> 11u);
}

inline bool gxGpuCommandRawTextureEnabled(u32 opcode) {
	return (opcode & 0x01u) != 0u;
}

inline bool gxGpuCommandSemiTransparencyEnabled(u32 opcode) {
	return (opcode & 0x02u) != 0u;
}

inline bool gxGpuCommandTextureEnabled(u32 opcode) {
	return (opcode & 0x04u) != 0u;
}

inline bool gxGpuCommandQuadPolygon(u32 opcode) {
	return (opcode & 0x08u) != 0u;
}

inline bool gxGpuCommandGouraud(u32 opcode) {
	return (opcode & 0x10u) != 0u;
}

inline u32 gxGpuCommandRectangleWidth(u32 opcode, u32 sizeWord) {
	switch (opcode & 0x18u) {
		case 0x08u:
			return 1u;
		case 0x10u:
			return 8u;
		case 0x18u:
			return 16u;
		default:
			return sizeWord & 0x3ffu;
	}
}

inline u32 gxGpuCommandRectangleHeight(u32 opcode, u32 sizeWord) {
	switch (opcode & 0x18u) {
		case 0x08u:
			return 1u;
		case 0x10u:
			return 8u;
		case 0x18u:
			return 16u;
		default:
			return (sizeWord >> 16u) & 0x1ffu;
	}
}

inline u32 gxGpuFillX(u32 xyWord) {
	return xyWord & 0x3f0u;
}

inline u32 gxGpuFillWidth(u32 sizeWord) {
	return ((sizeWord & 0x3ffu) + 0x0fu) & ~0x0fu;
}

inline u32 gxGpuFillHeight(u32 sizeWord) {
	return (sizeWord >> 16u) & 0x1ffu;
}

inline u32 gxGpuVramWrappedWidth(u32 x, u32 width) {
	const u32 edgeWidth = GX_GPU_VRAM_X_ADDRESS_PERIOD - x;
	return width <= edgeWidth ? width : edgeWidth;
}

inline u32 gxGpuVramWrappedHeight(u32 y, u32 height, u32 vramYAddressExtensionWord, u32 textureRowMask) {
	const u32 yAddressMask = gxGpuVramYAddressMask(vramYAddressExtensionWord) & textureRowMask;
	const u32 logicalY = y & yAddressMask;
	const u32 edgeHeight = yAddressMask + 1u - logicalY;
	return height <= edgeHeight ? height : edgeHeight;
}

inline bool gxGpuVramLogicalAreaOverlapsBounds(
	u32 x,
	u32 y,
	u32 width,
	u32 height,
	i32 left,
	i32 top,
	i32 right,
	i32 bottom,
	u32 vramYAddressExtensionWord,
	u32 textureRowMask) {
	if (right <= left || bottom <= top) return false;
	const u32 yAddressMask = gxGpuVramYAddressMask(vramYAddressExtensionWord) & textureRowMask;
	u32 boundsY = static_cast<u32>(top) & yAddressMask;
	u32 remainingBoundsHeight = static_cast<u32>(bottom - top);
	while (remainingBoundsHeight != 0u) {
		const u32 boundsRunHeight = gxGpuVramWrappedHeight(boundsY, remainingBoundsHeight, vramYAddressExtensionWord, textureRowMask);
		u32 rowY = y & yAddressMask;
		u32 remainingHeight = height;
		while (remainingHeight != 0u) {
			const u32 runHeight = gxGpuVramWrappedHeight(rowY, remainingHeight, vramYAddressExtensionWord, textureRowMask);
			u32 columnX = x & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u);
			u32 remainingWidth = width;
			while (remainingWidth != 0u) {
				const u32 runWidth = gxGpuVramWrappedWidth(columnX, remainingWidth);
				if (static_cast<i32>(columnX) < right && left < static_cast<i32>(columnX + runWidth) && rowY < boundsY + boundsRunHeight && boundsY < rowY + runHeight) return true;
				columnX = (columnX + runWidth) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u);
				remainingWidth -= runWidth;
			}
			rowY = (rowY + runHeight) & yAddressMask;
			remainingHeight -= runHeight;
		}
		boundsY = (boundsY + boundsRunHeight) & yAddressMask;
		remainingBoundsHeight -= boundsRunHeight;
	}
	return false;
}

inline bool gxGpuVramCopyNeedsChunking(
	u32 sourceX,
	u32 sourceY,
	u32 targetX,
	u32 targetY,
	u32 width,
	u32 height,
	u32 vramYAddressExtensionWord,
	u32 textureRowMask
) {
	constexpr u32 xAddressMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u;
	const u32 yAddressMask = gxGpuVramYAddressMask(vramYAddressExtensionWord) & textureRowMask;
	const u32 physicalSourceX = sourceX & xAddressMask;
	const u32 physicalTargetX = targetX & xAddressMask;
	const u32 physicalSourceY = sourceY & yAddressMask;
	const u32 physicalTargetY = targetY & yAddressMask;
	const u32 sourceToTargetX = (physicalTargetX - physicalSourceX) & xAddressMask;
	const u32 targetToSourceX = (physicalSourceX - physicalTargetX) & xAddressMask;
	const u32 sourceToTargetY = (physicalTargetY - physicalSourceY) & yAddressMask;
	const u32 targetToSourceY = (physicalSourceY - physicalTargetY) & yAddressMask;
	return physicalSourceY != physicalTargetY
		&& (sourceToTargetX < width || targetToSourceX < width)
		&& (sourceToTargetY < height || targetToSourceY < height);
}

inline u32 gxGpuVramCopyChunkHeight(
	u32 sourceY,
	u32 targetY,
	u32 height,
	u32 vramYAddressExtensionWord,
	u32 textureRowMask
) {
	const u32 yAddressMask = gxGpuVramYAddressMask(vramYAddressExtensionWord) & textureRowMask;
	const u32 physicalSourceY = sourceY & yAddressMask;
	const u32 physicalTargetY = targetY & yAddressMask;
	const u32 forwardRowDistance = (physicalTargetY - physicalSourceY) & yAddressMask;
	const u32 backwardRowDistance = (physicalSourceY - physicalTargetY) & yAddressMask;
	const u32 rowDistance = forwardRowDistance < backwardRowDistance
		? forwardRowDistance
		: backwardRowDistance;
	return rowDistance < height ? rowDistance : height;
}

inline u32 gxGpuTransferX(u32 xyWord) {
	return xyWord & 0x3ffu;
}

inline u32 gxGpuTransferY(u32 xyWord, u32 vramYAddressExtensionWord) {
	return gxGpuVramYAddress(xyWord >> 16u, vramYAddressExtensionWord);
}

inline u32 gxGpuTransferPixelWord(u32 payloadWord, u32 pixelIndex) {
	return (pixelIndex & 1u) == 0u ? payloadWord & 0xffffu : payloadWord >> 16u;
}

inline u32 gxGpuTransferPayloadPixelCount(u32 commandWordCount) {
	return (commandWordCount - 3u) << 1u;
}

inline u32 gxGpuTransferEmittedPixelCount(u32 width, u32 height, u32 commandWordCount) {
	const u32 areaPixels = width * height;
	const u32 payloadPixels = gxGpuTransferPayloadPixelCount(commandWordCount);
	return payloadPixels < areaPixels ? payloadPixels : areaPixels;
}

inline u32 gxGpuTextureU(u32 textureWord) {
	return textureWord & 0xffu;
}

inline u32 gxGpuTextureV(u32 textureWord) {
	return (textureWord >> 8u) & 0xffu;
}

inline u32 gxGpuTextureClutBaseX(u32 textureWord) {
	return (gxGpuTextureAttribute(textureWord) & 0x3fu) << 4u;
}

inline u32 gxGpuTextureClutBaseY(u32 textureWord, u32 vramYAddressExtensionWord) {
	return gxGpuVramYAddress(gxGpuTextureAttribute(textureWord) >> 6u, vramYAddressExtensionWord);
}

inline bool gxGpuDrawModeDitherEnabled(u32 drawModeWord) {
	return (drawModeWord & GX_GPU_DRAW_MODE_DITHER_ENABLED) != 0u;
}

// Where a pixel reads the dither matrix in a phase: at column x + shift and row
// y + (shift >> 2), both modulo 4. Over eight phases a pixel gets each of the
// eight offsets once. The largest step of the matrix alternates every phase,
// the next every two, the smallest every four.
inline u32 gxGpuDitherShift(u32 phase) {
	return ((phase ^ (phase >> 1u)) & 1u) | ((phase >> 1u) & 2u) | ((phase << 1u) & 4u);
}

inline bool gxGpuDrawModeTextureRectangleXFlip(u32 drawModeWord) {
	return (drawModeWord & GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_X_FLIP) != 0u;
}

inline bool gxGpuDrawModeTextureRectangleYFlip(u32 drawModeWord) {
	return (drawModeWord & GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_Y_FLIP) != 0u;
}

inline void gxGpuRectangleUvPlane(u32* out, i32 x, i32 y, u32 u, u32 v, u32 drawModeWord) {
	// Rectangles have unit texel steps. Do not manufacture unsigned triangle
	// vertices for their exclusive edges: a flipped edge may be negative.
	const i32 stepX = gxGpuDrawModeTextureRectangleXFlip(drawModeWord)
		? -GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE : GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE;
	const i32 stepY = gxGpuDrawModeTextureRectangleYFlip(drawModeWord)
		? -GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE : GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE;
	out[0] = static_cast<u32>(u * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE
		+ (GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE >> 1) - static_cast<i64>(x) * stepX) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
	out[1] = static_cast<u32>(v * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE
		+ (GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE >> 1) - static_cast<i64>(y) * stepY) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
	out[2] = static_cast<u32>(stepX) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
	out[3] = 0u;
	out[4] = 0u;
	out[5] = static_cast<u32>(stepY) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
}

inline bool gxGpuSegmentExceedsPrimitiveSize(i32 x0, i32 y0, i32 x1, i32 y1) {
	const i32 left = x0 < x1 ? x0 : x1;
	const i32 right = x0 > x1 ? x0 : x1;
	const i32 top = y0 < y1 ? y0 : y1;
	const i32 bottom = y0 > y1 ? y0 : y1;
	return right - left + 1 > GX_GPU_MAX_PRIMITIVE_WIDTH || bottom - top + 1 > GX_GPU_MAX_PRIMITIVE_HEIGHT;
}

inline bool gxGpuTriangleExceedsPrimitiveSize(i32 x0, i32 y0, i32 x1, i32 y1, i32 x2, i32 y2) {
	const i32 min12x = x1 < x2 ? x1 : x2;
	const i32 max12x = x1 > x2 ? x1 : x2;
	const i32 min12y = y1 < y2 ? y1 : y2;
	const i32 max12y = y1 > y2 ? y1 : y2;
	const i32 left = x0 < min12x ? x0 : min12x;
	const i32 right = x0 > max12x ? x0 : max12x;
	const i32 top = y0 < min12y ? y0 : min12y;
	const i32 bottom = y0 > max12y ? y0 : max12y;
	return right - left + 1 > GX_GPU_MAX_PRIMITIVE_WIDTH || bottom - top + 1 > GX_GPU_MAX_PRIMITIVE_HEIGHT;
}

inline i64 gxGpuTriangleEdgeCoverageMinimum(i64 stepX, i64 stepY) {
	return stepX > 0 || (stepX == 0 && stepY > 0) ? 0 : 1;
}

inline bool gxGpuDitheredPolygon(u32 drawModeWord, u32 opcode) {
	return gxGpuDrawModeDitherEnabled(drawModeWord)
		&& (gxGpuCommandTextureEnabled(opcode)
			? !gxGpuCommandRawTextureEnabled(opcode)
			: gxGpuCommandGouraud(opcode));
}

constexpr u32 GX_GPU_DITHER_NONE = 8u;

// A command's dither as the one value a batch and a shader carry: its matrix
// shift, or GX_GPU_DITHER_NONE.
inline u32 gxGpuCommandDither(const GxGpuCommandStorage& commandBuffer, size_t commandIndex) {
	const u32 drawModeWord = commandBuffer.commandDrawModeWord[commandIndex];
	switch (commandBuffer.commandKind[commandIndex]) {
		case GX_GPU_COMMAND_DRAW_POLYGON:
			if (!gxGpuDitheredPolygon(drawModeWord, commandBuffer.commandOpcode[commandIndex])) return GX_GPU_DITHER_NONE;
			break;
		case GX_GPU_COMMAND_DRAW_LINE:
		case GX_GPU_COMMAND_DRAW_POLYLINE:
			if (!gxGpuDrawModeDitherEnabled(drawModeWord)) return GX_GPU_DITHER_NONE;
			break;
		default:
			return GX_GPU_DITHER_NONE;
	}
	return gxGpuDitherShift(commandBuffer.commandDitherPhase[commandIndex]);
}

inline u32 gxGpuDrawModeTexturePageBaseX(u32 drawModeWord) {
	return (drawModeWord & 0x0fu) << 6u;
}

inline u32 gxGpuDrawModeTexturePageBaseY(u32 drawModeWord, u32 vramYAddressExtensionWord) {
	return gxGpuVramYAddress((((drawModeWord >> 4u) & 0x01u) << 8u) | (((drawModeWord >> 11u) & 0x01u) << 9u), vramYAddressExtensionWord);
}

inline u32 gxGpuDrawModeTextureMode(u32 drawModeWord) {
	return (drawModeWord >> 7u) & 0x03u;
}

inline u32 gxGpuDrawModeTransparencyMode(u32 drawModeWord) {
	return (drawModeWord >> 5u) & 0x03u;
}

inline u32 gxGpuTexturedBatchDrawModeWord(u32 drawModeWord, bool blendEnabled) {
	constexpr u32 textureModeMask = 0x03u << 7u;
	constexpr u32 transparencyModeMask = 0x03u << 5u;
	return drawModeWord & (textureModeMask | (blendEnabled ? transparencyModeMask : 0u));
}

inline u32 gxGpuTextureWindowAndX(u32 textureWindowWord) {
	return (~((textureWindowWord & 0x1fu) << 3u)) & 0xffu;
}

inline u32 gxGpuTextureWindowAndY(u32 textureWindowWord) {
	return (~(((textureWindowWord >> 5u) & 0x1fu) << 3u)) & 0xffu;
}

inline u32 gxGpuTextureWindowOrX(u32 textureWindowWord) {
	return (((textureWindowWord >> 10u) & 0x1fu) & (textureWindowWord & 0x1fu)) << 3u;
}

inline u32 gxGpuTextureWindowOrY(u32 textureWindowWord) {
	return (((textureWindowWord >> 15u) & 0x1fu) & ((textureWindowWord >> 5u) & 0x1fu)) << 3u;
}

inline bool gxGpuMaskBitSetWhileDrawing(u32 maskBitModeWord) {
	return (maskBitModeWord & 0x01u) != 0u;
}

inline bool gxGpuMaskBitCheckBeforeDraw(u32 maskBitModeWord) {
	return (maskBitModeWord & 0x02u) != 0u;
}

inline u32 gxGpuDrawingAreaX(u32 word) {
	return word & 0x3ffu;
}

inline u32 gxGpuDrawingAreaY(u32 word) {
	return (word >> 10u) & 0x3ffu;
}

} // namespace bmsx
