#include "machine/devices/gx/gpu_command_timing.h"

#include "spec/gx/gp0.h"

namespace bmsx {
namespace {

// The tick formulas are DuckStation's costs measured on the v2 GPU, with
// textures assumed cached.
i64 lineTicks(i32 x0, i32 y0, i32 x1, i32 y1, bool shaded, bool semiTransparent, u32 drawingAreaTopLeftWord, u32 drawingAreaBottomRightWord, u32 vramYAddressExtensionWord, u8 skippedLineParity) {
	const i32 sourceLeft = x0 < x1 ? x0 : x1;
	const i32 sourceRight = x0 > x1 ? x0 : x1;
	const i32 sourceTop = y0 < y1 ? y0 : y1;
	const i32 sourceBottom = y0 > y1 ? y0 : y1;
	if (sourceRight - sourceLeft + 1 > 1024 || sourceBottom - sourceTop + 1 > 512) return 0;
	const i32 areaLeft = static_cast<i32>(gxGpuDrawingAreaLeft(drawingAreaTopLeftWord, drawingAreaBottomRightWord));
	const i32 areaTop = static_cast<i32>(gxGpuDrawingAreaTop(drawingAreaTopLeftWord, drawingAreaBottomRightWord, vramYAddressExtensionWord));
	const i32 areaRight = static_cast<i32>(gxGpuDrawingAreaRightExclusive(drawingAreaTopLeftWord, drawingAreaBottomRightWord));
	const i32 areaBottom = static_cast<i32>(gxGpuDrawingAreaBottomExclusive(drawingAreaTopLeftWord, drawingAreaBottomRightWord, vramYAddressExtensionWord));
	const i32 left = sourceLeft > areaLeft ? sourceLeft : areaLeft;
	const i32 top = sourceTop > areaTop ? sourceTop : areaTop;
	const i32 right = sourceRight + 1 < areaRight ? sourceRight + 1 : areaRight;
	const i32 bottom = sourceBottom + 1 < areaBottom ? sourceBottom + 1 : areaBottom;
	const i64 setupTicks = shaded ? 124 : 60;
	if (left >= right || top >= bottom) return setupTicks;
	const i32 width = right - left;
	i32 height = bottom - top;
	i32 major = width > height ? width : height;
	if (skippedLineParity != GX_GPU_SKIPPED_LINE_NONE) {
		const i32 fieldHeight = height >> 1 == 0 ? 1 : height >> 1;
		major = major * fieldHeight / height;
		height = fieldHeight;
	}
	// One tick per pixel of the major axis, and 4 (6.5 semi-transparent) per row crossed.
	return setupTicks + ((major * 4 + height * (semiTransparent ? 26 : 16) + 3) >> 2);
}

i64 triangleTicks(
	i32 x0,
	i32 y0,
	i32 x1,
	i32 y1,
	i32 x2,
	i32 y2,
	bool flat,
	bool semiTransparent,
	u32 drawingAreaTopLeftWord,
	u32 drawingAreaBottomRightWord,
	u32 vramYAddressExtensionWord,
	u32 maskBitModeWord,
	u8 skippedLineParity) {
	const i32 min12X = x1 < x2 ? x1 : x2;
	const i32 max12X = x1 > x2 ? x1 : x2;
	const i32 min12Y = y1 < y2 ? y1 : y2;
	const i32 max12Y = y1 > y2 ? y1 : y2;
	const i32 sourceLeft = x0 < min12X ? x0 : min12X;
	const i32 sourceRight = x0 > max12X ? x0 : max12X;
	const i32 sourceTop = y0 < min12Y ? y0 : min12Y;
	const i32 sourceBottom = y0 > max12Y ? y0 : max12Y;
	if (sourceRight - sourceLeft + 1 > 1024 || sourceBottom - sourceTop + 1 > 512) return 0;
	const i32 left = static_cast<i32>(gxGpuDrawingAreaLeft(drawingAreaTopLeftWord, drawingAreaBottomRightWord));
	const i32 top = static_cast<i32>(gxGpuDrawingAreaTop(drawingAreaTopLeftWord, drawingAreaBottomRightWord, vramYAddressExtensionWord));
	const i32 right = static_cast<i32>(gxGpuDrawingAreaRightExclusive(drawingAreaTopLeftWord, drawingAreaBottomRightWord));
	const i32 bottom = static_cast<i32>(gxGpuDrawingAreaBottomExclusive(drawingAreaTopLeftWord, drawingAreaBottomRightWord, vramYAddressExtensionWord));
	if (left >= right || top >= bottom) return 0;
	const i32 rightEdge = right - 1;
	const i32 bottomEdge = bottom - 1;
	x0 = x0 < left ? left : (x0 > rightEdge ? rightEdge : x0);
	y0 = y0 < top ? top : (y0 > bottomEdge ? bottomEdge : y0);
	x1 = x1 < left ? left : (x1 > rightEdge ? rightEdge : x1);
	y1 = y1 < top ? top : (y1 > bottomEdge ? bottomEdge : y1);
	x2 = x2 < left ? left : (x2 > rightEdge ? rightEdge : x2);
	y2 = y2 < top ? top : (y2 > bottomEdge ? bottomEdge : y2);
	i64 doubleArea = static_cast<i64>(x0) * y1 + static_cast<i64>(x1) * y2 + static_cast<i64>(x2) * y0
		- static_cast<i64>(x0) * y2 - static_cast<i64>(x1) * y0 - static_cast<i64>(x2) * y1;
	if (doubleArea < 0) doubleArea = -doubleArea;
	i64 pixels = doubleArea >> 1u;
	const i32 min12 = y1 < y2 ? y1 : y2;
	const i32 max12 = y1 > y2 ? y1 : y2;
	i64 rows = (y0 > max12 ? y0 : max12) - (y0 < min12 ? y0 : min12);
	if (skippedLineParity != GX_GPU_SKIPPED_LINE_NONE) {
		pixels >>= 1u;
		rows >>= 1u;
	}
	// Flat pixels are drawn two per tick, or in 0.75 ticks when semi-transparent;
	// shaded and textured pixels take one tick. Every row adds its own cost.
	const bool semi = semiTransparent || (maskBitModeWord & 0x02u) != 0u;
	const i64 pixelQuarters = flat ? (semi ? 3 : 2) : 4;
	const i64 rowTicks = 2 + (semi ? (flat ? 3 : 1) : 0);
	return ((pixels * pixelQuarters + 3) >> 2u) + rows * rowTicks;
}

i64 polygonTicks(
	u8 opcode,
	const u32* words,
	size_t wordStart,
	u8 stride,
	u32 vramYAddressExtensionWord,
	u32 drawingAreaTopLeftWord,
	u32 drawingAreaBottomRightWord,
	u32 drawingOffsetWord,
	u32 maskBitModeWord,
	u8 skippedLineParity) {
	const bool packetTextured = (opcode & 0x04u) != 0u;
	const bool textured = packetTextured;
	const bool quad = (opcode & 0x08u) != 0u;
	const bool gouraud = (opcode & 0x10u) != 0u;
	static constexpr u16 kSetupTicks[2][2][2] = {{{50, 130}, {200, 295}}, {{50, 215}, {335, 495}}};
	i64 ticks = kSetupTicks[quad ? 1 : 0][gouraud ? 1 : 0][textured ? 1 : 0];
	const bool flat = !gouraud && !textured;
	const i32 offsetX = gxGpuSigned11(drawingOffsetWord);
	const i32 offsetY = gxGpuSigned11(drawingOffsetWord >> 11u);
	const u32 vertex0 = words[wordStart + 1u];
	const u32 vertex1 = words[wordStart + 1u + stride];
	const u32 vertex2 = words[wordStart + 1u + stride * 2u];
	const i32 x0 = gxGpuSigned11(vertex0) + offsetX;
	const i32 y0 = gxGpuSigned11(vertex0 >> 16u) + offsetY;
	const i32 x1 = gxGpuSigned11(vertex1) + offsetX;
	const i32 y1 = gxGpuSigned11(vertex1 >> 16u) + offsetY;
	const i32 x2 = gxGpuSigned11(vertex2) + offsetX;
	const i32 y2 = gxGpuSigned11(vertex2 >> 16u) + offsetY;
	const bool semiTransparent = (opcode & 0x02u) != 0u;
	ticks += triangleTicks(x0, y0, x1, y1, x2, y2, flat, semiTransparent, drawingAreaTopLeftWord, drawingAreaBottomRightWord, vramYAddressExtensionWord, maskBitModeWord, skippedLineParity);
	if (quad) {
		const u32 vertex3 = words[wordStart + 1u + stride * 3u];
		const i32 x3 = gxGpuSigned11(vertex3) + offsetX;
		const i32 y3 = gxGpuSigned11(vertex3 >> 16u) + offsetY;
		ticks += triangleTicks(x2, y2, x1, y1, x3, y3, flat, semiTransparent, drawingAreaTopLeftWord, drawingAreaBottomRightWord, vramYAddressExtensionWord, maskBitModeWord, skippedLineParity);
	}
	return ticks;
}

i64 rectangleTicks(
	u8 opcode,
	const u32* words,
	size_t wordStart,
	u32 sizeOffset,
	u32 drawModeWord,
	u32 vramYAddressExtensionWord,
	u32 drawingAreaTopLeftWord,
	u32 drawingAreaBottomRightWord,
	u32 drawingOffsetWord,
	u32 maskBitModeWord,
	u8 skippedLineParity) {
	u32 width;
	u32 height;
	switch (opcode & 0x18u) {
		case 0x08u: width = 1u; height = 1u; break;
		case 0x10u: width = 8u; height = 8u; break;
		case 0x18u: width = 16u; height = 16u; break;
		default: {
			const u32 sizeWord = words[wordStart + sizeOffset];
			width = sizeWord & 0x3ffu;
			height = (sizeWord >> 16u) & 0x1ffu;
			break;
		}
	}
	const u32 positionWord = words[wordStart + 1u];
	const i32 x = gxGpuSigned11(positionWord) + gxGpuSigned11(drawingOffsetWord);
	const i32 y = gxGpuSigned11(positionWord >> 16u) + gxGpuSigned11(drawingOffsetWord >> 11u);
	const i32 areaLeft = static_cast<i32>(gxGpuDrawingAreaLeft(drawingAreaTopLeftWord, drawingAreaBottomRightWord));
	const i32 areaTop = static_cast<i32>(gxGpuDrawingAreaTop(drawingAreaTopLeftWord, drawingAreaBottomRightWord, vramYAddressExtensionWord));
	const i32 areaRight = static_cast<i32>(gxGpuDrawingAreaRightExclusive(drawingAreaTopLeftWord, drawingAreaBottomRightWord));
	const i32 areaBottom = static_cast<i32>(gxGpuDrawingAreaBottomExclusive(drawingAreaTopLeftWord, drawingAreaBottomRightWord, vramYAddressExtensionWord));
	const i32 left = x > areaLeft ? x : areaLeft;
	const i32 top = y > areaTop ? y : areaTop;
	const i32 right = x + static_cast<i32>(width) < areaRight ? x + static_cast<i32>(width) : areaRight;
	const i32 bottom = y + static_cast<i32>(height) < areaBottom ? y + static_cast<i32>(height) : areaBottom;
	const i64 setupTicks = 50;
	if (left >= right || top >= bottom) return setupTicks;
	const u32 drawnWidth = static_cast<u32>(right - left);
	u32 drawnHeight = static_cast<u32>(bottom - top);
	// Costs per row in eighths of a tick. Opaque rectangles are drawn in pixel
	// pairs at two pixels per tick; semi-transparency adds a quarter tick per pixel.
	const bool semi = (opcode & 0x02u) != 0u || (maskBitModeWord & 0x02u) != 0u;
	const u32 pixelsPerRow = semi ? drawnWidth : drawnWidth & ~1u;
	u32 eighthsPerRow = (semi ? 64u : 16u) + pixelsPerRow * (semi ? 6u : 4u);
	if ((opcode & 0x04u) != 0u) {
		// Texels that miss the texture cache; rows narrower than 128 pixels hit it between rows.
		switch ((drawModeWord >> 7u) & 0x3u) {
			case GX_GPU_TEXTURE_MODE_PALETTE4:
				eighthsPerRow += drawnWidth * 6u;
				break;
			case GX_GPU_TEXTURE_MODE_PALETTE8:
				if (drawnWidth > 128u) {
					eighthsPerRow += drawnWidth * 11u;
				} else if (drawnWidth * drawnHeight > 2048u) {
					eighthsPerRow += ((drawnWidth >> 2u) * (4u * (128u / drawnWidth))) * 11u / 2u;
				} else {
					eighthsPerRow += drawnWidth * 11u / 2u;
				}
				break;
			case GX_GPU_TEXTURE_MODE_DIRECT16:
			default:
				if (drawnWidth > 128u) {
					eighthsPerRow += drawnWidth * 20u;
				} else if (drawnWidth * drawnHeight > 1024u) {
					eighthsPerRow += ((drawnWidth >> 2u) * (8u * (128u / drawnWidth))) * 5u;
				} else {
					eighthsPerRow += drawnWidth * 5u;
				}
				break;
		}
	}
	// A rectangle narrower than 8 pixels costs at least 4.5 ticks per row.
	if (drawnWidth < 8u && eighthsPerRow < 36u) eighthsPerRow = 36u;
	if (skippedLineParity != GX_GPU_SKIPPED_LINE_NONE) {
		drawnHeight >>= 1u;
		if (drawnHeight == 0u) drawnHeight = 1u;
	}
	return setupTicks + ((static_cast<i64>(eighthsPerRow) * drawnHeight + 7) >> 3u);
}

i64 polylineTicks(
	const u32* words,
	size_t wordStart,
	u32 vertexCount,
	u8 stride,
	i64 setupTicks,
	bool shaded,
	bool semiTransparent,
	u32 drawingAreaTopLeftWord,
	u32 drawingAreaBottomRightWord,
	u32 vramYAddressExtensionWord,
	u32 drawingOffsetWord,
	u8 skippedLineParity) {
	const i32 offsetX = gxGpuSigned11(drawingOffsetWord);
	const i32 offsetY = gxGpuSigned11(drawingOffsetWord >> 11u);
	size_t positionIndex = wordStart + 1u;
	u32 positionWord = words[positionIndex];
	i32 x0 = gxGpuSigned11(positionWord) + offsetX;
	i32 y0 = gxGpuSigned11(positionWord >> 16u) + offsetY;
	i64 ticks = setupTicks;
	positionIndex += stride;
	for (u32 vertex = 1u; vertex < vertexCount; ++vertex) {
		positionWord = words[positionIndex];
		const i32 x1 = gxGpuSigned11(positionWord) + offsetX;
		const i32 y1 = gxGpuSigned11(positionWord >> 16u) + offsetY;
		ticks += lineTicks(x0, y0, x1, y1, shaded, semiTransparent, drawingAreaTopLeftWord, drawingAreaBottomRightWord, vramYAddressExtensionWord, skippedLineParity);
		x0 = x1;
		y0 = y1;
		positionIndex += stride;
	}
	return ticks;
}

} // namespace

i64 gxGpuPacketTicks(u8 kind, u8 opcode, const u32* words, size_t wordStart,
	u32 vertexCount, u8 positionStride, u32 sizeOffset, const GxGpuDrawState& state) {
	const u32 drawModeWord = state.drawModeWord;
	const u32 vramYAddressExtensionWord = state.vramYAddressExtensionWord;
	const u32 drawingAreaTopLeftWord = state.drawingAreaTopLeftWord;
	const u32 drawingAreaBottomRightWord = state.drawingAreaBottomRightWord;
	const u32 drawingOffsetWord = state.drawingOffsetWord;
	const u32 maskBitModeWord = state.maskBitModeWord;
	const u8 skippedLineParity = (drawModeWord & GX_GPU_DRAW_MODE_DRAW_TO_DISPLAYED_FIELD) != 0u
		? GX_GPU_SKIPPED_LINE_NONE : state.skippedLineParity;
	switch (kind) {
		case GX_GPU_COMMAND_DRAW_POLYGON:
			return polygonTicks(opcode, words, wordStart, positionStride, vramYAddressExtensionWord, drawingAreaTopLeftWord, drawingAreaBottomRightWord, drawingOffsetWord, maskBitModeWord, skippedLineParity);
		case GX_GPU_COMMAND_DRAW_LINE:
		case GX_GPU_COMMAND_DRAW_POLYLINE:
			// A polyline pays its setup once, in the packet that carries its first segment.
			return polylineTicks(words, wordStart, vertexCount, positionStride,
				kind == GX_GPU_COMMAND_DRAW_LINE && (opcode & 0x08u) != 0u ? 0 : 16, (opcode & 0x10u) != 0u,
				(opcode & 0x02u) != 0u || (maskBitModeWord & 0x02u) != 0u,
				drawingAreaTopLeftWord, drawingAreaBottomRightWord, vramYAddressExtensionWord, drawingOffsetWord, skippedLineParity);
		case GX_GPU_COMMAND_DRAW_RECTANGLE:
			return rectangleTicks(opcode, words, wordStart, sizeOffset, drawModeWord, vramYAddressExtensionWord, drawingAreaTopLeftWord, drawingAreaBottomRightWord, drawingOffsetWord, maskBitModeWord, skippedLineParity);
		case GX_GPU_COMMAND_FILL_RECTANGLE: {
			const u32 sizeWord = words[wordStart + 2u];
			const u32 width = ((sizeWord & 0x3ffu) + 0x0fu) & ~0x0fu;
			const u32 height = (sizeWord >> 16u) & 0x1ffu;
			return 10 + static_cast<i64>(5u * height + width * height / 12u);
		}
		case GX_GPU_COMMAND_COPY_VRAM_TO_VRAM: {
			const u32 sizeWord = words[wordStart + 3u];
			const u32 width = (((sizeWord & 0xffffu) - 1u) & 0x3ffu) + 1u;
			const u32 height = ((((sizeWord >> 16u) & 0xffffu) - 1u) & 0x1ffu) + 1u;
			// 1.25 ticks per pixel, and 21 for each VRAM page a row opens.
			return 50 + static_cast<i64>(21u * height * ((width + 127u) >> 7u) + width * height * 5u / 4u);
		}
		case GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM:
		case GX_GPU_COMMAND_READ_VRAM_TO_CPU:
		default:
			return 1;
	}
}

void prepareGpuPacket(GxGpuPacket& packet, u32 wordCount,
	GxGpuDrawState& projectedState, u8 kindOverride, u8 opcodeOverride) {
	const u8 opcode = kindOverride != 0u ? opcodeOverride : static_cast<u8>(packet.words[0] >> 24u);
	packet.opcode = opcode;
	packet.wordCount = wordCount;
	u8 kind = 0u;
	if (opcode == GX_GPU_GP0_FILL_RECTANGLE) kind = GX_GPU_COMMAND_FILL_RECTANGLE;
	else if (opcode >= GX_GPU_GP0_POLYGON_FIRST && opcode <= GX_GPU_GP0_POLYGON_LAST) kind = GX_GPU_COMMAND_DRAW_POLYGON;
	else if (opcode >= GX_GPU_GP0_LINE_FIRST && opcode <= GX_GPU_GP0_LINE_LAST) kind = (opcode & 0x08u) != 0u ? GX_GPU_COMMAND_DRAW_POLYLINE : GX_GPU_COMMAND_DRAW_LINE;
	else if (opcode >= GX_GPU_GP0_RECTANGLE_FIRST && opcode <= GX_GPU_GP0_RECTANGLE_LAST) kind = GX_GPU_COMMAND_DRAW_RECTANGLE;
	else if (opcode >= GX_GPU_GP0_VRAM_TO_VRAM_FIRST && opcode <= GX_GPU_GP0_VRAM_TO_VRAM_LAST) kind = GX_GPU_COMMAND_COPY_VRAM_TO_VRAM;
	else if (opcode >= GX_GPU_GP0_CPU_TO_VRAM_FIRST && opcode <= GX_GPU_GP0_CPU_TO_VRAM_LAST) kind = GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM;
	else if (opcode >= GX_GPU_GP0_VRAM_TO_CPU_FIRST && opcode <= GX_GPU_GP0_VRAM_TO_CPU_LAST) kind = GX_GPU_COMMAND_READ_VRAM_TO_CPU;
	packet.kind = kind = kindOverride != 0u ? kindOverride : kind;
	const u8 gouraud = (opcode >> 4u) & 1u;
	packet.positionStride = 1u;
	packet.vertexCount = 0u;
	packet.colorStride = 0u;
	packet.sizeOffset = 0u;
	packet.controlWord = 0u;
	packet.textureAttribute = 0u;
	if (kind == GX_GPU_COMMAND_DRAW_POLYGON) {
		packet.positionStride += ((opcode >> 2u) & 1u) + gouraud;
		packet.vertexCount = 3u + ((opcode >> 3u) & 1u);
		if ((opcode & 0x04u) != 0u) packet.textureAttribute = gxGpuTextureAttribute(packet.words[gxGpuPolygonTexturePageWordIndex(opcode)]);
	} else if (kind == GX_GPU_COMMAND_DRAW_LINE || kind == GX_GPU_COMMAND_DRAW_POLYLINE) {
		packet.positionStride += gouraud;
		packet.vertexCount = kind == GX_GPU_COMMAND_DRAW_LINE ? 2u : 1u + (wordCount - 2u) / packet.positionStride;
	} else if (kind == GX_GPU_COMMAND_DRAW_RECTANGLE) {
		packet.vertexCount = 1u;
		packet.sizeOffset = wordCount - 1u;
	}
	if (kind >= GX_GPU_COMMAND_DRAW_POLYGON && kind <= GX_GPU_COMMAND_DRAW_POLYLINE && gouraud != 0u) packet.colorStride = packet.positionStride;
	switch (opcode) {
		case GX_GPU_GP0_DRAW_MODE: packet.controlWord = packet.words[0] & GX_GPU_DRAW_MODE_MASK; break;
		case GX_GPU_GP0_TEXTURE_WINDOW: packet.controlWord = packet.words[0] & GX_GPU_TEXTURE_WINDOW_MASK; break;
		case GX_GPU_GP0_DRAWING_AREA_TOP_LEFT:
		case GX_GPU_GP0_DRAWING_AREA_BOTTOM_RIGHT: packet.controlWord = packet.words[0] & GX_GPU_DRAWING_AREA_MASK; break;
		case GX_GPU_GP0_DRAWING_OFFSET: packet.controlWord = packet.words[0] & GX_GPU_DRAWING_OFFSET_MASK; break;
		case GX_GPU_GP0_MASK_BIT: packet.controlWord = packet.words[0] & GX_GPU_MASK_BIT_MODE_MASK; break;
	}
	retimeGpuPacket(packet, projectedState);
}

void retimeGpuPacket(GxGpuPacket& packet, GxGpuDrawState& projectedState) {
	switch (packet.opcode) {
		case GX_GPU_GP0_DRAW_MODE: projectedState.drawModeWord = packet.controlWord; break;
		case GX_GPU_GP0_TEXTURE_WINDOW: projectedState.textureWindowWord = packet.controlWord; break;
		case GX_GPU_GP0_DRAWING_AREA_TOP_LEFT: projectedState.drawingAreaTopLeftWord = packet.controlWord; break;
		case GX_GPU_GP0_DRAWING_AREA_BOTTOM_RIGHT: projectedState.drawingAreaBottomRightWord = packet.controlWord; break;
		case GX_GPU_GP0_DRAWING_OFFSET: projectedState.drawingOffsetWord = packet.controlWord; break;
		case GX_GPU_GP0_MASK_BIT: projectedState.maskBitModeWord = packet.controlWord; break;
	}
	if (packet.kind == GX_GPU_COMMAND_DRAW_POLYGON && (packet.opcode & 0x04u) != 0u) {
		projectedState.drawModeWord = gxGpuPolygonDrawModeWord(projectedState.drawModeWord, packet.textureAttribute) & GX_GPU_DRAW_MODE_MASK;
	}
	packet.drawState = projectedState;
	if ((projectedState.drawModeWord & GX_GPU_DRAW_MODE_DRAW_TO_DISPLAYED_FIELD) != 0u) packet.drawState.skippedLineParity = GX_GPU_SKIPPED_LINE_NONE;
	packet.ticks = gxGpuPacketTicks(packet.kind, packet.opcode, packet.words.data(), 0u,
		packet.vertexCount, packet.positionStride, packet.sizeOffset, projectedState);
}

} // namespace bmsx
