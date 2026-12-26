import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import {
	GX_GPU_TEXTURE_MODE_PALETTE4,
	GX_GPU_TEXTURE_MODE_PALETTE8,
	gxGpuDrawingAreaBottomExclusive,
	gxGpuDrawingAreaLeft,
	gxGpuDrawingAreaRightExclusive,
	gxGpuDrawingAreaTop,
	gxGpuSigned11,
} from 'bmsx-spec/gx/gp0';
import { type GxGpuCommandBufferView } from '../../../machine/devices/gx/gpu_command_buffer';
import {
	GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS,
	GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE,
	gxGpuTextureAxisBounds,
	GX_GPU_TRIANGLE_COLOR_COMPONENTS,
	GX_GPU_TRIANGLE_UV_COMPONENTS,
	gxGpuCommandRawTextureEnabled,
	gxGpuCommandSemiTransparencyEnabled,
	gxGpuDitherShift,
	gxGpuDrawModeDitherEnabled,
	gxGpuDrawModeTextureMode,
	gxGpuDrawModeTexturePageBaseX,
	gxGpuDrawModeTexturePageBaseY,
	gxGpuDrawModeTextureRectangleXFlip,
	gxGpuDrawModeTextureRectangleYFlip,
	gxGpuDrawModeTransparencyMode,
	gxGpuMaskBitCheckBeforeDraw,
	gxGpuMaskBitSetWhileDrawing,
	gxGpuSegmentExceedsPrimitiveSize,
	gxGpuTextureClutBaseX,
	gxGpuTextureClutBaseY,
	gxGpuTextureU,
	gxGpuTextureV,
	gxGpuTextureWindowAndX,
	gxGpuTextureWindowAndY,
	gxGpuTextureWindowOrX,
	gxGpuTextureWindowOrY,
	gxGpuTriangleEdgeCoverageMinimum,
	gxGpuTriangleExceedsPrimitiveSize,
	gxGpuTriangleRasterShift,
	gxGpuTriangleAttributePlane,
	gxGpuVramLogicalAreaOverlapsBounds,
} from '../gx_gpu_render_rules';
import {
	gxGpuSoftwareDitherOffset,
	gxGpuSoftwareVramIndex,
	gxGpuSoftwareTextureModulationChannel5,
	gxGpuSoftwareWriteRenderVramPixel5,
	gxGpuSoftwareWriteRenderVramPixel,
} from './gx_gpu_vram';
import type { GxGpuSoftwareState } from './gx_gpu_state';

function integerDivide(numerator: number, denominator: number): number {
	return (numerator - (numerator % denominator)) / denominator;
}

function edgeValue(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
	return (cx - ax) * (by - ay) - (cy - ay) * (bx - ax);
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

function textureWindowCoord(coord: number, andMask: number, orMask: number): number {
	return (coord & andMask) | orMask;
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

// As in fast GPU renderers, latch source reads at the primitive boundary;
// this is an approximation, not a model of the PSX texture cache.
// Reuse snapshot storage; disjoint sources stay in live VRAM without copying.
function latchGxGpuSoftwareTextureReads(software: GxGpuSoftwareState,
	pageX: number, pageY: number, textureMode: number, clutBaseX: number, clutBaseY: number,
	left: number, top: number, right: number, bottom: number, vramYAddressExtensionWord: number,
	rowU: number, rowV: number, uStepX: number, uStepY: number, vStepX: number, vStepY: number,
	andX: number, orX: number, andY: number, orY: number): number {
	const rowMask = software.vramWordMask >>> 10;
	const shift = textureMode === GX_GPU_TEXTURE_MODE_PALETTE4 ? 2 : textureMode === GX_GPU_TEXTURE_MODE_PALETTE8 ? 1 : 0;
	const pageWidth = 256 >>> shift;
	let latched = 0;
	if (gxGpuVramLogicalAreaOverlapsBounds(pageX, pageY, pageWidth, 256, left, top, right, bottom, vramYAddressExtensionWord, rowMask)) {
		const bounds = software.textureBoundsScratch;
		gxGpuTextureAxisBounds(bounds, 0, rowU, uStepX, uStepY, right - left, bottom - top, andX, orX);
		gxGpuTextureAxisBounds(bounds, 2, rowV, vStepX, vStepY, right - left, bottom - top, andY, orY);
		const sourceX = pageX + (bounds[0] >>> shift);
		const sourceY = pageY + bounds[2];
		const sourceWidth = ((bounds[1] - 1) >>> shift) + 1 - (bounds[0] >>> shift);
		const sourceHeight = bounds[3] - bounds[2];
		if (gxGpuVramLogicalAreaOverlapsBounds(sourceX, sourceY, sourceWidth, sourceHeight, left, top, right, bottom, vramYAddressExtensionWord, rowMask)) {
			for (let y = 0; y < sourceHeight; ++y) {
				for (let x = 0; x < sourceWidth; ++x) {
					const index = gxGpuSoftwareVramIndex(software, sourceX + x, sourceY + y);
					software.textureLatchScratch[index] = software.vram[index];
				}
			}
			latched |= 1;
		}
	}
	const clutWidth = textureMode === GX_GPU_TEXTURE_MODE_PALETTE4 ? 16 : textureMode === GX_GPU_TEXTURE_MODE_PALETTE8 ? 256 : 0;
	if (clutWidth !== 0 && gxGpuVramLogicalAreaOverlapsBounds(clutBaseX, clutBaseY, clutWidth, 1, left, top, right, bottom, vramYAddressExtensionWord, rowMask)) {
		for (let x = 0; x < clutWidth; ++x) {
			const index = gxGpuSoftwareVramIndex(software, clutBaseX + x, clutBaseY);
			software.textureLatchScratch[index] = software.vram[index];
		}
		latched |= 2;
	}
	return latched;
}

// Row origins already include VRAM Y wrapping. X wraps within each row,
// independently for the packed texels and the CLUT.
function sampleGxGpuSoftwareTextureRow(
	textureWords: Uint16Array, row: number, clutWords: Uint16Array, clutRow: number,
	pageX: number, clutBaseX: number, textureMode: number, u: number,
): number {
	const xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1;
	if (textureMode === GX_GPU_TEXTURE_MODE_PALETTE4) {
		const packed = textureWords[row + ((pageX + (u >>> 2)) & xMask)];
		return clutWords[clutRow + ((clutBaseX + ((packed >>> ((u & 3) * 4)) & 15)) & xMask)];
	}
	if (textureMode === GX_GPU_TEXTURE_MODE_PALETTE8) {
		const packed = textureWords[row + ((pageX + (u >>> 1)) & xMask)];
		return clutWords[clutRow + ((clutBaseX + ((packed >>> ((u & 1) * 8)) & 255)) & xMask)];
	}
	return textureWords[row + ((pageX + u) & xMask)];
}

function writeGxGpuSoftwareTexturedPixel(
	software: GxGpuSoftwareState,
	x: number,
	y: number,
	colorR: number,
	colorG: number,
	colorB: number,
	sampleWord: number,
	ditherOffset: number,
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
			gxGpuSoftwareWriteRenderVramPixel(software, x, y, r8, g8, b8, 0, blendEnabled, blendMode, checkMaskBit, setMaskBit);
		}
	}
}

export function drawGxGpuSoftwareTriangle(software: GxGpuSoftwareState,
	commandBuffer: GxGpuCommandBufferView,
	commandIndex: number,
	x0: number,
	y0: number,
	color0: number,
	x1: number,
	y1: number,
	color1: number,
	x2: number,
	y2: number,
	color2: number,
	ditherEnabled: boolean,
): void {
	if (gxGpuTriangleExceedsPrimitiveSize(x0, y0, x1, y1, x2, y2)) {
		return;
	}
	const xShift = gxGpuTriangleRasterShift(x0, x1, x2);
	const yShift = gxGpuTriangleRasterShift(y0, y1, y2);
	x0 += xShift;
	y0 += yShift;
	x1 += xShift;
	y1 += yShift;
	x2 += xShift;
	y2 += yShift;
	let area = edgeValue(x0, y0, x1, y1, x2, y2);
	if (area === 0) {
		return;
	}
	const topLeftWord = commandBuffer.commandDrawingAreaTopLeftWord[commandIndex];
	const bottomRightWord = commandBuffer.commandDrawingAreaBottomRightWord[commandIndex];
	const vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const areaLeft = gxGpuDrawingAreaLeft(topLeftWord, bottomRightWord);
	const areaTop = gxGpuDrawingAreaTop(topLeftWord, bottomRightWord, vramYAddressExtensionWord);
	const areaRight = gxGpuDrawingAreaRightExclusive(topLeftWord, bottomRightWord);
	const areaBottom = gxGpuDrawingAreaBottomExclusive(topLeftWord, bottomRightWord, vramYAddressExtensionWord);
	const min12x = x1 < x2 ? x1 : x2;
	const max12x = x1 > x2 ? x1 : x2;
	const min12y = y1 < y2 ? y1 : y2;
	const max12y = y1 > y2 ? y1 : y2;
	let left = x0 < min12x ? x0 : min12x;
	let rightExclusive = x0 > max12x ? x0 : max12x;
	let top = y0 < min12y ? y0 : min12y;
	let bottomExclusive = y0 > max12y ? y0 : max12y;
	left = left > areaLeft ? left : areaLeft;
	top = top > areaTop ? top : areaTop;
	rightExclusive = rightExclusive < areaRight ? rightExclusive : areaRight;
	bottomExclusive = bottomExclusive < areaBottom ? bottomExclusive : areaBottom;
	const flip = area < 0;
	if (flip) {
		area = -area;
	}
	const r0 = colorR8(color0);
	const g0 = colorG8(color0);
	const b0 = colorB8(color0);
	const r1 = colorR8(color1);
	const g1 = colorG8(color1);
	const b1 = colorB8(color1);
	const r2 = colorR8(color2);
	const g2 = colorG8(color2);
	const b2 = colorB8(color2);
	const sameColor = color0 === color1 && color0 === color2;
	const opcode = commandBuffer.commandOpcode[commandIndex];
	const drawModeWord = commandBuffer.commandDrawModeWord[commandIndex];
	const blendEnabled = gxGpuCommandSemiTransparencyEnabled(opcode);
	const blendMode = gxGpuDrawModeTransparencyMode(drawModeWord);
	const maskBitModeWord = commandBuffer.commandMaskBitModeWord[commandIndex];
	const checkMaskBit = gxGpuMaskBitCheckBeforeDraw(maskBitModeWord);
	const setMaskBit = gxGpuMaskBitSetWhileDrawing(maskBitModeWord);
	const skippedLineParity = commandBuffer.commandSkippedLineParity[commandIndex];
	const ditherShift = gxGpuDitherShift(commandBuffer.commandDitherPhase[commandIndex]);
	const edgeSign = flip ? -1 : 1;
	const edge0StepX = (y2 - y1) * edgeSign;
	const edge1StepX = (y0 - y2) * edgeSign;
	const edge2StepX = (y1 - y0) * edgeSign;
	const edge0StepY = -(x2 - x1) * edgeSign;
	const edge1StepY = -(x0 - x2) * edgeSign;
	const edge2StepY = -(x1 - x0) * edgeSign;
	let rowW0 = edgeValue(x1, y1, x2, y2, left, top) * edgeSign;
	let rowW1 = edgeValue(x2, y2, x0, y0, left, top) * edgeSign;
	let rowW2 = edgeValue(x0, y0, x1, y1, left, top) * edgeSign;
	let rStepX = 0;
	let gStepX = 0;
	let bStepX = 0;
	let rStepY = 0;
	let gStepY = 0;
	let bStepY = 0;
	let rowR = 0;
	let rowG = 0;
	let rowB = 0;
	const triangleColorPlaneScratch = software.triangleColorPlaneScratch;
	const triangleEdge0 = software.triangleEdge0;
	const triangleEdge1 = software.triangleEdge1;
	const triangleEdge2 = software.triangleEdge2;
	const triangleSpanBounds = software.triangleSpanBounds;
	// An opaque pixel without dithering is one word. The drawing area keeps x inside a row.
	const direct = !blendEnabled && !checkMaskBit && !ditherEnabled;
	const vram = software.vram;
	const setBit = setMaskBit ? 0x8000 : 0;
	const word0 = (r0 >>> 3) | ((g0 >>> 3) << 5) | ((b0 >>> 3) << 10) | setBit;
	if (!sameColor) {
		triangleColorPlaneScratch[0] = r0;
		triangleColorPlaneScratch[1] = g0;
		triangleColorPlaneScratch[2] = b0;
		triangleColorPlaneScratch[3] = r1;
		triangleColorPlaneScratch[4] = g1;
		triangleColorPlaneScratch[5] = b1;
		triangleColorPlaneScratch[6] = r2;
		triangleColorPlaneScratch[7] = g2;
		triangleColorPlaneScratch[8] = b2;
		const determinant = -area * edgeSign;
		gxGpuTriangleAttributePlane(triangleColorPlaneScratch, 0, GX_GPU_TRIANGLE_COLOR_COMPONENTS, determinant, x0, y0, x1, y1, x2, y2);
		rStepX = triangleColorPlaneScratch[3];
		gStepX = triangleColorPlaneScratch[4];
		bStepX = triangleColorPlaneScratch[5];
		rStepY = triangleColorPlaneScratch[6];
		gStepY = triangleColorPlaneScratch[7];
		bStepY = triangleColorPlaneScratch[8];
		rowR = triangleColorPlaneScratch[0] + (left * rStepX) + (top * rStepY);
		rowG = triangleColorPlaneScratch[1] + (left * gStepX) + (top * gStepY);
		rowB = triangleColorPlaneScratch[2] + (left * bStepX) + (top * bStepY);
	}
	rowW0 -= gxGpuTriangleEdgeCoverageMinimum(edge0StepX, edge0StepY);
	rowW1 -= gxGpuTriangleEdgeCoverageMinimum(edge1StepX, edge1StepY);
	rowW2 -= gxGpuTriangleEdgeCoverageMinimum(edge2StepX, edge2StepY);
	triangleEdge0.initialize(rowW0, edge0StepX, edge0StepY);
	triangleEdge1.initialize(rowW1, edge1StepX, edge1StepY);
	triangleEdge2.initialize(rowW2, edge2StepX, edge2StepY);
	for (let y = top; y < bottomExclusive; y += 1) {
		if ((y & 1) !== skippedLineParity) {
			triangleSpanBounds[0] = 0;
			triangleSpanBounds[1] = rightExclusive - left - 1;
			if (triangleEdge0.intersect(triangleSpanBounds)
				&& triangleEdge1.intersect(triangleSpanBounds)
				&& triangleEdge2.intersect(triangleSpanBounds)) {
				const firstOffset = triangleSpanBounds[0];
				let rFixed = rowR + (firstOffset * rStepX);
				let gFixed = rowG + (firstOffset * gStepX);
				let bFixed = rowB + (firstOffset * bStepX);
				const spanEnd = left + triangleSpanBounds[1];
				if (!direct) {
					for (let x = left + firstOffset; x <= spanEnd; x += 1) {
						const r8 = sameColor ? r0 : (rFixed >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS) & 0xff;
						const g8 = sameColor ? g0 : (gFixed >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS) & 0xff;
						const b8 = sameColor ? b0 : (bFixed >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS) & 0xff;
						gxGpuSoftwareWriteRenderVramPixel(software, x, y, r8, g8, b8, ditherEnabled ? gxGpuSoftwareDitherOffset(ditherShift, x, y) : 0, blendEnabled, blendMode, checkMaskBit, setMaskBit);
						if (!sameColor) {
							rFixed += rStepX;
							gFixed += gStepX;
							bFixed += bStepX;
						}
					}
				} else if (sameColor) {
					const target = gxGpuSoftwareVramIndex(software, 0, y);
					vram.fill(word0, target + left + firstOffset, target + spanEnd + 1);
				} else {
					const target = gxGpuSoftwareVramIndex(software, 0, y);
					for (let x = left + firstOffset; x <= spanEnd; x += 1) {
						vram[target + x] = (((rFixed >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS) & 0xff) >>> 3)
							| ((((gFixed >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS) & 0xff) >>> 3) << 5)
							| ((((bFixed >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS) & 0xff) >>> 3) << 10) | setBit;
						rFixed += rStepX;
						gFixed += gStepX;
						bFixed += bStepX;
					}
				}
			}
		}
		triangleEdge0.advance();
		triangleEdge1.advance();
		triangleEdge2.advance();
		if (!sameColor) {
			rowR += rStepY;
			rowG += gStepY;
			rowB += bStepY;
		}
	}
}

export function drawGxGpuSoftwareTexturedTriangle(software: GxGpuSoftwareState,
	commandBuffer: GxGpuCommandBufferView,
	commandIndex: number,
	x0: number,
	y0: number,
	color0: number,
	u0: number,
	v0: number,
	x1: number,
	y1: number,
	color1: number,
	u1: number,
	v1: number,
	x2: number,
	y2: number,
	color2: number,
	u2: number,
	v2: number,
	ditherEnabled: boolean,
): void {
	if (gxGpuTriangleExceedsPrimitiveSize(x0, y0, x1, y1, x2, y2)) {
		return;
	}
	const xShift = gxGpuTriangleRasterShift(x0, x1, x2);
	const yShift = gxGpuTriangleRasterShift(y0, y1, y2);
	x0 += xShift;
	y0 += yShift;
	x1 += xShift;
	y1 += yShift;
	x2 += xShift;
	y2 += yShift;
	let area = edgeValue(x0, y0, x1, y1, x2, y2);
	if (area === 0) {
		return;
	}
	const topLeftWord = commandBuffer.commandDrawingAreaTopLeftWord[commandIndex];
	const bottomRightWord = commandBuffer.commandDrawingAreaBottomRightWord[commandIndex];
	const vramYAddressExtensionWord = commandBuffer.commandVramYAddressExtensionWord[commandIndex];
	const areaLeft = gxGpuDrawingAreaLeft(topLeftWord, bottomRightWord);
	const areaTop = gxGpuDrawingAreaTop(topLeftWord, bottomRightWord, vramYAddressExtensionWord);
	const areaRight = gxGpuDrawingAreaRightExclusive(topLeftWord, bottomRightWord);
	const areaBottom = gxGpuDrawingAreaBottomExclusive(topLeftWord, bottomRightWord, vramYAddressExtensionWord);
	const min12x = x1 < x2 ? x1 : x2;
	const max12x = x1 > x2 ? x1 : x2;
	const min12y = y1 < y2 ? y1 : y2;
	const max12y = y1 > y2 ? y1 : y2;
	let left = x0 < min12x ? x0 : min12x;
	let rightExclusive = x0 > max12x ? x0 : max12x;
	let top = y0 < min12y ? y0 : min12y;
	let bottomExclusive = y0 > max12y ? y0 : max12y;
	left = left > areaLeft ? left : areaLeft;
	top = top > areaTop ? top : areaTop;
	rightExclusive = rightExclusive < areaRight ? rightExclusive : areaRight;
	bottomExclusive = bottomExclusive < areaBottom ? bottomExclusive : areaBottom;
	const flip = area < 0;
	if (flip) {
		area = -area;
	}
	const r0 = colorR8(color0);
	const g0 = colorG8(color0);
	const b0 = colorB8(color0);
	const r1 = colorR8(color1);
	const g1 = colorG8(color1);
	const b1 = colorB8(color1);
	const r2 = colorR8(color2);
	const g2 = colorG8(color2);
	const b2 = colorB8(color2);
	const sameColor = color0 === color1 && color0 === color2;
	const opcode = commandBuffer.commandOpcode[commandIndex];
	const drawModeWord = commandBuffer.commandDrawModeWord[commandIndex];
	const textureWindowWord = commandBuffer.commandTextureWindowWord[commandIndex];
	const textureWord0 = commandBuffer.words[commandBuffer.commandWordStart[commandIndex] + 2];
	const pageX = gxGpuDrawModeTexturePageBaseX(drawModeWord);
	const pageY = gxGpuDrawModeTexturePageBaseY(drawModeWord, vramYAddressExtensionWord);
	const textureMode = gxGpuDrawModeTextureMode(drawModeWord);
	const textureWindowAndX = gxGpuTextureWindowAndX(textureWindowWord);
	const textureWindowAndY = gxGpuTextureWindowAndY(textureWindowWord);
	const textureWindowOrX = gxGpuTextureWindowOrX(textureWindowWord);
	const textureWindowOrY = gxGpuTextureWindowOrY(textureWindowWord);
	const clutBaseX = gxGpuTextureClutBaseX(textureWord0);
	const clutBaseY = gxGpuTextureClutBaseY(textureWord0, vramYAddressExtensionWord);
	const rawTextureEnabled = gxGpuCommandRawTextureEnabled(opcode);
	const interpolatesColor = !sameColor && !rawTextureEnabled;
	const semiTransparencyEnabled = gxGpuCommandSemiTransparencyEnabled(opcode);
	const blendMode = gxGpuDrawModeTransparencyMode(drawModeWord);
	const maskBitModeWord = commandBuffer.commandMaskBitModeWord[commandIndex];
	const checkMaskBit = gxGpuMaskBitCheckBeforeDraw(maskBitModeWord);
	const setMaskBit = gxGpuMaskBitSetWhileDrawing(maskBitModeWord);
	const skippedLineParity = commandBuffer.commandSkippedLineParity[commandIndex];
	const ditherShift = gxGpuDitherShift(commandBuffer.commandDitherPhase[commandIndex]);
	const edgeSign = flip ? -1 : 1;
	const edge0StepX = (y2 - y1) * edgeSign;
	const edge1StepX = (y0 - y2) * edgeSign;
	const edge2StepX = (y1 - y0) * edgeSign;
	const edge0StepY = -(x2 - x1) * edgeSign;
	const edge1StepY = -(x0 - x2) * edgeSign;
	const edge2StepY = -(x1 - x0) * edgeSign;
	let rowW0 = edgeValue(x1, y1, x2, y2, left, top) * edgeSign;
	let rowW1 = edgeValue(x2, y2, x0, y0, left, top) * edgeSign;
	let rowW2 = edgeValue(x0, y0, x1, y1, left, top) * edgeSign;
	let rStepX = 0;
	let gStepX = 0;
	let bStepX = 0;
	let rStepY = 0;
	let gStepY = 0;
	let bStepY = 0;
	let rowR = 0;
	let rowG = 0;
	let rowB = 0;
	const triangleColorPlaneScratch = software.triangleColorPlaneScratch;
	const triangleUvPlaneScratch = software.triangleUvPlaneScratch;
	const triangleEdge0 = software.triangleEdge0;
	const triangleEdge1 = software.triangleEdge1;
	const triangleEdge2 = software.triangleEdge2;
	const triangleSpanBounds = software.triangleSpanBounds;
	const determinant = -area * edgeSign;
	if (interpolatesColor) {
		triangleColorPlaneScratch[0] = r0;
		triangleColorPlaneScratch[1] = g0;
		triangleColorPlaneScratch[2] = b0;
		triangleColorPlaneScratch[3] = r1;
		triangleColorPlaneScratch[4] = g1;
		triangleColorPlaneScratch[5] = b1;
		triangleColorPlaneScratch[6] = r2;
		triangleColorPlaneScratch[7] = g2;
		triangleColorPlaneScratch[8] = b2;
		gxGpuTriangleAttributePlane(triangleColorPlaneScratch, 0, GX_GPU_TRIANGLE_COLOR_COMPONENTS, determinant, x0, y0, x1, y1, x2, y2);
		rStepX = triangleColorPlaneScratch[3];
		gStepX = triangleColorPlaneScratch[4];
		bStepX = triangleColorPlaneScratch[5];
		rStepY = triangleColorPlaneScratch[6];
		gStepY = triangleColorPlaneScratch[7];
		bStepY = triangleColorPlaneScratch[8];
		rowR = triangleColorPlaneScratch[0] + (left * rStepX) + (top * rStepY);
		rowG = triangleColorPlaneScratch[1] + (left * gStepX) + (top * gStepY);
		rowB = triangleColorPlaneScratch[2] + (left * bStepX) + (top * bStepY);
	}
	triangleUvPlaneScratch[0] = u0;
	triangleUvPlaneScratch[1] = v0;
	triangleUvPlaneScratch[2] = u1;
	triangleUvPlaneScratch[3] = v1;
	triangleUvPlaneScratch[4] = u2;
	triangleUvPlaneScratch[5] = v2;
	gxGpuTriangleAttributePlane(triangleUvPlaneScratch, 0, GX_GPU_TRIANGLE_UV_COMPONENTS, determinant, x0, y0, x1, y1, x2, y2);
	const uStepX = triangleUvPlaneScratch[2];
	const vStepX = triangleUvPlaneScratch[3];
	const uStepY = triangleUvPlaneScratch[4];
	const vStepY = triangleUvPlaneScratch[5];
	let rowU = triangleUvPlaneScratch[0] + (left * uStepX) + (top * uStepY);
	let rowV = triangleUvPlaneScratch[1] + (left * vStepX) + (top * vStepY);
	const latched = latchGxGpuSoftwareTextureReads(software, pageX, pageY, textureMode, clutBaseX, clutBaseY, left, top, rightExclusive, bottomExclusive, vramYAddressExtensionWord, rowU, rowV, uStepX, uStepY, vStepX, vStepY, textureWindowAndX, textureWindowOrX, textureWindowAndY, textureWindowOrY);
	const textureWords = (latched & 1) !== 0 ? software.textureLatchScratch : software.vram;
	const clutWords = (latched & 2) !== 0 ? software.textureLatchScratch : software.vram;
	const clutRow = gxGpuSoftwareVramIndex(software, 0, clutBaseY);
	// An opaque raw texel is the VRAM word itself. The drawing area keeps x inside a row.
	const direct = rawTextureEnabled && !semiTransparencyEnabled && !checkMaskBit;
	const vram = software.vram;
	const setBit = setMaskBit ? 0x8000 : 0;
	rowW0 -= gxGpuTriangleEdgeCoverageMinimum(edge0StepX, edge0StepY);
	rowW1 -= gxGpuTriangleEdgeCoverageMinimum(edge1StepX, edge1StepY);
	rowW2 -= gxGpuTriangleEdgeCoverageMinimum(edge2StepX, edge2StepY);
	triangleEdge0.initialize(rowW0, edge0StepX, edge0StepY);
	triangleEdge1.initialize(rowW1, edge1StepX, edge1StepY);
	triangleEdge2.initialize(rowW2, edge2StepX, edge2StepY);
	for (let y = top; y < bottomExclusive; y += 1) {
		if ((y & 1) !== skippedLineParity) {
			triangleSpanBounds[0] = 0;
			triangleSpanBounds[1] = rightExclusive - left - 1;
			if (triangleEdge0.intersect(triangleSpanBounds)
				&& triangleEdge1.intersect(triangleSpanBounds)
				&& triangleEdge2.intersect(triangleSpanBounds)) {
				const firstOffset = triangleSpanBounds[0];
				let rFixed = rowR + (firstOffset * rStepX);
				let gFixed = rowG + (firstOffset * gStepX);
				let bFixed = rowB + (firstOffset * bStepX);
				let uFixed = rowU + (firstOffset * uStepX);
				let vFixed = rowV + (firstOffset * vStepX);
				let row = gxGpuSoftwareVramIndex(software, 0, pageY + textureWindowCoord(vFixed >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS, textureWindowAndY, textureWindowOrY));
				const spanEnd = left + triangleSpanBounds[1];
				if (direct) {
					const target = gxGpuSoftwareVramIndex(software, 0, y);
					for (let x = left + firstOffset; x <= spanEnd; x += 1) {
						const u = textureWindowCoord(uFixed >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS, textureWindowAndX, textureWindowOrX);
						const sampleWord = sampleGxGpuSoftwareTextureRow(textureWords, row, clutWords, clutRow, pageX, clutBaseX, textureMode, u);
						if (sampleWord !== 0) vram[target + x] = sampleWord | setBit;
						uFixed += uStepX;
						if (vStepX !== 0) {
							vFixed += vStepX;
							row = gxGpuSoftwareVramIndex(software, 0, pageY + textureWindowCoord(vFixed >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS, textureWindowAndY, textureWindowOrY));
						}
					}
				} else {
					for (let x = left + firstOffset; x <= spanEnd; x += 1) {
						const r8 = interpolatesColor ? (rFixed >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS) & 0xff : r0;
						const g8 = interpolatesColor ? (gFixed >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS) & 0xff : g0;
						const b8 = interpolatesColor ? (bFixed >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS) & 0xff : b0;
						const u = textureWindowCoord(uFixed >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS, textureWindowAndX, textureWindowOrX);
						const sampleWord = sampleGxGpuSoftwareTextureRow(textureWords, row, clutWords, clutRow, pageX, clutBaseX, textureMode, u);
						writeGxGpuSoftwareTexturedPixel(software,
							x,
							y,
							r8,
							g8,
							b8,
							sampleWord,
							ditherEnabled ? gxGpuSoftwareDitherOffset(ditherShift, x, y) : 0,
							rawTextureEnabled,
							semiTransparencyEnabled,
							blendMode,
							checkMaskBit,
							setMaskBit,
						);
						if (interpolatesColor) {
							rFixed += rStepX;
							gFixed += gStepX;
							bFixed += bStepX;
						}
						uFixed += uStepX;
						if (vStepX !== 0) {
							vFixed += vStepX;
							row = gxGpuSoftwareVramIndex(software, 0, pageY + textureWindowCoord(vFixed >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS, textureWindowAndY, textureWindowOrY));
						}
					}
				}
			}
		}
		triangleEdge0.advance();
		triangleEdge1.advance();
		triangleEdge2.advance();
		if (interpolatesColor) {
			rowR += rStepY;
			rowG += gStepY;
			rowB += bStepY;
		}
		rowU += uStepY;
		rowV += vStepY;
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
	const drawModeWord = commandBuffer.commandDrawModeWord[commandIndex];
	const xFlip = gxGpuDrawModeTextureRectangleXFlip(drawModeWord);
	const yFlip = gxGpuDrawModeTextureRectangleYFlip(drawModeWord);
	const baseU = gxGpuTextureU(textureWord);
	const baseV = gxGpuTextureV(textureWord);
	const opcode = commandBuffer.commandOpcode[commandIndex];
	const textureWindowWord = commandBuffer.commandTextureWindowWord[commandIndex];
	const pageX = gxGpuDrawModeTexturePageBaseX(drawModeWord);
	const pageY = gxGpuDrawModeTexturePageBaseY(drawModeWord, vramYAddressExtensionWord);
	const textureMode = gxGpuDrawModeTextureMode(drawModeWord);
	const textureWindowAndX = gxGpuTextureWindowAndX(textureWindowWord);
	const textureWindowAndY = gxGpuTextureWindowAndY(textureWindowWord);
	const textureWindowOrX = gxGpuTextureWindowOrX(textureWindowWord);
	const textureWindowOrY = gxGpuTextureWindowOrY(textureWindowWord);
	const clutBaseX = gxGpuTextureClutBaseX(textureWord);
	const clutBaseY = gxGpuTextureClutBaseY(textureWord, vramYAddressExtensionWord);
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
	const latched = latchGxGpuSoftwareTextureReads(software, pageX, pageY, textureMode, clutBaseX, clutBaseY, left, top, right, bottom, vramYAddressExtensionWord,
		firstU * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE, v * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE,
		uStep * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE, 0, 0, vStep * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE,
		textureWindowAndX, textureWindowOrX, textureWindowAndY, textureWindowOrY);
	const textureWords = (latched & 1) !== 0 ? software.textureLatchScratch : software.vram;
	const clutWords = (latched & 2) !== 0 ? software.textureLatchScratch : software.vram;
	const clutRow = gxGpuSoftwareVramIndex(software, 0, clutBaseY);
	if (rawTextureEnabled && !semiTransparencyEnabled && !checkMaskBit) {
		// An opaque raw texel is the VRAM word itself, and the drawing area keeps x
		// inside a row. One loop per texture mode, as the C++ templates give.
		const vram = software.vram;
		const setBit = setMaskBit ? 0x8000 : 0;
		const xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1;
		for (let y = top; y < bottom; y += 1, v += vStep) {
			if ((y & 1) === skippedLineParity) {
				continue;
			}
			const row = gxGpuSoftwareVramIndex(software, 0, pageY + textureWindowCoord(v, textureWindowAndY, textureWindowOrY));
			const target = gxGpuSoftwareVramIndex(software, 0, y);
			let u = firstU;
			if (textureMode === GX_GPU_TEXTURE_MODE_PALETTE4) {
				for (let x = left; x < right; x += 1, u += uStep) {
					const windowU = textureWindowCoord(u, textureWindowAndX, textureWindowOrX);
					const packed = textureWords[row + ((pageX + (windowU >>> 2)) & xMask)];
					const sampleWord = clutWords[clutRow + ((clutBaseX + ((packed >>> ((windowU & 3) * 4)) & 15)) & xMask)];
					if (sampleWord !== 0) vram[target + x] = sampleWord | setBit;
				}
			} else if (textureMode === GX_GPU_TEXTURE_MODE_PALETTE8) {
				for (let x = left; x < right; x += 1, u += uStep) {
					const windowU = textureWindowCoord(u, textureWindowAndX, textureWindowOrX);
					const packed = textureWords[row + ((pageX + (windowU >>> 1)) & xMask)];
					const sampleWord = clutWords[clutRow + ((clutBaseX + ((packed >>> ((windowU & 1) * 8)) & 255)) & xMask)];
					if (sampleWord !== 0) vram[target + x] = sampleWord | setBit;
				}
			} else {
				for (let x = left; x < right; x += 1, u += uStep) {
					const sampleWord = textureWords[row + ((pageX + textureWindowCoord(u, textureWindowAndX, textureWindowOrX)) & xMask)];
					if (sampleWord !== 0) vram[target + x] = sampleWord | setBit;
				}
			}
		}
		return;
	}
	for (let y = top; y < bottom; y += 1, v += vStep) {
		if ((y & 1) === skippedLineParity) {
			continue;
		}
		const row = gxGpuSoftwareVramIndex(software, 0, pageY + textureWindowCoord(v, textureWindowAndY, textureWindowOrY));
		let u = firstU;
		for (let x = left; x < right; x += 1, u += uStep) {
			const sampleWord = sampleGxGpuSoftwareTextureRow(textureWords, row, clutWords, clutRow,
				pageX, clutBaseX, textureMode, textureWindowCoord(u, textureWindowAndX, textureWindowOrX));
			writeGxGpuSoftwareTexturedPixel(software,
				x,
				y,
				r8,
				g8,
				b8,
				sampleWord,
				0,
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
	const ditherShift = gxGpuDitherShift(commandBuffer.commandDitherPhase[commandIndex]);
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
					ditherEnabled ? gxGpuSoftwareDitherOffset(ditherShift, pixelX, pixelY) : 0,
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
