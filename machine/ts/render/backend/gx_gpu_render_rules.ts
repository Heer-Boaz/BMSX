import {
	GX_GPU_DRAW_MODE_DITHER_ENABLED,
	GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_X_FLIP,
	GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_Y_FLIP,
	gxGpuSigned11,
	gxGpuTextureAttribute,
} from 'bmsx-spec/gx/gp0';
import {
	GX_GPU_VRAM_X_ADDRESS_PERIOD,
	gxGpuVramYAddress,
	gxGpuVramYAddressMask,
} from 'bmsx-spec/gx/vram';
import {
	GX_GPU_COMMAND_DRAW_LINE,
	GX_GPU_COMMAND_DRAW_POLYGON,
	GX_GPU_COMMAND_DRAW_POLYLINE,
	type GxGpuCommandBufferView,
} from '../../machine/devices/gx/gpu_command_buffer';

export const GX_GPU_MAX_PRIMITIVE_WIDTH = 1024;
export const GX_GPU_MAX_PRIMITIVE_HEIGHT = 512;
export const GX_GPU_VERTEX_COORD_PERIOD = 0x800;
export const GX_GPU_TRIANGLE_ATTRIBUTE_PLANE_PHASES = 3;
export const GX_GPU_TRIANGLE_UV_COMPONENTS = 2;
export const GX_GPU_TRIANGLE_COLOR_COMPONENTS = 3;
export const GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS = 12;
export const GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE = 1 << GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
export const GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK = 0xfffff;
export const GX_GPU_TEXTURE_SOURCE_COMMAND_OVERLAP = 1;
export const GX_GPU_TEXTURE_SOURCE_BATCH_OVERLAP = 2;

export function gxGpuTriangleAttributeSignedStep(word: number): number {
	return (word & 0x80000) !== 0 ? word - 0x100000 : word;
}

// Conservative texel bounds for an affine fixed-point plane over a draw box.
// Window masks describe all possible output bits when the UV interval wraps.
export function gxGpuTextureAxisBounds(out: Int32Array, offset: number,
	base: number, stepX: number, stepY: number, width: number, height: number, andMask: number, orMask: number): void {
	const start = base & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
	const dx = gxGpuTriangleAttributeSignedStep(stepX & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK) * (width - 1);
	const dy = gxGpuTriangleAttributeSignedStep(stepY & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK) * (height - 1);
	const low = start + Math.min(0, dx) + Math.min(0, dy);
	const high = start + Math.max(0, dx) + Math.max(0, dy);
	if (andMask !== 0xff || orMask !== 0 || low < 0 || high > GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK) {
		out[offset] = orMask;
		out[offset + 1] = (andMask | orMask) + 1;
	} else {
		out[offset] = low >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
		out[offset + 1] = (high >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS) + 1;
	}
}

export const enum GxGpuRasterKind {
	Polygon,
	Rectangle,
	Line,
}

export function gxGpuTriangleRasterShift(coord0: number, coord1: number, coord2: number): number {
	const minimum = coord0 < coord1 ? (coord0 < coord2 ? coord0 : coord2) : (coord1 < coord2 ? coord1 : coord2);
	return minimum < -(GX_GPU_VERTEX_COORD_PERIOD >> 1) ? GX_GPU_VERTEX_COORD_PERIOD : 0;
}

export function gxGpuTriangleAttributePlane(
	out: Uint32Array,
	outOffset: number,
	componentCount: number,
	determinant: number,
	x0: number,
	y0: number,
	x1: number,
	y1: number,
	x2: number,
	y2: number,
): void {
	const anchor = x1 <= x0 ? (x2 <= x1 ? 2 : 1) : (x2 < x0 ? 2 : 0);
	const anchorX = anchor === 0 ? x0 : (anchor === 1 ? x1 : x2);
	const anchorY = anchor === 0 ? y0 : (anchor === 1 ? y1 : y2);
	for (let component = 0; component < componentCount; component += 1) {
		const value0 = out[outOffset + component];
		const value1 = out[outOffset + componentCount + component];
		const value2 = out[outOffset + componentCount * 2 + component];
		const stepXScaled = (((value1 - value0) * (y2 - y1)) - ((value2 - value1) * (y1 - y0))) * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE;
		const stepYScaled = (((x1 - x0) * (value2 - value1)) - ((x2 - x1) * (value1 - value0))) * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE;
		const stepXQuotient = (stepXScaled - (stepXScaled % determinant)) / determinant;
		const stepYQuotient = (stepYScaled - (stepYScaled % determinant)) / determinant;
		const stepXRaw = stepXQuotient & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
		const stepYRaw = stepYQuotient & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
		const stepX = gxGpuTriangleAttributeSignedStep(stepXRaw);
		const stepY = gxGpuTriangleAttributeSignedStep(stepYRaw);
		const anchorValue = anchor === 0 ? value0 : (anchor === 1 ? value1 : value2);
		out[outOffset + component] = ((anchorValue * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE) + (GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE >> 1) - (anchorX * stepX) - (anchorY * stepY)) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
		out[outOffset + componentCount + component] = stepXRaw;
		out[outOffset + componentCount * 2 + component] = stepYRaw;
	}
}

export function gxGpuVertexY(word: number): number {
	return gxGpuSigned11(word >>> 16);
}

export function gxGpuDrawingOffsetY(word: number): number {
	return gxGpuSigned11(word >>> 11);
}

export function gxGpuCommandRawTextureEnabled(opcode: number): boolean {
	return (opcode & 0x01) !== 0;
}

export function gxGpuCommandSemiTransparencyEnabled(opcode: number): boolean {
	return (opcode & 0x02) !== 0;
}

export function gxGpuCommandTextureEnabled(opcode: number): boolean {
	return (opcode & 0x04) !== 0;
}

export function gxGpuCommandQuadPolygon(opcode: number): boolean {
	return (opcode & 0x08) !== 0;
}

export function gxGpuCommandGouraud(opcode: number): boolean {
	return (opcode & 0x10) !== 0;
}

export function gxGpuCommandRectangleWidth(opcode: number, sizeWord: number): number {
	switch (opcode & 0x18) {
		case 0x08:
			return 1;
		case 0x10:
			return 8;
		case 0x18:
			return 16;
		default:
			return sizeWord & 0x3ff;
	}
}

export function gxGpuCommandRectangleHeight(opcode: number, sizeWord: number): number {
	switch (opcode & 0x18) {
		case 0x08:
			return 1;
		case 0x10:
			return 8;
		case 0x18:
			return 16;
		default:
			return (sizeWord >>> 16) & 0x1ff;
	}
}

export function gxGpuFillX(xyWord: number): number {
	return xyWord & 0x3f0;
}

export function gxGpuFillWidth(sizeWord: number): number {
	return ((sizeWord & 0x3ff) + 0x0f) & ~0x0f;
}

export function gxGpuFillHeight(sizeWord: number): number {
	return (sizeWord >>> 16) & 0x1ff;
}

export function gxGpuVramWrappedWidth(x: number, width: number): number {
	const edgeWidth = GX_GPU_VRAM_X_ADDRESS_PERIOD - x;
	return width <= edgeWidth ? width : edgeWidth;
}

export function gxGpuVramWrappedHeight(y: number, height: number, vramYAddressExtensionWord: number, textureRowMask: number): number {
	const yAddressMask = gxGpuVramYAddressMask(vramYAddressExtensionWord) & textureRowMask;
	const logicalY = y & yAddressMask;
	const edgeHeight = yAddressMask + 1 - logicalY;
	return height <= edgeHeight ? height : edgeHeight;
}

export function gxGpuVramLogicalAreaOverlapsBounds(x: number, y: number, width: number, height: number, left: number, top: number, right: number, bottom: number, vramYAddressExtensionWord: number, textureRowMask: number): boolean {
	if (right <= left || bottom <= top) return false;
	const yAddressMask = gxGpuVramYAddressMask(vramYAddressExtensionWord) & textureRowMask;
	let boundsY = top & yAddressMask;
	let remainingBoundsHeight = bottom - top;
	while (remainingBoundsHeight !== 0) {
		const boundsRunHeight = gxGpuVramWrappedHeight(boundsY, remainingBoundsHeight, vramYAddressExtensionWord, textureRowMask);
		let rowY = y & yAddressMask;
		let remainingHeight = height;
		while (remainingHeight !== 0) {
			const runHeight = gxGpuVramWrappedHeight(rowY, remainingHeight, vramYAddressExtensionWord, textureRowMask);
			let columnX = x & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1);
			let remainingWidth = width;
			while (remainingWidth !== 0) {
				const runWidth = gxGpuVramWrappedWidth(columnX, remainingWidth);
				if (columnX < right && left < columnX + runWidth && rowY < boundsY + boundsRunHeight && boundsY < rowY + runHeight) return true;
				columnX = (columnX + runWidth) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1);
				remainingWidth -= runWidth;
			}
			rowY = (rowY + runHeight) & yAddressMask;
			remainingHeight -= runHeight;
		}
		boundsY = (boundsY + boundsRunHeight) & yAddressMask;
		remainingBoundsHeight -= boundsRunHeight;
	}
	return false;
}

export function gxGpuVramCopyNeedsChunking(
	sourceX: number,
	sourceY: number,
	targetX: number,
	targetY: number,
	width: number,
	height: number,
	vramYAddressExtensionWord: number,
	textureRowMask: number,
): boolean {
	const yAddressMask = gxGpuVramYAddressMask(vramYAddressExtensionWord) & textureRowMask;
	const xAddressMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1;
	const physicalSourceX = sourceX & xAddressMask;
	const physicalTargetX = targetX & xAddressMask;
	const physicalSourceY = sourceY & yAddressMask;
	const physicalTargetY = targetY & yAddressMask;
	const sourceToTargetX = (physicalTargetX - physicalSourceX) & xAddressMask;
	const targetToSourceX = (physicalSourceX - physicalTargetX) & xAddressMask;
	const sourceToTargetY = (physicalTargetY - physicalSourceY) & yAddressMask;
	const targetToSourceY = (physicalSourceY - physicalTargetY) & yAddressMask;
	return physicalSourceY !== physicalTargetY
		&& (sourceToTargetX < width || targetToSourceX < width)
		&& (sourceToTargetY < height || targetToSourceY < height);
}

export function gxGpuVramCopyChunkHeight(
	sourceY: number,
	targetY: number,
	height: number,
	vramYAddressExtensionWord: number,
	textureRowMask: number,
): number {
	const yAddressMask = gxGpuVramYAddressMask(vramYAddressExtensionWord) & textureRowMask;
	const physicalSourceY = sourceY & yAddressMask;
	const physicalTargetY = targetY & yAddressMask;
	const sourceToTargetY = (physicalTargetY - physicalSourceY) & yAddressMask;
	const targetToSourceY = (physicalSourceY - physicalTargetY) & yAddressMask;
	const rowDistance = sourceToTargetY < targetToSourceY ? sourceToTargetY : targetToSourceY;
	return rowDistance < height ? rowDistance : height;
}

export function gxGpuTransferX(xyWord: number): number {
	return xyWord & 0x3ff;
}

export function gxGpuTransferY(xyWord: number, vramYAddressExtensionWord: number): number {
	return gxGpuVramYAddress(xyWord >>> 16, vramYAddressExtensionWord);
}

export function gxGpuTransferPixelWord(payloadWord: number, pixelIndex: number): number {
	return (pixelIndex & 1) === 0 ? payloadWord & 0xffff : payloadWord >>> 16;
}

export function gxGpuTransferPayloadPixelCount(commandWordCount: number): number {
	return (commandWordCount - 3) << 1;
}

export function gxGpuTransferEmittedPixelCount(width: number, height: number, commandWordCount: number): number {
	const areaPixels = width * height;
	const payloadPixels = gxGpuTransferPayloadPixelCount(commandWordCount);
	return payloadPixels < areaPixels ? payloadPixels : areaPixels;
}

export function gxGpuTextureU(textureWord: number): number {
	return textureWord & 0xff;
}

export function gxGpuTextureV(textureWord: number): number {
	return (textureWord >>> 8) & 0xff;
}

export function gxGpuTextureClutBaseX(textureWord: number): number {
	return (gxGpuTextureAttribute(textureWord) & 0x3f) << 4;
}

export function gxGpuTextureClutBaseY(textureWord: number, vramYAddressExtensionWord: number): number {
	return gxGpuVramYAddress(gxGpuTextureAttribute(textureWord) >>> 6, vramYAddressExtensionWord);
}

export function gxGpuDrawModeDitherEnabled(drawModeWord: number): boolean {
	return (drawModeWord & GX_GPU_DRAW_MODE_DITHER_ENABLED) !== 0;
}

/**
 * Where a pixel reads the dither matrix in a phase: at column x + shift and row
 * y + (shift >> 2), both modulo 4. Over eight phases a pixel gets each of the
 * eight offsets once. The largest step of the matrix alternates every phase,
 * the next every two, the smallest every four.
 */
export function gxGpuDitherShift(phase: number): number {
	return ((phase ^ (phase >> 1)) & 1) | ((phase >> 1) & 2) | ((phase << 1) & 4);
}

export function gxGpuDrawModeTextureRectangleXFlip(drawModeWord: number): boolean {
	return (drawModeWord & GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_X_FLIP) !== 0;
}

export function gxGpuDrawModeTextureRectangleYFlip(drawModeWord: number): boolean {
	return (drawModeWord & GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_Y_FLIP) !== 0;
}

export function gxGpuRectangleUvPlane(out: Uint32Array, x: number, y: number, u: number, v: number, drawModeWord: number): void {
	// Rectangles have unit texel steps. Their exclusive flipped edges may be
	// negative, unlike the unsigned vertex attributes of a triangle packet.
	const stepX = gxGpuDrawModeTextureRectangleXFlip(drawModeWord)
		? -GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE : GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE;
	const stepY = gxGpuDrawModeTextureRectangleYFlip(drawModeWord)
		? -GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE : GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE;
	out[0] = (u * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE
		+ (GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE >> 1) - x * stepX) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
	out[1] = (v * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE
		+ (GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE >> 1) - y * stepY) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
	out[2] = stepX & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
	out[3] = 0;
	out[4] = 0;
	out[5] = stepY & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
}

export function gxGpuSegmentExceedsPrimitiveSize(x0: number, y0: number, x1: number, y1: number): boolean {
	const left = x0 < x1 ? x0 : x1;
	const right = x0 > x1 ? x0 : x1;
	const top = y0 < y1 ? y0 : y1;
	const bottom = y0 > y1 ? y0 : y1;
	return right - left + 1 > GX_GPU_MAX_PRIMITIVE_WIDTH || bottom - top + 1 > GX_GPU_MAX_PRIMITIVE_HEIGHT;
}

export function gxGpuTriangleExceedsPrimitiveSize(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number): boolean {
	const min12x = x1 < x2 ? x1 : x2;
	const max12x = x1 > x2 ? x1 : x2;
	const min12y = y1 < y2 ? y1 : y2;
	const max12y = y1 > y2 ? y1 : y2;
	const left = x0 < min12x ? x0 : min12x;
	const right = x0 > max12x ? x0 : max12x;
	const top = y0 < min12y ? y0 : min12y;
	const bottom = y0 > max12y ? y0 : max12y;
	return right - left + 1 > GX_GPU_MAX_PRIMITIVE_WIDTH || bottom - top + 1 > GX_GPU_MAX_PRIMITIVE_HEIGHT;
}

export function gxGpuTriangleEdgeCoverageMinimum(stepX: number, stepY: number): number {
	return stepX > 0 || (stepX === 0 && stepY > 0) ? 0 : 1;
}

export function gxGpuDitheredPolygon(drawModeWord: number, opcode: number): boolean {
	return gxGpuDrawModeDitherEnabled(drawModeWord)
		&& (gxGpuCommandTextureEnabled(opcode)
			? !gxGpuCommandRawTextureEnabled(opcode)
			: gxGpuCommandGouraud(opcode));
}

export const GX_GPU_DITHER_NONE = 8;

/** A command's dither as the one value a batch and a shader carry: its matrix shift, or GX_GPU_DITHER_NONE. */
export function gxGpuCommandDither(commandBuffer: GxGpuCommandBufferView, commandIndex: number): number {
	const drawModeWord = commandBuffer.commandDrawModeWord[commandIndex];
	switch (commandBuffer.commandKind[commandIndex]) {
		case GX_GPU_COMMAND_DRAW_POLYGON:
			if (!gxGpuDitheredPolygon(drawModeWord, commandBuffer.commandOpcode[commandIndex])) return GX_GPU_DITHER_NONE;
			break;
		case GX_GPU_COMMAND_DRAW_LINE:
		case GX_GPU_COMMAND_DRAW_POLYLINE:
			if (!gxGpuDrawModeDitherEnabled(drawModeWord)) return GX_GPU_DITHER_NONE;
			break;
		default:
			return GX_GPU_DITHER_NONE;
	}
	return gxGpuDitherShift(commandBuffer.commandDitherPhase[commandIndex]);
}

export function gxGpuDrawModeTexturePageBaseX(drawModeWord: number): number {
	return (drawModeWord & 0x0f) << 6;
}

export function gxGpuDrawModeTexturePageBaseY(drawModeWord: number, vramYAddressExtensionWord: number): number {
	return gxGpuVramYAddress((((drawModeWord >>> 4) & 0x01) << 8) | (((drawModeWord >>> 11) & 0x01) << 9), vramYAddressExtensionWord);
}

export function gxGpuDrawModeTextureMode(drawModeWord: number): number {
	return (drawModeWord >>> 7) & 0x03;
}

export function gxGpuDrawModeTransparencyMode(drawModeWord: number): number {
	return (drawModeWord >>> 5) & 0x03;
}

export function gxGpuTexturedBatchDrawModeWord(drawModeWord: number, blendEnabled: boolean): number {
	const textureModeMask = 0x03 << 7;
	const transparencyModeMask = 0x03 << 5;
	return drawModeWord & (textureModeMask | (blendEnabled ? transparencyModeMask : 0));
}

export function gxGpuTextureWindowAndX(textureWindowWord: number): number {
	return (~((textureWindowWord & 0x1f) << 3)) & 0xff;
}

export function gxGpuTextureWindowAndY(textureWindowWord: number): number {
	return (~(((textureWindowWord >>> 5) & 0x1f) << 3)) & 0xff;
}

export function gxGpuTextureWindowOrX(textureWindowWord: number): number {
	return (((textureWindowWord >>> 10) & 0x1f) & (textureWindowWord & 0x1f)) << 3;
}

export function gxGpuTextureWindowOrY(textureWindowWord: number): number {
	return (((textureWindowWord >>> 15) & 0x1f) & ((textureWindowWord >>> 5) & 0x1f)) << 3;
}

export function gxGpuMaskBitSetWhileDrawing(maskBitModeWord: number): boolean {
	return (maskBitModeWord & 0x01) !== 0;
}

export function gxGpuMaskBitCheckBeforeDraw(maskBitModeWord: number): boolean {
	return (maskBitModeWord & 0x02) !== 0;
}

export function gxGpuDrawingAreaX(word: number): number {
	return word & 0x3ff;
}

export function gxGpuDrawingAreaY(word: number): number {
	return (word >>> 10) & 0x3ff;
}
