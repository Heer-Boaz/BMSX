import {
	GX_GPU_GP0_RENDER_GOURAUD_BIT,
	GX_GPU_GP0_RENDER_QUAD_OR_POLYLINE_BIT,
	GX_GPU_GP0_RENDER_TEXTURE_BIT,
	GX_GPU_TEXTURE_MODE_DIRECT16,
	GX_GPU_TEXTURE_MODE_PALETTE4,
	GX_GPU_TEXTURE_MODE_PALETTE8,
	gxGpuDrawingAreaBottomExclusive,
	gxGpuDrawingAreaLeft,
	gxGpuDrawingAreaRightExclusive,
	gxGpuDrawingAreaTop,
	gxGpuRectangleX,
	gxGpuRectangleY,
	gxGpuSigned11,
	gxGpuTransferWidth,
	gxGpuTransferHeight,
} from 'bmsx-spec/gx/gp0';
import {
	GX_GPU_COMMAND_COPY_VRAM_TO_VRAM,
	GX_GPU_COMMAND_DRAW_LINE,
	GX_GPU_COMMAND_DRAW_POLYGON,
	GX_GPU_COMMAND_DRAW_RECTANGLE,
	GX_GPU_COMMAND_FILL_RECTANGLE,
	GX_GPU_COMMAND_READ_VRAM_TO_CPU,
	GX_GPU_GP0_COMMANDS,
	GX_GPU_SKIPPED_LINE_NONE,
	gxGpuSegmentExceedsPrimitiveSize,
	gxGpuTriangleExceedsPrimitiveSize,
	type GxGpuPacket,
} from './gpu_packet';

export const GX_GPU_COMMAND_TICKS_PER_CPU_CYCLE = 2;
// The device accepts the next command while at most this much accepted work
// remains. Commands that raise an interrupt or start a readback wait for none.
export const GX_GPU_COMMAND_RUN_AHEAD_TICKS = 128;
export const GX_GPU_COMMAND_RUN_AHEAD_CYCLES = GX_GPU_COMMAND_RUN_AHEAD_TICKS / GX_GPU_COMMAND_TICKS_PER_CPU_CYCLE;

// BMSX uses DuckStation's v2 GPU cost model with cached polygon textures.
// Counts fit in a word: even 1024 x 512 direct sprites at 26 eighths per
// pixel remain below 14M eighths. Only the accumulated cycle clock is 64-bit.
function lineTicks(packet: GxGpuPacket, areaLeft: number, areaTop: number, areaRight: number, areaBottom: number, semi: boolean, skipLines: boolean): number {
	// A polyline pays setup once. Each continuation is emitted as a line
	// with the polyline opcode, not the high byte of its first color.
	const setupTicks = packet.kind === GX_GPU_COMMAND_DRAW_LINE
		&& (packet.opcode & GX_GPU_GP0_RENDER_QUAD_OR_POLYLINE_BIT) !== 0 ? 0 : 16;
	const vertex0 = packet.words[1];
	const vertex1 = packet.words[packet.wordCount - 1];
	const x0 = gxGpuSigned11(vertex0);
	const y0 = gxGpuSigned11(vertex0 >>> 16);
	const x1 = gxGpuSigned11(vertex1);
	const y1 = gxGpuSigned11(vertex1 >>> 16);
	if (gxGpuSegmentExceedsPrimitiveSize(x0, y0, x1, y1)) return setupTicks;
	const offsetX = gxGpuSigned11(packet.drawState.drawingOffsetWord);
	const offsetY = gxGpuSigned11(packet.drawState.drawingOffsetWord >>> 11);
	const left = Math.max(Math.min(x0, x1) + offsetX, areaLeft);
	const top = Math.max(Math.min(y0, y1) + offsetY, areaTop);
	const right = Math.min(Math.max(x0, x1) + offsetX + 1, areaRight);
	const bottom = Math.min(Math.max(y0, y1) + offsetY + 1, areaBottom);
	const ticks = setupTicks + ((packet.opcode & GX_GPU_GP0_RENDER_GOURAUD_BIT) !== 0 ? 124 : 60);
	if (left >= right || top >= bottom) return ticks;
	const width = right - left;
	let height = bottom - top;
	let major = Math.max(width, height);
	if (skipLines) {
		const fieldHeight = Math.max(1, height >> 1);
		major = (major * fieldHeight / height) | 0;
		height = fieldHeight;
	}
	// One tick per pixel of the major axis, and 4 (6.5 semi-transparent) per row crossed.
	return ticks + ((major * 4 + height * (semi ? 26 : 16) + 3) >> 2);
}

function triangleTicks(
	x0: number, y0: number, x1: number, y1: number, x2: number, y2: number,
	left: number, top: number, right: number, bottom: number,
	pixelQuarters: number, rowTicks: number, skipLines: boolean): number {
	if (gxGpuTriangleExceedsPrimitiveSize(x0, y0, x1, y1, x2, y2)) return 0;
	x0 = Math.max(left, Math.min(right, x0));
	y0 = Math.max(top, Math.min(bottom, y0));
	x1 = Math.max(left, Math.min(right, x1));
	y1 = Math.max(top, Math.min(bottom, y1));
	x2 = Math.max(left, Math.min(right, x2));
	y2 = Math.max(top, Math.min(bottom, y2));
	const doubleArea = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
	let pixels = Math.abs(doubleArea) >> 1;
	let rows = Math.max(y0, Math.max(y1, y2)) - Math.min(y0, Math.min(y1, y2));
	if (skipLines) {
		pixels >>= 1;
		rows >>= 1;
	}
	return ((pixels * pixelQuarters + 3) >> 2) + rows * rowTicks;
}

// Bits 4..2: Gouraud, quad, textured.
const POLYGON_SETUP_TICKS = [50, 130, 50, 215, 200, 295, 335, 495];

function polygonTicks(packet: GxGpuPacket, left: number, top: number, right: number, bottom: number, semi: boolean, skipLines: boolean): number {
	let ticks = POLYGON_SETUP_TICKS[(packet.opcode >> 2) & 7];
	if (left >= right || top >= bottom) return ticks;
	// Flat pixels take half a tick (0.75 semi-transparent), shaded and
	// textured pixels take one tick. Every row adds its own cost.
	const command = GX_GPU_GP0_COMMANDS[packet.opcode];
	const stride = command.positionStride;
	const flat = stride === 1;
	const pixelQuarters = flat ? (semi ? 3 : 2) : 4;
	const rowTicks = 2 + (semi ? (flat ? 3 : 1) : 0);
	const offsetX = gxGpuSigned11(packet.drawState.drawingOffsetWord);
	const offsetY = gxGpuSigned11(packet.drawState.drawingOffsetWord >>> 11);
	const vertex0 = packet.words[1];
	const vertex1 = packet.words[1 + stride];
	const vertex2 = packet.words[1 + stride * 2];
	const x0 = gxGpuSigned11(vertex0) + offsetX;
	const y0 = gxGpuSigned11(vertex0 >>> 16) + offsetY;
	const x1 = gxGpuSigned11(vertex1) + offsetX;
	const y1 = gxGpuSigned11(vertex1 >>> 16) + offsetY;
	const x2 = gxGpuSigned11(vertex2) + offsetX;
	const y2 = gxGpuSigned11(vertex2 >>> 16) + offsetY;
	ticks += triangleTicks(x0, y0, x1, y1, x2, y2, left, top, right - 1, bottom - 1, pixelQuarters, rowTicks, skipLines);
	if (command.vertexCount === 4) {
		const vertex3 = packet.words[1 + stride * 3];
		const x3 = gxGpuSigned11(vertex3) + offsetX;
		const y3 = gxGpuSigned11(vertex3 >>> 16) + offsetY;
		ticks += triangleTicks(x2, y2, x1, y1, x3, y3, left, top, right - 1, bottom - 1, pixelQuarters, rowTicks, skipLines);
	}
	return ticks;
}

function rectangleTicks(packet: GxGpuPacket, areaLeft: number, areaTop: number, areaRight: number, areaBottom: number, semi: boolean, skipLines: boolean): number {
	const width = packet.rectangleSize & 0xffff;
	const height = packet.rectangleSize >>> 16;
	const x = gxGpuRectangleX(packet.words[1], packet.drawState.drawingOffsetWord);
	const y = gxGpuRectangleY(packet.words[1], packet.drawState.drawingOffsetWord);
	const left = Math.max(x, areaLeft);
	const top = Math.max(y, areaTop);
	const right = Math.min(x + width, areaRight);
	const bottom = Math.min(y + height, areaBottom);
	const setupTicks = 50;
	if (left >= right || top >= bottom) return setupTicks;
	const drawnWidth = right - left;
	let drawnHeight = bottom - top;
	// Costs per row in eighths of a tick. Opaque rectangles are drawn in pixel
	// pairs at two pixels per tick; semi-transparency adds a quarter tick per pixel.
	const pixelsPerRow = semi ? drawnWidth : drawnWidth & ~1;
	let eighthsPerRow = (semi ? 64 : 16) + pixelsPerRow * (semi ? 6 : 4);
	if ((packet.opcode & GX_GPU_GP0_RENDER_TEXTURE_BIT) !== 0) {
		// Texels that miss the texture cache; rows narrower than 128 pixels hit it between rows.
		switch ((packet.drawState.drawModeWord >>> 7) & 0x3) {
			case GX_GPU_TEXTURE_MODE_PALETTE4:
				eighthsPerRow += drawnWidth * 6;
				break;
			case GX_GPU_TEXTURE_MODE_PALETTE8:
				if (drawnWidth > 128) {
					eighthsPerRow += drawnWidth * 11;
				} else if (drawnWidth * drawnHeight > 2048) {
					eighthsPerRow += ((drawnWidth >> 2) * (4 * ((128 / drawnWidth) | 0)) * 11) >> 1;
				} else {
					eighthsPerRow += (drawnWidth * 11) >> 1;
				}
				break;
			case GX_GPU_TEXTURE_MODE_DIRECT16:
			default:
				if (drawnWidth > 128) {
					eighthsPerRow += drawnWidth * 20;
				} else if (drawnWidth * drawnHeight > 1024) {
					eighthsPerRow += (drawnWidth >> 2) * (8 * ((128 / drawnWidth) | 0)) * 5;
				} else {
					eighthsPerRow += drawnWidth * 5;
				}
				break;
		}
	}
	// A rectangle narrower than 8 pixels costs at least 4.5 ticks per row.
	if (drawnWidth < 8 && eighthsPerRow < 36) eighthsPerRow = 36;
	if (skipLines) drawnHeight = Math.max(1, drawnHeight >> 1);
	return setupTicks + ((eighthsPerRow * drawnHeight + 7) >> 3);
}

export function gxGpuPacketTicks(packet: GxGpuPacket): number {
	switch (packet.kind) {
		case GX_GPU_COMMAND_FILL_RECTANGLE: {
			const sizeWord = packet.words[2];
			const width = ((sizeWord & 0x3ff) + 0x0f) & ~0x0f;
			const height = (sizeWord >>> 16) & 0x1ff;
			return 10 + 5 * height + ((width * height / 12) | 0);
		}
		case GX_GPU_COMMAND_COPY_VRAM_TO_VRAM: {
			const sizeWord = packet.words[3];
			const width = gxGpuTransferWidth(sizeWord);
			const height = gxGpuTransferHeight(sizeWord);
			// 1.25 ticks per pixel, and 21 for each VRAM page a row opens.
			return 50 + 21 * height * ((width + 127) >> 7) + ((width * height * 5) >> 2);
		}
		case GX_GPU_COMMAND_READ_VRAM_TO_CPU:
			return 1;
	}

	const state = packet.drawState;
	const tl = state.drawingAreaTopLeftWord;
	const br = state.drawingAreaBottomRightWord;
	const left = gxGpuDrawingAreaLeft(tl, br);
	const top = gxGpuDrawingAreaTop(tl, br, state.vramYAddressExtensionWord);
	const right = gxGpuDrawingAreaRightExclusive(tl, br);
	const bottom = gxGpuDrawingAreaBottomExclusive(tl, br, state.vramYAddressExtensionWord);
	const semi = ((packet.opcode | state.maskBitModeWord) & 0x02) !== 0;
	const skipLines = state.skippedLineParity !== GX_GPU_SKIPPED_LINE_NONE;
	if (packet.kind === GX_GPU_COMMAND_DRAW_RECTANGLE) return rectangleTicks(packet, left, top, right, bottom, semi, skipLines);
	if (packet.kind === GX_GPU_COMMAND_DRAW_POLYGON) return polygonTicks(packet, left, top, right, bottom, semi, skipLines);
	return lineTicks(packet, left, top, right, bottom, semi, skipLines);
}
