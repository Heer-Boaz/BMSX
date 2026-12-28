import {
	gxGpuTransferHeight,
	gxGpuTransferWidth,
	gxGpuSigned11,
} from 'bmsx-spec/gx/gp0';
import {
	GX_GPU_COMMAND_COPY_VRAM_TO_VRAM,
	GX_GPU_COMMAND_DRAW_LINE,
	GX_GPU_COMMAND_DRAW_POLYGON,
	GX_GPU_COMMAND_DRAW_POLYLINE,
	GX_GPU_COMMAND_DRAW_RECTANGLE,
	GX_GPU_COMMAND_FILL_RECTANGLE,
	GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM,
	type GxGpuCommandBufferView,
} from '../../../machine/devices/gx/gpu_command_buffer';
import {
	gxGpuCommandRectangleHeight,
	gxGpuCommandRectangleWidth,
	gxGpuCommandTextureEnabled,
	gxGpuDrawingOffsetY,
	gxGpuFillHeight,
	gxGpuFillWidth,
	gxGpuFillX,
	gxGpuMaskBitCheckBeforeDraw,
	gxGpuMaskBitSetWhileDrawing,
	gxGpuTransferEmittedPixelCount,
	gxGpuTransferPixelWord,
	gxGpuTransferX,
	gxGpuTransferY,
	gxGpuVertexY,
	gxGpuVramCopyRunWidth,
} from '../gx_gpu_render_rules';
import { GX_GPU_VRAM_X_ADDRESS_PERIOD, gxGpuVramYAddress } from 'bmsx-spec/gx/vram';
import {
	gxGpuSoftwareRgb888WordToRgb555,
	gxGpuSoftwareVramIndex,
	gxGpuSoftwareWriteMaskedVramWord,
} from './gx_gpu_vram';
import { drawGxGpuSoftwarePolygon } from './gx_gpu_triangle';
import type { GxGpuSoftwareState } from './gx_gpu_state';

import {
	drawGxGpuSoftwareLineSegment,
	drawGxGpuSoftwareRectangle,
	drawGxGpuSoftwareTexturedRectangle,
} from './gx_gpu_rasterizer';

function executeFillRectangle(software: GxGpuSoftwareState, commandBuffer: GxGpuCommandBufferView, commandIndex: number): void {
	const wordStart = commandBuffer.commandWordStart[commandIndex];
	const colorWord = gxGpuSoftwareRgb888WordToRgb555(commandBuffer.words[wordStart]);
	const xyWord = commandBuffer.words[wordStart + 1];
	const sizeWord = commandBuffer.words[wordStart + 2];
	const vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const x = gxGpuFillX(xyWord);
	const y = gxGpuTransferY(xyWord, vramYAddressExtensionWord);
	const width = gxGpuFillWidth(sizeWord);
	const first = Math.min(width, GX_GPU_VRAM_X_ADDRESS_PERIOD - x);
	const height = gxGpuFillHeight(sizeWord);
	const skippedLineParity = commandBuffer.commandSkippedLineParity[commandIndex];
	if (width === 0 || height === 0) return;
	software.textureCache.invalidate(x, y, x + width, y + height, vramYAddressExtensionWord);
	for (let row = 0; row < height; row += 1) {
		const targetY = gxGpuVramYAddress(y + row, vramYAddressExtensionWord);
		if ((targetY & 1) === skippedLineParity) {
			continue;
		}
		const line = gxGpuSoftwareVramIndex(software, 0, targetY);
		software.vram.fill(colorWord, line + x, line + x + first);
		if (first !== width) software.vram.fill(colorWord, line, line + width - first);
	}
}

function executeCpuToVram(software: GxGpuSoftwareState, commandBuffer: GxGpuCommandBufferView, commandIndex: number): void {
	const wordStart = commandBuffer.commandWordStart[commandIndex];
	const xyWord = commandBuffer.words[wordStart + 1];
	const sizeWord = commandBuffer.words[wordStart + 2];
	const vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const x = gxGpuTransferX(xyWord);
	const y = gxGpuTransferY(xyWord, vramYAddressExtensionWord);
	const width = gxGpuTransferWidth(sizeWord);
	const height = gxGpuTransferHeight(sizeWord);
	const emittedPixels = gxGpuTransferEmittedPixelCount(width, height, commandBuffer.commandWordCount[commandIndex]);
	const payloadWordStart = wordStart + 3;
	const maskBitModeWord = commandBuffer.commandMaskBitModeWord[commandIndex];
	const checkMaskBit = gxGpuMaskBitCheckBeforeDraw(maskBitModeWord);
	const setMaskBit = gxGpuMaskBitSetWhileDrawing(maskBitModeWord);
	let emittedPixel = 0;
	for (let row = 0; row < height && emittedPixel < emittedPixels; row += 1) {
		const rowRemaining = emittedPixels - emittedPixel;
		const rowWidth = rowRemaining < width ? rowRemaining : width;
		const targetY = gxGpuVramYAddress(y + row, vramYAddressExtensionWord);
		if (!checkMaskBit && !setMaskBit) {
			// The raw halfwords already have payload order; odd rows do not pad.
			const first = Math.min(rowWidth, GX_GPU_VRAM_X_ADDRESS_PERIOD - x);
			const target = gxGpuSoftwareVramIndex(software, x, targetY);
			const source = (payloadWordStart << 1) + emittedPixel;
			const pixels = commandBuffer.wordHalves;
			const vram = software.vram;
			for (let column = 0; column < first; column += 1) {
				vram[target + column] = pixels[source + column];
			}
			const wrappedTarget = target - x;
			for (let column = first; column < rowWidth; column += 1) {
				vram[wrappedTarget + column - first] = pixels[source + column];
			}
			emittedPixel += rowWidth;
			continue;
		}
		for (let column = 0; column < rowWidth; column += 1) {
			const payloadWord = commandBuffer.words[payloadWordStart + (emittedPixel >>> 1)];
			gxGpuSoftwareWriteMaskedVramWord(software, gxGpuSoftwareVramIndex(software, x + column, targetY), gxGpuTransferPixelWord(payloadWord, emittedPixel), checkMaskBit, setMaskBit);
			emittedPixel += 1;
		}
	}
	software.textureCache.update(software.vram, x, y, width, height, vramYAddressExtensionWord);
}

function executeVramToVram(software: GxGpuSoftwareState, commandBuffer: GxGpuCommandBufferView, commandIndex: number): void {
	const wordStart = commandBuffer.commandWordStart[commandIndex];
	const sourceWord = commandBuffer.words[wordStart + 1];
	const targetWord = commandBuffer.words[wordStart + 2];
	const sizeWord = commandBuffer.words[wordStart + 3];
	const ext = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const mask = commandBuffer.commandMaskBitModeWord[commandIndex];
	const sourceX = gxGpuTransferX(sourceWord);
	const sourceY = gxGpuTransferY(sourceWord, ext);
	const targetX = gxGpuTransferX(targetWord);
	const targetY = gxGpuTransferY(targetWord, ext);
	const width = gxGpuTransferWidth(sizeWord);
	const height = gxGpuTransferHeight(sizeWord);

	const checkMaskBit = gxGpuMaskBitCheckBeforeDraw(mask);
	const setMaskBit = gxGpuMaskBitSetWhileDrawing(mask);
	const xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1;
	const distanceX = (targetX - sourceX) & xMask;
	const sameRow = gxGpuSoftwareVramIndex(software, 0, sourceY) === gxGpuSoftwareVramIndex(software, 0, targetY);
	const runWidth = gxGpuVramCopyRunWidth(width, distanceX, sameRow);
	// In-place rows already expose earlier writes. Reverse only inside a
	// run when its own output would destroy source words still in the latch.
	const reverse = sameRow && distanceX !== 0 && distanceX < runWidth;
	for (let y = 0; y < height; y += 1) {
		const source = gxGpuSoftwareVramIndex(software, 0, gxGpuVramYAddress(sourceY + y, ext));
		const target = gxGpuSoftwareVramIndex(software, 0, gxGpuVramYAddress(targetY + y, ext));
		for (let x = 0; x < width; x += runWidth) {
			const count = Math.min(runWidth, width - x);
			const sx = (sourceX + x) & xMask;
			const tx = (targetX + x) & xMask;
			if (!checkMaskBit && !setMaskBit && Math.max(sx, tx) + count <= GX_GPU_VRAM_X_ADDRESS_PERIOD) {
				software.vram.copyWithin(target + tx, source + sx, source + sx + count);
				continue;
			}
			for (let i = 0; i < count; i += 1) {
				const column = reverse ? count - 1 - i : i;
				const pixel = software.vram[source + ((sx + column) & xMask)];
				gxGpuSoftwareWriteMaskedVramWord(software, target + ((tx + column) & xMask), pixel, checkMaskBit, setMaskBit);
			}
		}
	}
	software.textureCache.update(software.vram, targetX, targetY, width, height, ext);
}

function executeDrawRectangle(software: GxGpuSoftwareState, commandBuffer: GxGpuCommandBufferView, commandIndex: number): void {
	const opcode = commandBuffer.commandOpcode[commandIndex];
	const wordStart = commandBuffer.commandWordStart[commandIndex];
	const colorWord = commandBuffer.words[wordStart];
	const xyWord = commandBuffer.words[wordStart + 1];
	const sizeWord = commandBuffer.words[wordStart + commandBuffer.drawSizeOffset[commandBuffer.commandDrawIndex[commandIndex]]];
	const width = gxGpuCommandRectangleWidth(opcode, sizeWord);
	const height = gxGpuCommandRectangleHeight(opcode, sizeWord);
	const drawingOffsetWord = commandBuffer.commandDrawingOffsetWord[commandIndex];
	const x = gxGpuSigned11(gxGpuSigned11(drawingOffsetWord) + gxGpuSigned11(xyWord));
	const y = gxGpuSigned11(gxGpuDrawingOffsetY(drawingOffsetWord) + gxGpuVertexY(xyWord));
	if (gxGpuCommandTextureEnabled(opcode)) {
		drawGxGpuSoftwareTexturedRectangle(software, commandBuffer, commandIndex, x, y, width, height, colorWord, commandBuffer.words[wordStart + 2]);
		return;
	}
	drawGxGpuSoftwareRectangle(software, commandBuffer, commandIndex, x, y, width, height, colorWord);
}

function executeDrawLine(software: GxGpuSoftwareState, commandBuffer: GxGpuCommandBufferView, commandIndex: number): void {
	const wordStart = commandBuffer.commandWordStart[commandIndex];
	const record = commandBuffer.commandDrawIndex[commandIndex];
	const positionStride = commandBuffer.drawPositionStride[record];
	const colorStride = commandBuffer.drawColorStride[record];
	const drawingOffsetWord = commandBuffer.commandDrawingOffsetWord[commandIndex];
	const dx = gxGpuSigned11(drawingOffsetWord);
	const dy = gxGpuDrawingOffsetY(drawingOffsetWord);
	const color0 = commandBuffer.words[wordStart];
	const xy0 = commandBuffer.words[wordStart + 1];
	const color1 = commandBuffer.words[wordStart + colorStride];
	const xy1 = commandBuffer.words[wordStart + 1 + positionStride];
	drawGxGpuSoftwareLineSegment(software, commandBuffer, commandIndex, dx + gxGpuSigned11(xy0), dy + gxGpuVertexY(xy0), color0, dx + gxGpuSigned11(xy1), dy + gxGpuVertexY(xy1), color1);
}

function executeDrawPolyline(software: GxGpuSoftwareState, commandBuffer: GxGpuCommandBufferView, commandIndex: number): void {
	const wordStart = commandBuffer.commandWordStart[commandIndex];
	const record = commandBuffer.commandDrawIndex[commandIndex];
	const positionStride = commandBuffer.drawPositionStride[record];
	const colorStride = commandBuffer.drawColorStride[record];
	const drawingOffsetWord = commandBuffer.commandDrawingOffsetWord[commandIndex];
	const dx = gxGpuSigned11(drawingOffsetWord);
	const dy = gxGpuDrawingOffsetY(drawingOffsetWord);
	let color0 = commandBuffer.words[wordStart];
	let xy0 = commandBuffer.words[wordStart + 1];
	for (let vertex = 1; vertex < commandBuffer.drawVertexCount[record]; vertex += 1) {
		const color1 = commandBuffer.words[wordStart + vertex * colorStride];
		const xy1 = commandBuffer.words[wordStart + 1 + vertex * positionStride];
		drawGxGpuSoftwareLineSegment(software, commandBuffer, commandIndex, dx + gxGpuSigned11(xy0), dy + gxGpuVertexY(xy0), color0, dx + gxGpuSigned11(xy1), dy + gxGpuVertexY(xy1), color1);
		color0 = color1;
		xy0 = xy1;
	}
}

export function executeGxGpuSoftwareCommands(software: GxGpuSoftwareState, commandBuffer: GxGpuCommandBufferView, processedCommandCount: number, commandLimit: number): number {
	for (let commandIndex = processedCommandCount; commandIndex < commandLimit; commandIndex += 1) {
		const kind = commandBuffer.commandKind[commandIndex];
		if (kind !== GX_GPU_COMMAND_DRAW_POLYGON) software.blocks.flush(software);
		switch (kind) {
			case GX_GPU_COMMAND_DRAW_POLYGON:
				drawGxGpuSoftwarePolygon(software, commandBuffer, commandIndex);
				break;
			case GX_GPU_COMMAND_DRAW_LINE:
				executeDrawLine(software, commandBuffer, commandIndex);
				break;
			case GX_GPU_COMMAND_DRAW_POLYLINE:
				executeDrawPolyline(software, commandBuffer, commandIndex);
				break;
			case GX_GPU_COMMAND_DRAW_RECTANGLE:
				executeDrawRectangle(software, commandBuffer, commandIndex);
				break;
			case GX_GPU_COMMAND_FILL_RECTANGLE:
				executeFillRectangle(software, commandBuffer, commandIndex);
				break;
			case GX_GPU_COMMAND_COPY_VRAM_TO_VRAM:
				executeVramToVram(software, commandBuffer, commandIndex);
				break;
			case GX_GPU_COMMAND_UPLOAD_CPU_TO_VRAM:
				executeCpuToVram(software, commandBuffer, commandIndex);
				break;
		}
	}
	software.blocks.flush(software);
	return processedCommandCount < commandLimit ? commandLimit : processedCommandCount;
}
