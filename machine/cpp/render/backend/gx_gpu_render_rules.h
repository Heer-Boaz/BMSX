#pragma once

#include "machine/devices/gx/gpu_command_buffer.h"
#include "spec/gx/vram.h"
#include "machine/devices/gx/gpu_display.h"

#include <algorithm>
#include <array>
#include <bit>

namespace bmsx {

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

// Project an inclusive UV interval onto cells. Wrap at 256, then fold
// the two halves for each replaced E2 bit, including holes. At the smallest
// window granularity (8 texels) all 32 bits of the mask can be set.
inline u32 gxGpuTextureAxisCells(i32 low, i32 high, u32 shift, u32 andBits, u32 orBits) {
	const u32 period = 256u >> shift;
	const u32 first = (static_cast<u32>(low) & 255u) >> shift;
	const u32 n = std::min(period, static_cast<u32>((high >> shift) - (low >> shift) + 1));
	const u32 span = ~0u >> (32u - n);
	u32 cells = ((span << first) | (span >> ((period - first) & 31u))) & (~0u >> (32u - period));
	static constexpr u32 halves[] = {0x55555555u, 0x33333333u, 0x0f0f0f0fu, 0x00ff00ffu, 0x0000ffffu};
	for (u32 mask = (~andBits & 255u) >> shift; mask; mask &= mask - 1u) {
		const u32 bit = std::countr_zero(mask);
		cells = (cells | (cells >> (1u << bit))) & halves[bit];
	}
	return cells << (orBits >> shift);
}

inline i32 gxGpuTriangleRasterShift(i32 coord0, i32 coord1, i32 coord2) {
	const i32 minimum = coord0 < coord1 ? (coord0 < coord2 ? coord0 : coord2) : (coord1 < coord2 ? coord1 : coord2);
	return minimum < -(GX_GPU_VERTEX_COORD_PERIOD >> 1) ? GX_GPU_VERTEX_COORD_PERIOD : 0;
}

inline i32 gxGpuTrianglePlaneAnchor(i32 x0, i32 x1, i32 x2) {
	return x1 <= x0 ? (x2 <= x1 ? 2 : 1) : (x2 < x0 ? 2 : 0);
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
	const i32 anchor = gxGpuTrianglePlaneAnchor(x0, x1, x2);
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

// Two nonempty runs on a wrapping axis intersect iff either contains
// the other's first word. Distances fold both logical and physical aliases.
inline bool gxGpuVramRunsOverlap(u32 a, u32 sizeA, u32 b, u32 sizeB, u32 mask) {
	return ((a - b) & mask) < sizeB || ((b - a) & mask) < sizeA;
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
