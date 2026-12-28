import {
	gxGpuRectangleX,
	gxGpuRectangleY,
	gxGpuTransferHeight,
	gxGpuTransferWidth,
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
	gxGpuCommandTextureEnabled,
	gxGpuFillHeight,
	gxGpuFillWidth,
	gxGpuFillX,
	gxGpuMaskBitCheckBeforeDraw,
	gxGpuMaskBitSetWhileDrawing,
	gxGpuTransferEmittedPixelCount,
	gxGpuTransferX,
	gxGpuTransferY,
	gxGpuVramCopyRunWidth,
	gxGpuVramWrappedWidth,
} from '../gx_gpu_render_rules';
import { GX_GPU_VRAM_X_ADDRESS_PERIOD, gxGpuVramYAddress } from 'bmsx-spec/gx/vram';
import {
	gxGpuSoftwareRgb888WordToRgb555,
	gxGpuSoftwareVramIndex,
	gxGpuSoftwareTransferRun,
} from './gx_gpu_vram';
import { drawGxGpuSoftwareLine } from './gx_gpu_line';
import { drawGxGpuSoftwareSprite } from './gx_gpu_sprite';
import { drawGxGpuSoftwarePolygon } from './gx_gpu_triangle';
import type { GxGpuSoftwareState } from './gx_gpu_state';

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
	const ext = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const x = gxGpuTransferX(xyWord);
	const y = gxGpuTransferY(xyWord, ext);
	const width = gxGpuTransferWidth(sizeWord);
	const height = gxGpuTransferHeight(sizeWord);
	const emittedPixels = gxGpuTransferEmittedPixelCount(width, height, commandBuffer.commandWordCount[commandIndex]);
	const e6 = commandBuffer.commandMaskBitModeWord[commandIndex];
	const check = gxGpuMaskBitCheckBeforeDraw(e6) ? 0x8000 : 0;
	const mask = gxGpuMaskBitSetWhileDrawing(e6) ? 0x8000 : 0;
	// Odd rows and masked destinations still consume consecutive halfwords.
	const source = commandBuffer.wordHalves;
	let start = (wordStart + 3) << 1;
	for (let row = 0, remaining = emittedPixels; remaining; ++row) {
		const count = Math.min(remaining, width);
		const first = gxGpuVramWrappedWidth(x, count);
		const target = gxGpuSoftwareVramIndex(software, 0, gxGpuVramYAddress(y + row, ext));
		gxGpuSoftwareTransferRun(software, target + x, source, start, first, check, mask, false);
		if (first !== count) gxGpuSoftwareTransferRun(software, target, source, start + first, count - first, check, mask, false);
		start += count;
		remaining -= count;
	}
	software.textureCache.update(software.vram, x, y, width, height, ext);
}

function executeVramToVram(software: GxGpuSoftwareState, commandBuffer: GxGpuCommandBufferView, commandIndex: number): void {
	const wordStart = commandBuffer.commandWordStart[commandIndex];
	const sourceWord = commandBuffer.words[wordStart + 1];
	const targetWord = commandBuffer.words[wordStart + 2];
	const sizeWord = commandBuffer.words[wordStart + 3];
	const ext = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const e6 = commandBuffer.commandMaskBitModeWord[commandIndex];
	const sourceX = gxGpuTransferX(sourceWord);
	const sourceY = gxGpuTransferY(sourceWord, ext);
	const targetX = gxGpuTransferX(targetWord);
	const targetY = gxGpuTransferY(targetWord, ext);
	const width = gxGpuTransferWidth(sizeWord);
	const height = gxGpuTransferHeight(sizeWord);

	const check = gxGpuMaskBitCheckBeforeDraw(e6) ? 0x8000 : 0;
	const mask = gxGpuMaskBitSetWhileDrawing(e6) ? 0x8000 : 0;
	const xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1;
	const distanceX = (targetX - sourceX) & xMask;
	const sameRow = gxGpuSoftwareVramIndex(software, 0, sourceY) === gxGpuSoftwareVramIndex(software, 0, targetY);
	const runWidth = gxGpuVramCopyRunWidth(width, distanceX, sameRow);
	// The next latch sees this one's writes. Split runs at either X edge,
	// walking the pieces from the same end as the lanes inside each one.
	const reverse = sameRow && distanceX !== 0 && distanceX < runWidth;
	for (let y = 0; y < height; ++y) {
		const source = gxGpuSoftwareVramIndex(software, 0, gxGpuVramYAddress(sourceY + y, ext));
		const target = gxGpuSoftwareVramIndex(software, 0, gxGpuVramYAddress(targetY + y, ext));
		for (let x = 0; x < width; x += runWidth) {
			const count = Math.min(runWidth, width - x);
			for (let remaining = count; remaining;) {
				const edge = x + (reverse ? remaining - 1 : count - remaining);
				const sx = (sourceX + edge) & xMask;
				const tx = (targetX + edge) & xMask;
				const span = reverse ? Math.min(remaining, Math.min(sx, tx) + 1)
					: gxGpuVramWrappedWidth(Math.max(sx, tx), remaining);
				const back = reverse ? span - 1 : 0;
				gxGpuSoftwareTransferRun(software, target + tx - back, software.vram, source + sx - back,
					span, check, mask, reverse);
				remaining -= span;
			}
		}
	}
	software.textureCache.update(software.vram, targetX, targetY, width, height, ext);
}

export function executeGxGpuSoftwareCommands(software: GxGpuSoftwareState, commandBuffer: GxGpuCommandBufferView, processedCommandCount: number, commandLimit: number): number {
	for (let commandIndex = processedCommandCount; commandIndex < commandLimit; commandIndex += 1) {
		const kind = commandBuffer.commandKind[commandIndex];
		if (kind !== GX_GPU_COMMAND_DRAW_POLYGON && kind !== GX_GPU_COMMAND_DRAW_RECTANGLE) software.blocks.flush(software);
		switch (kind) {
			case GX_GPU_COMMAND_DRAW_POLYGON:
				drawGxGpuSoftwarePolygon(software, commandBuffer, commandIndex);
				break;
			case GX_GPU_COMMAND_DRAW_LINE:
			case GX_GPU_COMMAND_DRAW_POLYLINE:
				drawGxGpuSoftwareLine(software, commandBuffer, commandIndex);
				break;
			case GX_GPU_COMMAND_DRAW_RECTANGLE: {
				const start = commandBuffer.commandWordStart[commandIndex];
				const xy = commandBuffer.words[start + 1];
				const offset = commandBuffer.commandDrawingOffsetWord[commandIndex];
				const x = gxGpuRectangleX(xy, offset), y = gxGpuRectangleY(xy, offset);
				const mode = commandBuffer.commandDrawModeWord[commandIndex], size = commandBuffer.commandRectangleSize[commandIndex];
				const textured = gxGpuCommandTextureEnabled(commandBuffer.commandOpcode[commandIndex]);
				drawGxGpuSoftwareSprite(software, commandBuffer, commandIndex, x, y, size, textured, textured ? commandBuffer.words[start + 2] : 0, mode);
				break;
			}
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
