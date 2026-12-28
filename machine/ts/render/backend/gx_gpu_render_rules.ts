import type { GxGpuCommandBufferView } from '../../machine/devices/gx/gpu_command_buffer';
import {
	GX_GPU_DRAW_MODE_DITHER_ENABLED,
	GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_X_FLIP,
	GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_Y_FLIP,
	GX_GPU_TEXTURE_MODE_PALETTE4,
	GX_GPU_TEXTURE_MODE_PALETTE8,
	GX_GPU_VRAM_COPY_LATCH_WIDTH,
	gxGpuSigned11,
	gxGpuTransferHeight,
	gxGpuTransferWidth,
	gxGpuTextureAttribute,
} from 'bmsx-spec/gx/gp0';
import {
	GX_GPU_VRAM_X_ADDRESS_PERIOD,
	gxGpuVramYAddress,
	gxGpuVramYAddressMask,
} from 'bmsx-spec/gx/vram';

export const GX_GPU_MAX_PRIMITIVE_WIDTH = 1024;
export const GX_GPU_MAX_PRIMITIVE_HEIGHT = 512;
export const GX_GPU_VERTEX_COORD_PERIOD = 0x800;
export const GX_GPU_TRIANGLE_ATTRIBUTE_PLANE_PHASES = 3;
export const GX_GPU_TRIANGLE_UV_COMPONENTS = 2;
export const GX_GPU_TRIANGLE_COLOR_COMPONENTS = 3;
export const GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS = 12;
export const GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE = 1 << GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
export const GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK = 0xfffff;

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
	const dx01 = x1 - x0, dx12 = x2 - x1;
	const dy01 = y1 - y0, dy12 = y2 - y1;
	// Even 2 * 255 * 1023 * 4096 fits signed 32 bits. For such numerators
	// double rounding is smaller than 1 / |det|, so & truncates as in C++.
	for (let component = 0; component < componentCount; component += 1) {
		const value0 = out[outOffset + component];
		const value1 = out[outOffset + componentCount + component];
		const value2 = out[outOffset + componentCount * 2 + component];
		const d01 = value1 - value0, d12 = value2 - value1;
		const stepXScaled = (d01 * dy12 - d12 * dy01) * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE;
		const stepYScaled = (dx01 * d12 - dx12 * d01) * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE;
		const stepXRaw = (stepXScaled / determinant) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
		const stepYRaw = (stepYScaled / determinant) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
		// The origin is a 20-bit sum; the raw steps need no sign extension.
		const anchorValue = anchor === 0 ? value0 : (anchor === 1 ? value1 : value2);
		const center = anchorValue * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE + (GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE >> 1);
		out[outOffset + component] = (center - anchorX * stepXRaw - anchorY * stepYRaw) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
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

export function gxGpuTransferX(xyWord: number): number {
	return xyWord & 0x3ff;
}

export function gxGpuTransferY(xyWord: number, vramYAddressExtensionWord: number): number {
	return gxGpuVramYAddress(xyWord >>> 16, vramYAddressExtensionWord);
}

// Rows advance top to bottom. Within a row the next latch sees all earlier writes.
// For a short right shift only latch boundaries expose feedback. For a longer
// shift every overwritten source belongs to an earlier latch, so one whole
// source-to-target distance can be read at a time.
export function gxGpuVramCopyRunWidth(width: number, distanceX: number, sameRow: boolean): number {
	return sameRow && distanceX !== 0 ? Math.min(width, Math.max(distanceX, GX_GPU_VRAM_COPY_LATCH_WIDTH)) : width;
}

// A latch without destination protection has a deterministic source.
// For a short shift D, the first D words of each piece point back into
// the previous piece. Each hop advances by (128-D) within a piece until
// the original word, or the first piece, is reached. Emit the whole run
// with that same displacement. Long shifts repeat the first D words.
export function visitGxGpuVramCopyStrips(width: number, feedbackX: number,
	visit: (target: number, source: number, columns: number) => void): void {
	const latch = GX_GPU_VRAM_COPY_LATCH_WIDTH;
	if (!feedbackX) {
		visit(0, 0, width);
		return;
	}
	for (let offset = 0; offset < width;) {
		let source: number, columns: number;
		if (feedbackX >= latch) {
			source = offset % feedbackX;
			columns = Math.min(width - offset, feedbackX - source);
		} else {
			const remaining = latch - offset % latch;
			const stride = latch - feedbackX;
			const hops = Math.min((offset / latch) | 0, ((remaining - 1) / stride) | 0);
			source = offset - hops * feedbackX;
			columns = Math.min(width - offset, remaining - hops * stride);
		}
		visit(offset, source, columns);
		offset += columns;
	}
}

export function submitGxGpuVramCopy<State>(gx: State, commandBuffer: GxGpuCommandBufferView, commandIndex: number,
	textureRowMask: number, selectTarget: (gx: State, targetX: number, targetY: number, width: number, height: number, ext: number) => void,
	copyArea: (gx: State, sourceX: number, sourceY: number, targetX: number, targetY: number,
		width: number, height: number, maskBitModeWord: number, vramYAddressExtensionWord: number, feedbackX: number) => void): void {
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

	selectTarget(gx, targetX, targetY, width, height, ext);

	// A GPU dispatch samples one frozen image. Split it only where a later
	// source depends on an earlier destination, including across X/Y wrap.
	const xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1;
	const distanceX = (targetX - sourceX) & xMask;
	const distanceY = (targetY - sourceY) & gxGpuVramYAddressMask(ext) & textureRowMask;
	const orderedWidth = gxGpuVramCopyRunWidth(width, distanceX, distanceY === 0);
	// A protected word can keep its previous contents. Only these copies
	// need the GPU to publish the result between horizontal latches.
	const feedbackX = orderedWidth !== width && !gxGpuMaskBitCheckBeforeDraw(mask) ? distanceX : 0;
	const runWidth = feedbackX ? width : orderedWidth;
	const overlapX = distanceX < width || GX_GPU_VRAM_X_ADDRESS_PERIOD - distanceX < width;
	const runHeight = distanceY !== 0 && overlapX ? distanceY : height;
	for (let y = 0; y < height; y += runHeight) {
		for (let x = 0; x < width; x += runWidth) {
			copyArea(gx, (sourceX + x) & xMask, sourceY + y, (targetX + x) & xMask, targetY + y,
				Math.min(runWidth, width - x), Math.min(runHeight, height - y), mask, ext, feedbackX);
		}
	}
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

export function gxGpuDrawModeTextureRectangleXFlip(drawModeWord: number): boolean {
	return (drawModeWord & GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_X_FLIP) !== 0;
}

export function gxGpuDrawModeTextureRectangleYFlip(drawModeWord: number): boolean {
	return (drawModeWord & GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_Y_FLIP) !== 0;
}

// A GX line advances RGB once per major-axis pixel. The signed Q12
// quotient truncates toward zero, even when the last sample is clipped.
export function gxGpuLineColorStep(first: number, last: number, steps: number): number {
	return (((last - first) << GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS) / steps) | 0;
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

export function gxGpuDitheredPolygon(drawModeWord: number, opcode: number): boolean {
	return gxGpuDrawModeDitherEnabled(drawModeWord)
		&& (gxGpuCommandTextureEnabled(opcode)
			? !gxGpuCommandRawTextureEnabled(opcode)
			: gxGpuCommandGouraud(opcode));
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

export function gxGpuTextureWordShift(textureMode: number): number {
	return textureMode === GX_GPU_TEXTURE_MODE_PALETTE4 ? 2 : textureMode === GX_GPU_TEXTURE_MODE_PALETTE8 ? 1 : 0;
}

export function gxGpuDrawModeTransparencyMode(drawModeWord: number): number {
	return (drawModeWord >>> 5) & 0x03;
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
