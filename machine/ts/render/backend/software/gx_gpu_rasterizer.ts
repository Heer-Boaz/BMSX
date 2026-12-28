import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import {
	GX_GPU_TEXTURE_MODE_DIRECT16,
	gxGpuDrawingAreaBottomExclusive,
	gxGpuDrawingAreaLeft,
	gxGpuDrawingAreaRightExclusive,
	gxGpuDrawingAreaTop,
	gxGpuSigned11,
} from 'bmsx-spec/gx/gp0';
import { type GxGpuCommandBufferView } from '../../../machine/devices/gx/gpu_command_buffer';
import {
	GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE,
	gxGpuCommandRawTextureEnabled,
	gxGpuCommandSemiTransparencyEnabled,
	gxGpuDrawModeDitherEnabled,
	gxGpuDrawModeTextureMode,
	gxGpuDrawModeTextureRectangleXFlip,
	gxGpuDrawModeTextureRectangleYFlip,
	gxGpuDrawModeTransparencyMode,
	gxGpuMaskBitCheckBeforeDraw,
	gxGpuMaskBitSetWhileDrawing,
	gxGpuSegmentExceedsPrimitiveSize,
	gxGpuTextureU,
	gxGpuTextureV,
} from '../gx_gpu_render_rules';
import {
	gxGpuSoftwareDitherOffset,
	gxGpuSoftwareVramIndex,
	gxGpuSoftwareTextureModulationChannel5,
	gxGpuSoftwareWriteRenderVramPixel5,
	gxGpuSoftwareWriteRenderVramPixel,
} from './gx_gpu_vram';
import type { GxGpuSoftwareState } from './gx_gpu_state';
import { gxGpuSoftwareTextureOffset, type GxGpuSoftwareTextureCache } from './gx_gpu_texture_cache';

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

// Direct colors address VRAM words. Indexed textures address byte tiles in
// the active page. Window OR bits have already been folded into the bases.
function sampleGxGpuSoftwareTexture(texture: GxGpuSoftwareTextureCache, mode: number, u: number, v: number): number {
	u &= texture.andX;
	v &= texture.andY;
	if (mode >= GX_GPU_TEXTURE_MODE_DIRECT16) {
		return texture.direct[texture.directBase + v * texture.directStride + ((texture.directX + u) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1))];
	}
	return texture.clut[texture.clutBase + texture.indices[texture.indicesBase + gxGpuSoftwareTextureOffset(u, v)]];
}

function writeGxGpuSoftwareTexturedPixel(
	software: GxGpuSoftwareState,
	x: number,
	y: number,
	colorR: number,
	colorG: number,
	colorB: number,
	sampleWord: number,
	ditherEnabled: boolean,
	rawTextureEnabled: boolean,
	semiTransparencyEnabled: boolean,
	blendMode: number,
	checkMaskBit: boolean,
	setMaskBit: boolean,
): void {
	if (sampleWord === 0) {
		return;
	}
	let r5 = sampleWord & 0x1f;
	let g5 = (sampleWord >>> 5) & 0x1f;
	let b5 = (sampleWord >>> 10) & 0x1f;
	if (!rawTextureEnabled) {
		const ditherOffset = ditherEnabled ? gxGpuSoftwareDitherOffset(x, y) : 0;
		r5 = gxGpuSoftwareTextureModulationChannel5(r5, colorR, ditherOffset);
		g5 = gxGpuSoftwareTextureModulationChannel5(g5, colorG, ditherOffset);
		b5 = gxGpuSoftwareTextureModulationChannel5(b5, colorB, ditherOffset);
	}
	const sampleMaskBit = sampleWord & 0x8000;
	const blendEnabled = semiTransparencyEnabled && sampleMaskBit !== 0;
	gxGpuSoftwareWriteRenderVramPixel5(software, x, y, r5, g5, b5, blendEnabled, blendMode, checkMaskBit, setMaskBit, sampleMaskBit);
}

export function drawGxGpuSoftwareRectangle(software: GxGpuSoftwareState, commandBuffer: GxGpuCommandBufferView, commandIndex: number, x0: number, y0: number, width: number, height: number, colorWord: number): void {
	const topLeftWord = commandBuffer.commandDrawingAreaTopLeftWord[commandIndex];
	const bottomRightWord = commandBuffer.commandDrawingAreaBottomRightWord[commandIndex];
	const vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const areaLeft = gxGpuDrawingAreaLeft(topLeftWord, bottomRightWord);
	const areaTop = gxGpuDrawingAreaTop(topLeftWord, bottomRightWord, vramYAddressExtensionWord);
	const areaRight = gxGpuDrawingAreaRightExclusive(topLeftWord, bottomRightWord);
	const areaBottom = gxGpuDrawingAreaBottomExclusive(topLeftWord, bottomRightWord, vramYAddressExtensionWord);
	const left = x0 > areaLeft ? x0 : areaLeft;
	const top = y0 > areaTop ? y0 : areaTop;
	const rectangleRight = x0 + width;
	const rectangleBottom = y0 + height;
	const right = rectangleRight < areaRight ? rectangleRight : areaRight;
	const bottom = rectangleBottom < areaBottom ? rectangleBottom : areaBottom;
	if (left >= right || top >= bottom) return;
	software.textureCache.invalidate(left, top, right, bottom, vramYAddressExtensionWord);
	const opcode = commandBuffer.commandOpcode[commandIndex];
	const drawModeWord = commandBuffer.commandDrawModeWord[commandIndex];
	const blendEnabled = gxGpuCommandSemiTransparencyEnabled(opcode);
	const blendMode = gxGpuDrawModeTransparencyMode(drawModeWord);
	const maskBitModeWord = commandBuffer.commandMaskBitModeWord[commandIndex];
	const checkMaskBit = gxGpuMaskBitCheckBeforeDraw(maskBitModeWord);
	const setMaskBit = gxGpuMaskBitSetWhileDrawing(maskBitModeWord);
	const skippedLineParity = commandBuffer.commandSkippedLineParity[commandIndex];
	const r8 = colorR8(colorWord);
	const g8 = colorG8(colorWord);
	const b8 = colorB8(colorWord);
	if (!blendEnabled && !checkMaskBit) {
		// An opaque rectangle writes one word. The drawing area keeps x inside a row.
		const word = (r8 >>> 3) | ((g8 >>> 3) << 5) | ((b8 >>> 3) << 10) | (setMaskBit ? 0x8000 : 0);
		for (let y = top; y < bottom; y += 1) {
			if ((y & 1) === skippedLineParity) {
				continue;
			}
			const target = gxGpuSoftwareVramIndex(software, 0, y);
			software.vram.fill(word, target + left, target + right);
		}
		return;
	}
	for (let y = top; y < bottom; y += 1) {
		if ((y & 1) === skippedLineParity) {
			continue;
		}
		for (let x = left; x < right; x += 1) {
			gxGpuSoftwareWriteRenderVramPixel(software, x, y, r8, g8, b8, false, blendEnabled, blendMode, checkMaskBit, setMaskBit);
		}
	}
}

export function drawGxGpuSoftwareTexturedRectangle(software: GxGpuSoftwareState, commandBuffer: GxGpuCommandBufferView, commandIndex: number, x0: number, y0: number, width: number, height: number, colorWord: number, textureWord: number): void {
	const topLeftWord = commandBuffer.commandDrawingAreaTopLeftWord[commandIndex];
	const bottomRightWord = commandBuffer.commandDrawingAreaBottomRightWord[commandIndex];
	const vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const areaLeft = gxGpuDrawingAreaLeft(topLeftWord, bottomRightWord);
	const areaTop = gxGpuDrawingAreaTop(topLeftWord, bottomRightWord, vramYAddressExtensionWord);
	const areaRight = gxGpuDrawingAreaRightExclusive(topLeftWord, bottomRightWord);
	const areaBottom = gxGpuDrawingAreaBottomExclusive(topLeftWord, bottomRightWord, vramYAddressExtensionWord);
	const left = x0 > areaLeft ? x0 : areaLeft;
	const top = y0 > areaTop ? y0 : areaTop;
	const rectangleRight = x0 + width;
	const rectangleBottom = y0 + height;
	const right = rectangleRight < areaRight ? rectangleRight : areaRight;
	const bottom = rectangleBottom < areaBottom ? rectangleBottom : areaBottom;
	if (left >= right || top >= bottom) return;
	const drawModeWord = commandBuffer.commandDrawModeWord[commandIndex];
	const xFlip = gxGpuDrawModeTextureRectangleXFlip(drawModeWord);
	const yFlip = gxGpuDrawModeTextureRectangleYFlip(drawModeWord);
	const baseU = gxGpuTextureU(textureWord);
	const baseV = gxGpuTextureV(textureWord);
	const opcode = commandBuffer.commandOpcode[commandIndex];
	const textureWindowWord = commandBuffer.commandTextureWindowWord[commandIndex];
	const textureMode = gxGpuDrawModeTextureMode(drawModeWord);
	const rawTextureEnabled = gxGpuCommandRawTextureEnabled(opcode);
	const semiTransparencyEnabled = gxGpuCommandSemiTransparencyEnabled(opcode);
	const blendMode = gxGpuDrawModeTransparencyMode(drawModeWord);
	const maskBitModeWord = commandBuffer.commandMaskBitModeWord[commandIndex];
	const checkMaskBit = gxGpuMaskBitCheckBeforeDraw(maskBitModeWord);
	const setMaskBit = gxGpuMaskBitSetWhileDrawing(maskBitModeWord);
	const skippedLineParity = commandBuffer.commandSkippedLineParity[commandIndex];
	const r8 = colorR8(colorWord);
	const g8 = colorG8(colorWord);
	const b8 = colorB8(colorWord);
	const uStep = xFlip ? -1 : 1;
	const vStep = yFlip ? -1 : 1;
	const firstU = baseU + ((left - x0) * uStep);
	let v = baseV + ((top - y0) * vStep);
	const texture = software.textureCache;
	texture.select(software, drawModeWord, textureWord, textureWindowWord, vramYAddressExtensionWord);
	texture.latch(software, left, top, right, bottom, vramYAddressExtensionWord,
		firstU * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE, v * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE,
		uStep * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE, 0, 0, vStep * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE);
	if (rawTextureEnabled && !semiTransparencyEnabled && !checkMaskBit) {
		const vram = software.vram;
		const setBit = setMaskBit ? 0x8000 : 0;
		const xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1;
		for (let y = top; y < bottom; y += 1, v += vStep) {
			if ((y & 1) === skippedLineParity) continue;
			const target = gxGpuSoftwareVramIndex(software, 0, y);
			let u = firstU;
			if (textureMode >= GX_GPU_TEXTURE_MODE_DIRECT16) {
				const row = texture.directBase + (v & texture.andY) * texture.directStride;
				for (let x = left; x < right; x += 1, u += uStep) {
					const sampleWord = texture.direct[row + ((texture.directX + (u & texture.andX)) & xMask)];
					if (sampleWord !== 0) vram[target + x] = sampleWord | setBit;
				}
			} else {
				const row = texture.indicesBase + gxGpuSoftwareTextureOffset(0, v & texture.andY);
				for (let x = left; x < right; x += 1, u += uStep) {
					const index = texture.indices[row + gxGpuSoftwareTextureOffset(u & texture.andX, 0)];
					const sampleWord = texture.clut[texture.clutBase + index];
					if (sampleWord !== 0) vram[target + x] = sampleWord | setBit;
				}
			}
		}
		return;
	}
	for (let y = top; y < bottom; y += 1, v += vStep) {
		if ((y & 1) === skippedLineParity) continue;
		let u = firstU;
		for (let x = left; x < right; x += 1, u += uStep) {
			const sampleWord = sampleGxGpuSoftwareTexture(texture, textureMode, u, v);
			writeGxGpuSoftwareTexturedPixel(software,
				x,
				y,
				r8,
				g8,
				b8,
				sampleWord,
				false,
				rawTextureEnabled,
				semiTransparencyEnabled,
				blendMode,
				checkMaskBit,
				setMaskBit,
			);
		}
	}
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
