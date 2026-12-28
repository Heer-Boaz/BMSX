import {
	gxGpuDrawingAreaBottomExclusive,
	gxGpuDrawingAreaLeft,
	gxGpuDrawingAreaRightExclusive,
	gxGpuDrawingAreaTop,
	gxGpuSigned11,
} from 'bmsx-spec/gx/gp0';
import { GX_GPU_VRAM_X_ADDRESS_PERIOD as pitch } from 'bmsx-spec/gx/vram';
import type { GxGpuCommandBufferView } from '../../../machine/devices/gx/gpu_command_buffer';
import {
	GX_GPU_MAX_PRIMITIVE_HEIGHT,
	GX_GPU_MAX_PRIMITIVE_WIDTH,
	GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS as fraction,
	GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE,
	gxGpuCommandGouraud,
	gxGpuCommandSemiTransparencyEnabled,
	gxGpuDrawingOffsetY,
	gxGpuDrawModeDitherEnabled,
	gxGpuDrawModeTransparencyMode,
	gxGpuLineColorStep,
	gxGpuMaskBitCheckBeforeDraw,
	gxGpuMaskBitSetWhileDrawing,
	gxGpuTriangleRasterShift,
	gxGpuVertexY,
} from '../gx_gpu_render_rules';
import {
	gxGpuSoftwareDitherOffset,
	gxGpuSoftwareRgb888WordToRgb555,
	gxGpuSoftwareShadeRgb555,
	gxGpuSoftwareWriteRgb555,
} from './gx_gpu_vram';
import type { GxGpuSoftwareState } from './gx_gpu_state';

// PCSX-ReARMed's line dispatch: shade, dither, mask test and opaque / four
// blend modes. Only the pixel loop is specialized, not clipping and setup.
const lineHandlers = Array.from({ length: 40 }, (_, state) => {
	const shaded = (state & 1) !== 0;
	const dithered = (state & 2) !== 0;
	const check = (state & 4) ? 0x8000 : 0;
	const blend = (state >> 3) !== 0;
	const mode = blend ? (state >> 3) - 1 : 0;
	const half = GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE >> 1;
	return function drawLineSpan(software: GxGpuSoftwareState, mask: number, skip: number, color0: number, color1: number,
		steps: number, first: number, last: number, address: number, majorStep: number, minorStep: number, error: number, errorStep: number): void {
		const plain = shaded || dithered ? 0 : gxGpuSoftwareRgb888WordToRgb555(color0);
		let r = color0 & 255;
		let g = (color0 >>> 8) & 255;
		let b = (color0 >>> 16) & 255;
		let dr = 0, dg = 0, db = 0;
		if (shaded && steps !== 0) {
			dr = gxGpuLineColorStep(r, color1 & 255, steps);
			dg = gxGpuLineColorStep(g, (color1 >>> 8) & 255, steps);
			db = gxGpuLineColorStep(b, (color1 >>> 16) & 255, steps);
		}
		r = (r << fraction) + half + first * dr;
		g = (g << fraction) + half + first * dg;
		b = (b << fraction) + half + first * db;

		const vram = software.vram;
		const wordMask = software.vramWordMask;
		for (let i = first; i <= last; ++i) {
			if ((address & pitch) !== skip) {
				const dither = dithered ? gxGpuSoftwareDitherOffset(address, address >>> 10) : 0;
				const pixel = shaded || dithered
					? gxGpuSoftwareShadeRgb555(r >> fraction, g >> fraction, b >> fraction, dither)
					: plain;
				gxGpuSoftwareWriteRgb555(vram, address & wordMask, pixel, blend, mode, check, mask);
			}
			address += majorStep;
			error += errorStep;
			if (error >= 2 * steps) {
				error -= 2 * steps;
				address += minorStep;
			}
			r += dr;
			g += dg;
			b += db;
		}
	};
});

export function drawGxGpuSoftwareLine(software: GxGpuSoftwareState, commandBuffer: GxGpuCommandBufferView, commandIndex: number): void {
	const topLeft = commandBuffer.commandDrawingAreaTopLeftWord[commandIndex];
	const bottomRight = commandBuffer.commandDrawingAreaBottomRightWord[commandIndex];
	const ext = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const areaLeft = gxGpuDrawingAreaLeft(topLeft, bottomRight);
	const areaTop = gxGpuDrawingAreaTop(topLeft, bottomRight, ext);
	const areaRight = gxGpuDrawingAreaRightExclusive(topLeft, bottomRight) - 1;
	const areaBottom = gxGpuDrawingAreaBottomExclusive(topLeft, bottomRight, ext) - 1;
	if (areaLeft > areaRight || areaTop > areaBottom) return;

	const opcode = commandBuffer.commandOpcode[commandIndex];
	const drawMode = commandBuffer.commandDrawModeWord[commandIndex];
	const maskWord = commandBuffer.commandMaskBitModeWord[commandIndex];
	const draw = lineHandlers[(gxGpuCommandGouraud(opcode) ? 1 : 0)
		| (gxGpuDrawModeDitherEnabled(drawMode) ? 2 : 0)
		| (gxGpuMaskBitCheckBeforeDraw(maskWord) ? 4 : 0)
		| (gxGpuCommandSemiTransparencyEnabled(opcode) ? (1 + gxGpuDrawModeTransparencyMode(drawMode)) << 3 : 0)];
	const mask = gxGpuMaskBitSetWhileDrawing(maskWord) ? 0x8000 : 0;
	const skip = commandBuffer.commandSkippedLineParity[commandIndex] * pitch;
	const record = commandBuffer.commandDrawIndex[commandIndex];
	const positionStride = commandBuffer.drawPositionStride[record];
	const colorStride = commandBuffer.drawColorStride[record];
	const offset = commandBuffer.commandDrawingOffsetWord[commandIndex];
	const dx = gxGpuSigned11(offset);
	const dy = gxGpuDrawingOffsetY(offset);
	const words = commandBuffer.words;
	const start = commandBuffer.commandWordStart[commandIndex];
	let color = words[start];
	let x = dx + gxGpuSigned11(words[start + 1]);
	let y = dy + gxGpuVertexY(words[start + 1]);
	for (let vertex = 1; vertex < commandBuffer.drawVertexCount[record]; ++vertex) {
		const xy = words[start + 1 + vertex * positionStride];
		let x0 = x, y0 = y;
		let color0 = color;
		x = dx + gxGpuSigned11(xy);
		y = dy + gxGpuVertexY(xy);
		color = words[start + vertex * colorStride];
		const width = Math.abs(x - x0);
		const height = Math.abs(y - y0);
		if (width >= GX_GPU_MAX_PRIMITIVE_WIDTH || height >= GX_GPU_MAX_PRIMITIVE_HEIGHT) continue;

		// At most one signed-11 window intersects a legal primitive. Order
		// non-point segments as DrawLine does, including vertical gradients.
		let x1 = x, y1 = y;
		let color1 = color;
		const steps = Math.max(width, height);
		if (x0 >= x1 && steps !== 0) {
			const swapX = x0;
			x0 = x1;
			x1 = swapX;
			const swapY = y0;
			y0 = y1;
			y1 = swapY;
			const swapColor = color0;
			color0 = color1;
			color1 = swapColor;
		}
		const shiftX = gxGpuTriangleRasterShift(x0, x1, x1);
		const shiftY = gxGpuTriangleRasterShift(y0, y1, y1);
		x0 += shiftX;
		x1 += shiftX;
		y0 += shiftY;
		y1 += shiftY;
		const left = Math.max(x0, areaLeft);
		const top = Math.max(Math.min(y0, y1), areaTop);
		const right = Math.min(x1, areaRight);
		const bottom = Math.min(Math.max(y0, y1), areaBottom);
		if (left > right || top > bottom) continue;

		// Minor-axis crossings at step i = (bias + i * errorStep) / period.
		// Y wins an exact tie, X holds. Invert that same rule at each clip edge.
		const xMajor = width > height;
		const minor = Math.min(width, height);
		const errorStep = 2 * minor;
		const period = 2 * steps;
		const bias = xMajor ? steps : steps - 1;
		const yFirst = y1 < y0 ? y0 - bottom : top - y0;
		const yLast = y1 < y0 ? y0 - top : bottom - y0;
		let first = xMajor ? left - x0 : yFirst;
		let last = xMajor ? right - x0 : yLast;
		const minorFirst = xMajor ? yFirst : left - x0;
		const minorLast = xMajor ? yLast : right - x0;
		if (minorFirst !== 0) first = Math.max(first, 1 + (((minorFirst * period - bias - 1) / errorStep) | 0));
		if (minorLast < minor) last = Math.min(last, (((minorLast + 1) * period - bias - 1) / errorStep) | 0);
		if (first > last) continue;

		const total = bias + first * errorStep;
		const crossings = first === 0 ? 0 : (total / period) | 0;
		const rowStep = y1 < y0 ? -pitch : pitch;
		const majorStep = xMajor ? 1 : rowStep;
		const minorStep = xMajor ? rowStep : 1;
		const address = x0 + y0 * pitch + first * majorStep + crossings * minorStep;
		software.textureCache.invalidate(left, top, right + 1, bottom + 1, ext);
		draw(software, mask, skip, color0, color1, steps, first, last, address, majorStep, minorStep,
			total - crossings * period, errorStep);
	}
}
