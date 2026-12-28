#include "machine/devices/gx/gpu_command_timing.h"

#include "spec/gx/gp0.h"

#include <algorithm>
#include <cstdlib>

namespace bmsx {
namespace {

// BMSX uses DuckStation's v2 GPU cost model with cached polygon textures.
// Counts fit in a word: even 1024 x 512 direct sprites at 26 eighths per
// pixel remain below 14M eighths. Only the accumulated cycle clock is 64-bit.
u32 lineTicks(const GxGpuPacket& packet, i32 areaLeft, i32 areaTop, i32 areaRight, i32 areaBottom, bool semi, bool skipLines) {
	// A polyline pays setup once. Each continuation is emitted as a line
	// with the polyline opcode, not the high byte of its first color.
	const u32 setupTicks = packet.kind == GX_GPU_COMMAND_DRAW_LINE
		&& (packet.opcode & GX_GPU_GP0_RENDER_QUAD_OR_POLYLINE_BIT) != 0u ? 0u : 16u;
	const u32 vertex0 = packet.words[1];
	const u32 vertex1 = packet.words[packet.wordCount - 1u];
	const i32 x0 = gxGpuSigned11(vertex0);
	const i32 y0 = gxGpuSigned11(vertex0 >> 16u);
	const i32 x1 = gxGpuSigned11(vertex1);
	const i32 y1 = gxGpuSigned11(vertex1 >> 16u);
	if (gxGpuSegmentExceedsPrimitiveSize(x0, y0, x1, y1)) return setupTicks;
	const i32 offsetX = gxGpuSigned11(packet.drawState.drawingOffsetWord);
	const i32 offsetY = gxGpuSigned11(packet.drawState.drawingOffsetWord >> 11u);
	const i32 left = std::max(std::min(x0, x1) + offsetX, areaLeft);
	const i32 top = std::max(std::min(y0, y1) + offsetY, areaTop);
	const i32 right = std::min(std::max(x0, x1) + offsetX + 1, areaRight);
	const i32 bottom = std::min(std::max(y0, y1) + offsetY + 1, areaBottom);
	const u32 ticks = setupTicks + ((packet.opcode & GX_GPU_GP0_RENDER_GOURAUD_BIT) != 0u ? 124u : 60u);
	if (left >= right || top >= bottom) return ticks;
	const i32 width = right - left;
	i32 height = bottom - top;
	i32 major = std::max(width, height);
	if (skipLines) {
		const i32 fieldHeight = std::max(1, height >> 1);
		major = major * fieldHeight / height;
		height = fieldHeight;
	}
	// One tick per pixel of the major axis, and 4 (6.5 semi-transparent) per row crossed.
	return ticks + ((major * 4 + height * (semi ? 26 : 16) + 3) >> 2);
}

u32 triangleTicks(
	i32 x0, i32 y0, i32 x1, i32 y1, i32 x2, i32 y2,
	i32 left, i32 top, i32 right, i32 bottom,
	u32 pixelQuarters, u32 rowTicks, bool skipLines) {
	if (gxGpuTriangleExceedsPrimitiveSize(x0, y0, x1, y1, x2, y2)) return 0;
	x0 = std::clamp(x0, left, right);
	y0 = std::clamp(y0, top, bottom);
	x1 = std::clamp(x1, left, right);
	y1 = std::clamp(y1, top, bottom);
	x2 = std::clamp(x2, left, right);
	y2 = std::clamp(y2, top, bottom);
	const i32 doubleArea = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
	u32 pixels = std::abs(doubleArea) >> 1u;
	u32 rows = std::max(y0, std::max(y1, y2)) - std::min(y0, std::min(y1, y2));
	if (skipLines) {
		pixels >>= 1u;
		rows >>= 1u;
	}
	return ((pixels * pixelQuarters + 3u) >> 2u) + rows * rowTicks;
}

u32 polygonTicks(const GxGpuPacket& packet, i32 left, i32 top, i32 right, i32 bottom, bool semi, bool skipLines) {
	// Bits 4..2: Gouraud, quad, textured.
	static constexpr u16 POLYGON_SETUP_TICKS[] = {50, 130, 50, 215, 200, 295, 335, 495};
	u32 ticks = POLYGON_SETUP_TICKS[(packet.opcode >> 2u) & 7u];
	if (left >= right || top >= bottom) return ticks;
	// Flat pixels take half a tick (0.75 semi-transparent), shaded and
	// textured pixels take one tick. Every row adds its own cost.
	const Gp0Command& command = GX_GPU_GP0_COMMANDS[packet.opcode];
	const u32 stride = command.positionStride;
	const bool flat = stride == 1u;
	const u32 pixelQuarters = flat ? (semi ? 3u : 2u) : 4u;
	const u32 rowTicks = 2u + (semi ? (flat ? 3u : 1u) : 0u);
	const i32 offsetX = gxGpuSigned11(packet.drawState.drawingOffsetWord);
	const i32 offsetY = gxGpuSigned11(packet.drawState.drawingOffsetWord >> 11u);
	const u32 vertex0 = packet.words[1];
	const u32 vertex1 = packet.words[1u + stride];
	const u32 vertex2 = packet.words[1u + stride * 2u];
	const i32 x0 = gxGpuSigned11(vertex0) + offsetX;
	const i32 y0 = gxGpuSigned11(vertex0 >> 16u) + offsetY;
	const i32 x1 = gxGpuSigned11(vertex1) + offsetX;
	const i32 y1 = gxGpuSigned11(vertex1 >> 16u) + offsetY;
	const i32 x2 = gxGpuSigned11(vertex2) + offsetX;
	const i32 y2 = gxGpuSigned11(vertex2 >> 16u) + offsetY;
	ticks += triangleTicks(x0, y0, x1, y1, x2, y2, left, top, right - 1, bottom - 1, pixelQuarters, rowTicks, skipLines);
	if (command.vertexCount == 4u) {
		const u32 vertex3 = packet.words[1u + stride * 3u];
		const i32 x3 = gxGpuSigned11(vertex3) + offsetX;
		const i32 y3 = gxGpuSigned11(vertex3 >> 16u) + offsetY;
		ticks += triangleTicks(x2, y2, x1, y1, x3, y3, left, top, right - 1, bottom - 1, pixelQuarters, rowTicks, skipLines);
	}
	return ticks;
}

u32 rectangleTicks(const GxGpuPacket& packet, i32 areaLeft, i32 areaTop, i32 areaRight, i32 areaBottom, bool semi, bool skipLines) {
	const i32 width = packet.rectangleSize & 0xffffu;
	const i32 height = packet.rectangleSize >> 16u;
	const i32 x = gxGpuRectangleX(packet.words[1], packet.drawState.drawingOffsetWord);
	const i32 y = gxGpuRectangleY(packet.words[1], packet.drawState.drawingOffsetWord);
	const i32 left = std::max(x, areaLeft);
	const i32 top = std::max(y, areaTop);
	const i32 right = std::min(x + width, areaRight);
	const i32 bottom = std::min(y + height, areaBottom);
	const u32 setupTicks = 50u;
	if (left >= right || top >= bottom) return setupTicks;
	const u32 drawnWidth = static_cast<u32>(right - left);
	u32 drawnHeight = static_cast<u32>(bottom - top);
	// Costs per row in eighths of a tick. Opaque rectangles are drawn in pixel
	// pairs at two pixels per tick; semi-transparency adds a quarter tick per pixel.
	const u32 pixelsPerRow = semi ? drawnWidth : drawnWidth & ~1u;
	u32 eighthsPerRow = (semi ? 64u : 16u) + pixelsPerRow * (semi ? 6u : 4u);
	if ((packet.opcode & GX_GPU_GP0_RENDER_TEXTURE_BIT) != 0u) {
		// Texels that miss the texture cache; rows narrower than 128 pixels hit it between rows.
		switch ((packet.drawState.drawModeWord >> 7u) & 0x3u) {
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
	if (skipLines) drawnHeight = std::max(1u, drawnHeight >> 1u);
	return setupTicks + ((eighthsPerRow * drawnHeight + 7u) >> 3u);
}

} // namespace

u32 gxGpuPacketTicks(const GxGpuPacket& packet) {
	switch (packet.kind) {
	case GX_GPU_COMMAND_FILL_RECTANGLE: {
		const u32 sizeWord = packet.words[2];
		const u32 width = ((sizeWord & 0x3ffu) + 0x0fu) & ~0x0fu;
		const u32 height = (sizeWord >> 16u) & 0x1ffu;
		return 10u + 5u * height + width * height / 12u;
	}
	case GX_GPU_COMMAND_COPY_VRAM_TO_VRAM: {
		const u32 sizeWord = packet.words[3];
		const u32 width = gxGpuTransferWidth(sizeWord);
		const u32 height = gxGpuTransferHeight(sizeWord);
		// 1.25 ticks per pixel, and 21 for each VRAM page a row opens.
		return 50u + 21u * height * ((width + 127u) >> 7u) + ((width * height * 5u) >> 2u);
	}
	case GX_GPU_COMMAND_READ_VRAM_TO_CPU:
		return 1u;
	}

	const GxGpuDrawState& state = packet.drawState;
	const u32 tl = state.drawingAreaTopLeftWord;
	const u32 br = state.drawingAreaBottomRightWord;
	const i32 left = gxGpuDrawingAreaLeft(tl, br);
	const i32 top = gxGpuDrawingAreaTop(tl, br, state.vramYAddressExtensionWord);
	const i32 right = gxGpuDrawingAreaRightExclusive(tl, br);
	const i32 bottom = gxGpuDrawingAreaBottomExclusive(tl, br, state.vramYAddressExtensionWord);
	const bool semi = ((packet.opcode | state.maskBitModeWord) & 0x02u) != 0u;
	const bool skipLines = state.skippedLineParity != GX_GPU_SKIPPED_LINE_NONE;
	if (packet.kind == GX_GPU_COMMAND_DRAW_RECTANGLE) return rectangleTicks(packet, left, top, right, bottom, semi, skipLines);
	if (packet.kind == GX_GPU_COMMAND_DRAW_POLYGON) return polygonTicks(packet, left, top, right, bottom, semi, skipLines);
	return lineTicks(packet, left, top, right, bottom, semi, skipLines);
}

} // namespace bmsx
