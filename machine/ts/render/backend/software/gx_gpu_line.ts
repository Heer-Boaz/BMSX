import {
	gxGpuDrawingAreaBottomExclusive,
	gxGpuDrawingAreaLeft,
	gxGpuDrawingAreaRightExclusive,
	gxGpuDrawingAreaTop,
	gxGpuSigned11,
} from 'bmsx-spec/gx/gp0';
import { type GxGpuCommandBufferView } from '../../../machine/devices/gx/gpu_command_buffer';
import {
	gxGpuCommandSemiTransparencyEnabled,
	gxGpuDrawModeDitherEnabled,
	gxGpuDrawModeTransparencyMode,
	gxGpuMaskBitCheckBeforeDraw,
	gxGpuMaskBitSetWhileDrawing,
	gxGpuSegmentExceedsPrimitiveSize,
} from '../gx_gpu_render_rules';
import {
	gxGpuSoftwareVramIndex,
	gxGpuSoftwareWriteRenderVramPixel,
} from './gx_gpu_vram';
import type { GxGpuSoftwareState } from './gx_gpu_state';

function integerDivide(numerator: number, denominator: number): number {
	return (numerator - (numerator % denominator)) / denominator;
}

function colorR8(colorWord: number): number {
	return colorWord & 0xff;
}

function colorG8(colorWord: number): number {
	return (colorWord >>> 8) & 0xff;
}

function colorB8(colorWord: number): number {
	return (colorWord >>> 16) & 0xff;
}

function absI32(value: number): number {
	return value < 0 ? -value : value;
}

const GX_GPU_SOFTWARE_LINE_RGB_SCALE = 0x1000;
const GX_GPU_SOFTWARE_LINE_RGB_HALF = 0x800;

function lineMakeFixedRgb(value: number): number {
	return value * GX_GPU_SOFTWARE_LINE_RGB_SCALE + GX_GPU_SOFTWARE_LINE_RGB_HALF;
}

function lineDivideFixedRgbDelta(value1: number, value0: number, steps: number): number {
	return integerDivide((value1 - value0) * GX_GPU_SOFTWARE_LINE_RGB_SCALE, steps);
}

function lineFixedRgbToByte(value: number): number {
	return integerDivide(value, GX_GPU_SOFTWARE_LINE_RGB_SCALE);
}

export function drawGxGpuSoftwareLineSegment(software: GxGpuSoftwareState, commandBuffer: GxGpuCommandBufferView, commandIndex: number, x0: number, y0: number, color0: number, x1: number, y1: number, color1: number): void {
	if (gxGpuSegmentExceedsPrimitiveSize(x0, y0, x1, y1)) {
		return;
	}
	const topLeftWord = commandBuffer.commandDrawingAreaTopLeftWord[commandIndex];
	const bottomRightWord = commandBuffer.commandDrawingAreaBottomRightWord[commandIndex];
	const vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const areaLeft = gxGpuDrawingAreaLeft(topLeftWord, bottomRightWord);
	const areaTop = gxGpuDrawingAreaTop(topLeftWord, bottomRightWord, vramYAddressExtensionWord);
	const areaRight = gxGpuDrawingAreaRightExclusive(topLeftWord, bottomRightWord);
	const areaBottom = gxGpuDrawingAreaBottomExclusive(topLeftWord, bottomRightWord, vramYAddressExtensionWord);
	if (areaLeft >= areaRight || areaTop >= areaBottom) return;
	if (x0 > x1) {
		const swapX = x0;
		const swapY = y0;
		const swapColor = color0;
		x0 = x1;
		y0 = y1;
		color0 = color1;
		x1 = swapX;
		y1 = swapY;
		color1 = swapColor;
	}
	const opcode = commandBuffer.commandOpcode[commandIndex];
	const drawModeWord = commandBuffer.commandDrawModeWord[commandIndex];
	const blendEnabled = gxGpuCommandSemiTransparencyEnabled(opcode);
	const blendMode = gxGpuDrawModeTransparencyMode(drawModeWord);
	const ditherEnabled = gxGpuDrawModeDitherEnabled(drawModeWord);
	const maskBitModeWord = commandBuffer.commandMaskBitModeWord[commandIndex];
	const checkMaskBit = gxGpuMaskBitCheckBeforeDraw(maskBitModeWord);
	const setMaskBit = gxGpuMaskBitSetWhileDrawing(maskBitModeWord);
	const skippedLineParity = commandBuffer.commandSkippedLineParity[commandIndex];
	// The major axis advances one pixel per step. The minor axis advances when
	// its error passes half a pixel; on an exact tie Y advances and X holds.
	const deltaX = x1 - x0;
	const absDy = absI32(y1 - y0);
	const yDirection = y1 < y0 ? -1 : 1;
	const xMajor = deltaX >= absDy;
	const steps = xMajor ? deltaX : absDy;
	const errorStep = 2 * (xMajor ? absDy : deltaX);
	const errorPeriod = 2 * steps;
	const errorLimit = xMajor ? errorPeriod : errorPeriod + 1;
	// Coordinates wrap at eleven signed bits. Only a segment that stays inside
	// that range can be cut to the drawing area before it is walked.
	const minY = y0 < y1 ? y0 : y1;
	const maxY = y0 > y1 ? y0 : y1;
	const wraps = x0 < -1024 || x1 > 1023 || minY < -1024 || maxY > 1023;
	let firstStep = 0;
	let lastStep = steps;
	if (!wraps) {
		const before = xMajor ? areaLeft - x0 : (yDirection > 0 ? areaTop - y0 : y0 - (areaBottom - 1));
		const through = xMajor ? areaRight - 1 - x0 : (yDirection > 0 ? areaBottom - 1 - y0 : y0 - areaTop);
		if (before > firstStep) firstStep = before;
		if (through < lastStep) lastStep = through;
		if (firstStep > lastStep) return;
	}
	if (wraps) {
		software.textureCache.invalidate(areaLeft, areaTop, areaRight, areaBottom, vramYAddressExtensionWord);
	} else {
		const left = Math.max(x0, areaLeft);
		const top = Math.max(minY, areaTop);
		const right = Math.min(x1 + 1, areaRight);
		const bottom = Math.min(maxY + 1, areaBottom);
		if (left >= right || top >= bottom) return;
		software.textureCache.invalidate(left, top, right, bottom, vramYAddressExtensionWord);
	}
	let x = x0;
	let y = y0;
	let error = steps;
	if (firstStep !== 0) {
		const total = steps + firstStep * errorStep;
		let crossings = integerDivide(total, errorPeriod);
		error = total - crossings * errorPeriod;
		if (!xMajor && error === 0) {
			crossings -= 1;
			error = errorPeriod;
		}
		if (xMajor) {
			x += firstStep;
			y += yDirection * crossings;
		} else {
			y += yDirection * firstStep;
			x += crossings;
		}
	}
	const majorXStep = xMajor ? 1 : 0;
	const majorYStep = xMajor ? 0 : yDirection;
	const minorXStep = xMajor ? 0 : 1;
	const minorYStep = xMajor ? yDirection : 0;
	const r0 = colorR8(color0);
	const g0 = colorG8(color0);
	const b0 = colorB8(color0);
	const plain = color0 === color1 && !ditherEnabled && !blendEnabled && !checkMaskBit;
	let rStep = 0;
	let gStep = 0;
	let bStep = 0;
	if (!plain && steps !== 0) {
		rStep = lineDivideFixedRgbDelta(colorR8(color1), r0, steps);
		gStep = lineDivideFixedRgbDelta(colorG8(color1), g0, steps);
		bStep = lineDivideFixedRgbDelta(colorB8(color1), b0, steps);
	}
	let currentR = lineMakeFixedRgb(r0) + firstStep * rStep;
	let currentG = lineMakeFixedRgb(g0) + firstStep * gStep;
	let currentB = lineMakeFixedRgb(b0) + firstStep * bStep;
	const plainWord = (r0 >>> 3) | ((g0 >>> 3) << 5) | ((b0 >>> 3) << 10) | (setMaskBit ? 0x8000 : 0);
	const vram = software.vram;
	for (let step = firstStep; step <= lastStep; step += 1) {
		const pixelX = wraps ? gxGpuSigned11(x) : x;
		const pixelY = wraps ? gxGpuSigned11(y) : y;
		if (pixelX >= areaLeft && pixelY >= areaTop && pixelX < areaRight && pixelY < areaBottom && (pixelY & 1) !== skippedLineParity) {
			if (plain) {
				vram[gxGpuSoftwareVramIndex(software, pixelX, pixelY)] = plainWord;
			} else {
				gxGpuSoftwareWriteRenderVramPixel(software,
					pixelX,
					pixelY,
					lineFixedRgbToByte(currentR),
					lineFixedRgbToByte(currentG),
					lineFixedRgbToByte(currentB),
					ditherEnabled,
					blendEnabled,
					blendMode,
					checkMaskBit,
					setMaskBit,
				);
			}
		}
		x += majorXStep;
		y += majorYStep;
		error += errorStep;
		if (error >= errorLimit) {
			error -= errorPeriod;
			x += minorXStep;
			y += minorYStep;
		}
		currentR += rStep;
		currentG += gStep;
		currentB += bStep;
	}
}
