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
constexpr i32 GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE = 1 << GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
constexpr u32 GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK = 0xfffffu;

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

inline i32 gxGpuTriangleRasterShift(i32 coord0, i32 coord1, i32 coord2) {
	const i32 minimum = coord0 < coord1 ? (coord0 < coord2 ? coord0 : coord2) : (coord1 < coord2 ? coord1 : coord2);
	return minimum < -(GX_GPU_VERTEX_COORD_PERIOD >> 1) ? GX_GPU_VERTEX_COORD_PERIOD : 0;
}

inline void gxGpuTriangleAttributePlane(
	u32* out,
	size_t outOffset,
	size_t componentCount,
	i32 determinant,
	i32 x0,
	i32 y0,
	i32 x1,
	i32 y1,
	i32 x2,
	i32 y2) {
	const i32 anchor = x1 <= x0 ? (x2 <= x1 ? 2 : 1) : (x2 < x0 ? 2 : 0);
	const u32 anchorX = static_cast<u32>(anchor == 0 ? x0 : (anchor == 1 ? x1 : x2));
	const u32 anchorY = static_cast<u32>(anchor == 0 ? y0 : (anchor == 1 ? y1 : y2));
	const i32 dx01 = x1 - x0, dx12 = x2 - x1;
	const i32 dy01 = y1 - y0, dy12 = y2 - y1;
	// DuckStation's ATTRIB_STEP: even 2 * 255 * 1023 * 4096 fits signed
	// 32 bits for every admitted primitive. Divide before masking to Q12.
	for (size_t component = 0; component < componentCount; component += 1u) {
		const i32 value0 = static_cast<i32>(out[outOffset + component]);
		const i32 value1 = static_cast<i32>(out[outOffset + componentCount + component]);
		const i32 value2 = static_cast<i32>(out[outOffset + componentCount * 2u + component]);
		const i32 d01 = value1 - value0, d12 = value2 - value1;
		const i32 stepXScaled = (d01 * dy12 - d12 * dy01) * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE;
		const i32 stepYScaled = (dx01 * d12 - dx12 * d01) * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE;
		const u32 stepXRaw = static_cast<u32>(stepXScaled / determinant) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
		const u32 stepYRaw = static_cast<u32>(stepYScaled / determinant) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
		// The origin is a 20-bit sum; the raw steps need no sign extension.
		const i32 anchorValue = anchor == 0 ? value0 : (anchor == 1 ? value1 : value2);
		const u32 center = anchorValue * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE + (GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE >> 1u);
		out[outOffset + component] = (center - anchorX * stepXRaw - anchorY * stepYRaw) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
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

inline u32 gxGpuTransferX(u32 xyWord) {
	return xyWord & 0x3ffu;
}

inline u32 gxGpuTransferY(u32 xyWord, u32 vramYAddressExtensionWord) {
	return gxGpuVramYAddress(xyWord >> 16u, vramYAddressExtensionWord);
}

// Rows advance top to bottom. Within a row the next latch sees all earlier writes.
// For a short right shift only latch boundaries expose feedback. For a longer
// shift every overwritten source belongs to an earlier latch, so one whole
// source-to-target distance can be read at a time.
inline u32 gxGpuVramCopyRunWidth(u32 width, u32 distanceX, bool sameRow) {
	return sameRow && distanceX != 0u ? std::min(width, std::max(distanceX, GX_GPU_VRAM_COPY_LATCH_WIDTH)) : width;
}

inline bool gxGpuMaskBitCheckBeforeDraw(u32 maskBitModeWord) {
	return (maskBitModeWord & 0x02u) != 0u;
}

// A latch without destination protection has a deterministic source.
// For a short shift D, the first D words of each piece point back into
// the previous piece. Each hop advances by (128-D) within a piece until
// the original word, or the first piece, is reached. Emit the whole run
// with that same displacement. Long shifts repeat the first D words.
template <typename Visit>
inline void visitGxGpuVramCopyStrips(u32 width, u32 feedbackX, Visit visit) {
	constexpr u32 latch = GX_GPU_VRAM_COPY_LATCH_WIDTH;
	if (!feedbackX) {
		visit(0u, 0u, width);
		return;
	}
	for (u32 offset = 0u; offset < width;) {
		u32 source, columns;
		if (feedbackX >= latch) {
			source = offset % feedbackX;
			columns = std::min(width - offset, feedbackX - source);
		} else {
			const u32 remaining = latch - offset % latch;
			const u32 stride = latch - feedbackX;
			const u32 hops = std::min(offset / latch, (remaining - 1u) / stride);
			source = offset - hops * feedbackX;
			columns = std::min(width - offset, remaining - hops * stride);
		}
		visit(offset, source, columns);
		offset += columns;
	}
}

template <typename SelectTarget, typename CopyArea>
inline void submitGxGpuVramCopy(const GxGpuCommandStorage& commandBuffer, size_t commandIndex,
	u32 textureRowMask, SelectTarget selectTarget, CopyArea copyArea) {
	const u32 wordStart = commandBuffer.commandWordStart[commandIndex];
	const u32 sourceWord = commandBuffer.words[wordStart + 1u];
	const u32 targetWord = commandBuffer.words[wordStart + 2u];
	const u32 sizeWord = commandBuffer.words[wordStart + 3u];
	const u32 ext = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const u32 mask = commandBuffer.commandMaskBitModeWord[commandIndex];
	const u32 sourceX = gxGpuTransferX(sourceWord);
	const u32 sourceY = gxGpuTransferY(sourceWord, ext);
	const u32 targetX = gxGpuTransferX(targetWord);
	const u32 targetY = gxGpuTransferY(targetWord, ext);
	const u32 width = gxGpuTransferWidth(sizeWord);
	const u32 height = gxGpuTransferHeight(sizeWord);

	selectTarget(targetX, targetY, width, height, ext);

	// A GPU dispatch samples one frozen image. Split it only where a later
	// source depends on an earlier destination, including across X/Y wrap.
	constexpr u32 xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u;
	const u32 distanceX = (targetX - sourceX) & xMask;
	const u32 distanceY = (targetY - sourceY) & gxGpuVramYAddressMask(ext) & textureRowMask;
	const u32 orderedWidth = gxGpuVramCopyRunWidth(width, distanceX, distanceY == 0u);
	// A protected word can keep its previous contents. Only these copies
	// need the GPU to publish the result between horizontal latches.
	const u32 feedbackX = orderedWidth != width && !gxGpuMaskBitCheckBeforeDraw(mask) ? distanceX : 0u;
	const u32 runWidth = feedbackX ? width : orderedWidth;
	const bool overlapX = distanceX < width || GX_GPU_VRAM_X_ADDRESS_PERIOD - distanceX < width;
	const u32 runHeight = distanceY != 0u && overlapX ? distanceY : height;
	for (u32 y = 0u; y < height; y += runHeight) {
		for (u32 x = 0u; x < width; x += runWidth) {
			copyArea((sourceX + x) & xMask, sourceY + y, (targetX + x) & xMask, targetY + y,
				std::min(runWidth, width - x), std::min(runHeight, height - y), mask, ext, feedbackX);
		}
	}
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

inline bool gxGpuDrawModeTextureRectangleXFlip(u32 drawModeWord) {
	return (drawModeWord & GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_X_FLIP) != 0u;
}

inline bool gxGpuDrawModeTextureRectangleYFlip(u32 drawModeWord) {
	return (drawModeWord & GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_Y_FLIP) != 0u;
}

// A GX line advances RGB once per major-axis pixel. The signed Q12
// quotient truncates toward zero, even when the last sample is clipped.
inline i32 gxGpuLineColorStep(i32 first, i32 last, i32 steps) {
	return ((last - first) << GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS) / steps;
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

inline bool gxGpuDitheredPolygon(u32 drawModeWord, u32 opcode) {
	return gxGpuDrawModeDitherEnabled(drawModeWord)
		&& (gxGpuCommandTextureEnabled(opcode)
			? !gxGpuCommandRawTextureEnabled(opcode)
			: gxGpuCommandGouraud(opcode));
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

constexpr u32 gxGpuTextureWordShift(u32 textureMode) {
	return textureMode == GX_GPU_TEXTURE_MODE_PALETTE4 ? 2u : textureMode == GX_GPU_TEXTURE_MODE_PALETTE8 ? 1u : 0u;
}

inline u32 gxGpuDrawModeTransparencyMode(u32 drawModeWord) {
	return (drawModeWord >> 5u) & 0x03u;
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

inline u32 gxGpuDrawingAreaX(u32 word) {
	return word & 0x3ffu;
}

inline u32 gxGpuDrawingAreaY(u32 word) {
	return (word >> 10u) & 0x3ffu;
}

} // namespace bmsx
