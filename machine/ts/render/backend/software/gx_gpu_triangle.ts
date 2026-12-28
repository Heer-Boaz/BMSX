import {
	GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_X_FLIP,
	GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_Y_FLIP,
	GX_GPU_TEXTURE_MODE_DIRECT16,
	GX_GPU_TEXTURE_MODE_PALETTE4,
	gxGpuDrawingAreaBottomExclusive,
	gxGpuDrawingAreaLeft,
	gxGpuDrawingAreaRightExclusive,
	gxGpuDrawingAreaTop,
	gxGpuPair16,
	gxGpuSigned11,
	gxGpuTextureAttribute,
} from 'bmsx-spec/gx/gp0';
import { GX_GPU_VRAM_X_ADDRESS_PERIOD, gxGpuVramYAddressMask } from 'bmsx-spec/gx/vram';
import { GX_GPU_GP0_COMMANDS, GX_GPU_MAX_PRIMITIVE_HEIGHT, gxGpuTriangleExceedsPrimitiveSize } from '../../../machine/devices/gx/gpu_packet';
import { GX_GPU_SKIPPED_LINE_NONE, type GxGpuCommandBufferView } from '../../../machine/devices/gx/gpu_command_buffer';
import {
	GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE,
	GX_GPU_TRIANGLE_ATTRIBUTE_PLANE_PHASES,
	GX_GPU_TRIANGLE_COLOR_COMPONENTS,
	GX_GPU_TRIANGLE_UV_COMPONENTS,
	gxGpuDrawModeDitherEnabled,
	gxGpuDrawModeTextureMode,
	gxGpuDrawModeTexturePageBaseX,
	gxGpuDrawModeTexturePageBaseY,
	gxGpuDrawingOffsetY,
	gxGpuTextureClutBaseX,
	gxGpuTextureClutBaseY,
	gxGpuTextureU,
	gxGpuTextureV,
	gxGpuTextureWordShift,
	gxGpuTriangleAttributePlane,
	gxGpuTriangleRasterShift,
	gxGpuVertexY,
	gxGpuVramRunsOverlap,
} from '../gx_gpu_render_rules';
import { GxGpuBlockState, gxGpuBlockState, setupTriangleBlocks } from './gx_gpu_blocks';
import { drawGxGpuSoftwareSprite } from './gx_gpu_sprite';
import type { GxGpuSoftwareState } from './gx_gpu_state';
import { gxGpuSoftwareRgb888WordToRgb555 } from './gx_gpu_vram';

class Vertex {
	public x = 0;
	public y = 0;
	public color = 0;
	public texture = 0;
}

const EDGE_UNIT = 0x100000000;
const edgeReciprocal = new Float64Array(GX_GPU_MAX_PRIMITIVE_HEIGHT);
for (let height = 1; height < edgeReciprocal.length; ++height) {
	const shift = 51 - Math.clz32(height);
	const reciprocal = (((1 << shift) + height - 1) / height) | 0;
	edgeReciprocal[height] = reciprocal * (1 << (32 - shift));
}

class Edge {
	private value = 0;
	private step = 0;
	private readonly xs = new Int32Array(4);

	public start(a: Vertex, b: Vertex, shiftX: number, shiftY: number, top: number, stride: number): void {
		const height = b.y - a.y;
		const reciprocal = edgeReciprocal[height];
		const slope = (b.x - a.x) * reciprocal;
		this.value = (height * (a.x + shiftX) + height - 1) * reciprocal + (top - a.y - shiftY) * slope;
		this.step = stride * slope;
	}

	public nextFour(): Int32Array {
		const first = this.value;
		const second = first + this.step;
		const pair = this.step + this.step;
		this.value += pair + pair;
		// Only nonnegative quotients survive the drawing-area clip.
		this.xs[0] = (first / EDGE_UNIT) | 0;
		this.xs[1] = (second / EDGE_UNIT) | 0;
		this.xs[2] = ((first + pair) / EDGE_UNIT) | 0;
		this.xs[3] = ((second + pair) / EDGE_UNIT) | 0;
		return this.xs;
	}
}

export class GxGpuTriangleSpans {
	public readonly vertices = [new Vertex(), new Vertex(), new Vertex(), new Vertex()];
	public readonly major = new Edge();
	public readonly minor = new Edge();
	public readonly lower = new Edge();
	public readonly uv = new Uint32Array(GX_GPU_TRIANGLE_UV_COMPONENTS * GX_GPU_TRIANGLE_ATTRIBUTE_PLANE_PHASES);
	public readonly rgb = new Uint32Array(GX_GPU_TRIANGLE_COLOR_COMPONENTS * GX_GPU_TRIANGLE_ATTRIBUTE_PLANE_PHASES);
	public readonly left = new Uint16Array(GX_GPU_MAX_PRIMITIVE_HEIGHT);
	public readonly right = new Uint16Array(GX_GPU_MAX_PRIMITIVE_HEIGHT);
	public readonly y = new Uint16Array(GX_GPU_MAX_PRIMITIVE_HEIGHT);
	public readonly uvrg = new Uint32Array(GX_GPU_MAX_PRIMITIVE_HEIGHT * 4);
	public readonly blue = new Uint32Array(GX_GPU_MAX_PRIMITIVE_HEIGHT);
	public readonly dx = new Uint32Array(4);
	public blueDx = 0;
	public solid = 0;
	public count = 0;
}

// Four physical scanlines (or four field lines) share edge advancement.
// The exact row count excludes padding; clipped rows have equal endpoints.
function setupSpans(spans: GxGpuTriangleSpans, a: Vertex, b: Vertex, c: Vertex, shiftX: number, shiftY: number,
	y: number, bottom: number, stride: number, firstX: number, lastX: number, interpolate: boolean): void {
	const majorLeft = (b.x - a.x) * (c.y - a.y) > (c.x - a.x) * (b.y - a.y);
	const middle = b.y + shiftY;
	const split = y < middle && middle < bottom;
	const major = spans.major, minor = spans.minor, lower = spans.lower;
	major.start(a, c, shiftX, shiftY, y, stride);
	if (y < middle) minor.start(a, b, shiftX, shiftY, y, stride);
	else minor.start(b, c, shiftX, shiftY, y, stride);
	if (split) lower.start(b, c, shiftX, shiftY, y, stride);
	const uv = spans.uv;
	const rgb = spans.rgb;
	const rows = spans.count;
	let covered = false;
	for (let row = 0; row < rows; row += 4) {
		const longX = major.nextFour();
		const shortX = minor.nextFour();
		if (split) {
			const alternate = lower.nextFour();
			for (let lane = 0; lane < 4; ++lane) {
				if (y + lane * stride >= middle) shortX[lane] = alternate[lane];
			}
		}
		const left = majorLeft ? longX : shortX;
		const right = majorLeft ? shortX : longX;
		for (let lane = 0; lane < 4; ++lane, y += stride) {
			const i = row + lane;
			const x0 = Math.min(lastX, Math.max(firstX, left[lane]));
			const x1 = Math.min(lastX, Math.max(firstX, right[lane]));
			covered ||= x0 !== x1 && y < bottom;
			spans.left[i] = x0;
			spans.right[i] = x1;
			spans.y[i] = y;
			if (!interpolate) continue;
			const x = x0 & ~7;
			spans.uvrg[i * 4] = uv[0] + y * uv[4] + x * uv[2];
			spans.uvrg[i * 4 + 1] = uv[1] + y * uv[5] + x * uv[3];
			spans.uvrg[i * 4 + 2] = rgb[0] + y * rgb[6] + x * rgb[3];
			spans.uvrg[i * 4 + 3] = rgb[1] + y * rgb[7] + x * rgb[4];
			spans.blue[i] = rgb[2] + y * rgb[8] + x * rgb[5];
		}
	}
	if (!covered) spans.count = 0;
}

function drawTriangle(software: GxGpuSoftwareState, commands: GxGpuCommandBufferView, index: number,
	state: number, a: Vertex, b: Vertex, c: Vertex, clipTop: number, clipBottom: number): void {
	if (gxGpuTriangleExceedsPrimitiveSize(a.x, a.y, b.x, b.y, c.x, c.y)) return;
	const determinant = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
	if (!determinant) return;
	const shiftX = gxGpuTriangleRasterShift(a.x, b.x, c.x);
	const shiftY = gxGpuTriangleRasterShift(a.y, b.y, c.y);
	const ext = commands.commandVramYAddressExtensionWord[index];
	const tl = commands.commandDrawingAreaTopLeftWord[index];
	const br = commands.commandDrawingAreaBottomRightWord[index];
	const left = Math.max(gxGpuDrawingAreaLeft(tl, br), Math.min(a.x, b.x, c.x) + shiftX);
	const right = Math.min(gxGpuDrawingAreaRightExclusive(tl, br), Math.max(a.x, b.x, c.x) + shiftX);
	const top = Math.max(clipTop, Math.min(a.y, b.y, c.y) + shiftY);
	const bottom = Math.min(clipBottom, Math.max(a.y, b.y, c.y) + shiftY);
	const skipped = commands.commandSkippedLineParity[index];
	const lineShift = skipped === GX_GPU_SKIPPED_LINE_NONE ? 0 : 1;
	const y = (top & 1) === skipped ? top + 1 : top;
	if (left >= right || y >= bottom) return;

	const spans = software.triangle;
	spans.count = (bottom - y + lineShift) >> lineShift;
	const interpolate = (state & (GxGpuBlockState.Texture | GxGpuBlockState.Shade)) !== 0;
	// GX anchors its Q12 planes in command order, before Y sorting.
	const uv = spans.uv;
	const rgb = spans.rgb;
	if (interpolate) {
		if (state & GxGpuBlockState.Texture) {
			uv[0] = gxGpuTextureU(a.texture); uv[1] = gxGpuTextureV(a.texture);
			uv[2] = gxGpuTextureU(b.texture); uv[3] = gxGpuTextureV(b.texture);
			uv[4] = gxGpuTextureU(c.texture); uv[5] = gxGpuTextureV(c.texture);
			gxGpuTriangleAttributePlane(uv, 0, GX_GPU_TRIANGLE_UV_COMPONENTS, determinant,
				a.x + shiftX, a.y + shiftY, b.x + shiftX, b.y + shiftY, c.x + shiftX, c.y + shiftY);
		}
		if (state & GxGpuBlockState.Shade) {
			rgb[0] = a.color & 255; rgb[1] = (a.color >>> 8) & 255; rgb[2] = (a.color >>> 16) & 255;
			rgb[3] = b.color & 255; rgb[4] = (b.color >>> 8) & 255; rgb[5] = (b.color >>> 16) & 255;
			rgb[6] = c.color & 255; rgb[7] = (c.color >>> 8) & 255; rgb[8] = (c.color >>> 16) & 255;
			gxGpuTriangleAttributePlane(rgb, 0, GX_GPU_TRIANGLE_COLOR_COMPONENTS, determinant,
				a.x + shiftX, a.y + shiftY, b.x + shiftX, b.y + shiftY, c.x + shiftX, c.y + shiftY);
		}
		spans.dx[0] = uv[2]; spans.dx[1] = uv[3];
		spans.dx[2] = rgb[3]; spans.dx[3] = rgb[4];
		spans.blueDx = rgb[5];
	}
	const flatColor = (state & (GxGpuBlockState.Modulate | GxGpuBlockState.Shade)) === GxGpuBlockState.Modulate ? a.color & 0xffffff : 0;
	if (b.y < a.y) { const other = a; a = b; b = other; }
	if (c.y < b.y) { const other = b; b = c; c = other; }
	if (b.y < a.y) { const other = a; a = b; b = other; }
	setupSpans(spans, a, b, c, shiftX, shiftY, y, bottom, 1 + lineShift, left, right, interpolate);
	if (spans.count === 0) return;

	software.blocks.select(software, state, flatColor, commands.commandMaskBitModeWord[index]);
	const cache = software.textureCache;
	if (state & GxGpuBlockState.Texture) {
		const texture = commands.words[commands.commandWordStart[index] + 2];
		cache.select(software, commands.commandDrawModeWord[index], texture, commands.commandTextureWindowWord[index], ext);
	}
	if (cache.invalidate(left, top, right, bottom, ext) && (state & GxGpuBlockState.Texture)) {
		cache.latch(software, left, top, right, bottom, ext,
			uv[0] + left * uv[2] + top * uv[4], uv[1] + left * uv[3] + top * uv[5], uv[2], uv[4], uv[3], uv[5]);
	}
	setupTriangleBlocks(software);
}

// PCSX-ReARMed prim_try_simplify_quad_t/gt: a one-texel difference
// needs one split per plane and axis at most. Use the Q12 transition,
// not a geometric midpoint. Only the UV direction controls flips.
function tryQuadSprite(software: GxGpuSoftwareState, commands: GxGpuCommandBufferView, index: number,
	state: number, a: Vertex, b: Vertex, c: Vertex, d: Vertex, clipTop: number, clipBottom: number): boolean {
	const dx = b.x - a.x, width = Math.abs(dx), height = c.y - a.y;
	const du = gxGpuTextureU(b.texture) - gxGpuTextureU(a.texture);
	const dv = gxGpuTextureV(c.texture) - gxGpuTextureV(a.texture);
	if (Math.abs(width - Math.abs(du)) > 1 || Math.abs(height - Math.abs(dv)) > 1 || !width || height <= 0) return false;
	if (a.y !== b.y || a.x !== c.x || c.y !== d.y || b.x !== d.x) return false;
	if (gxGpuTextureV(a.texture) !== gxGpuTextureV(b.texture) || gxGpuTextureU(a.texture) !== gxGpuTextureU(c.texture)
		|| gxGpuTextureV(c.texture) !== gxGpuTextureV(d.texture) || gxGpuTextureU(b.texture) !== gxGpuTextureU(d.texture)) return false;
	// All eight gain bits affect GX modulation, not only the top five.
	if ((state & GxGpuBlockState.Shade) && (((a.color ^ b.color) | (a.color ^ c.color) | (a.color ^ d.color)) & 0xffffff)) return false;

	const origin = dx < 0 ? b : a;
	const x = origin.x + gxGpuTriangleRasterShift(a.x, b.x, c.x);
	const y = origin.y + gxGpuTriangleRasterShift(a.y, b.y, c.y);
	const mode = commands.commandDrawModeWord[index];
	const ext = commands.commandVramYAddressExtensionWord[index];
	const format = gxGpuDrawModeTextureMode(mode);
	// A second triangle can sample the first one's writes. Keep separate
	// latches when the destination intersects the page or the palette.
	const xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1;
	const yMask = gxGpuVramYAddressMask(ext) & (software.vramWordMask >>> 10);
	if (gxGpuVramRunsOverlap(y, height, gxGpuDrawModeTexturePageBaseY(mode, ext), 256, yMask)
		&& gxGpuVramRunsOverlap(x, width, gxGpuDrawModeTexturePageBaseX(mode), 256 >>> gxGpuTextureWordShift(format), xMask)) return false;
	if (format < GX_GPU_TEXTURE_MODE_DIRECT16
		&& gxGpuVramRunsOverlap(y, height, gxGpuTextureClutBaseY(a.texture, ext), 1, yMask)
		&& gxGpuVramRunsOverlap(x, width, gxGpuTextureClutBaseX(a.texture), format === GX_GPU_TEXTURE_MODE_PALETTE4 ? 16 : 256, xMask)) return false;

	// Both planes start at the left edge, but ABC uses the top V
	// anchor and CBD the bottom. A residual of +1/2 advances the
	// texel; -1/2 still rounds up. Even with Q12 truncation the
	// total error is below 1.5 texels (at most 256 pixels per axis).
	const scale = GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE;
	const half = scale >> 1;
	const deltaU = dx < 0 ? -du : du;
	const stepU = deltaU < 0 ? -1 : 1, stepV = dv < 0 ? -1 : 1;
	const errorU = deltaU - stepU * width, errorV = dv - stepV * height;
	let split = width, upper = height, lower = height;
	if (errorU) {
		const rate = Math.abs(((deltaU * scale / width) | 0) - stepU * scale);
		split = 1 + (((half - (errorU > 0 ? 1 : 0)) / rate) | 0);
	}
	if (errorV) {
		const rate = Math.abs(((dv * scale / height) | 0) - stepV * scale);
		const first = 1 + (((half - (errorV > 0 ? 1 : 0)) / rate) | 0);
		const second = height - (((half - (errorV < 0 ? 1 : 0)) / rate) | 0);
		upper = Math.min(first, second);
		lower = Math.max(first, second);
	}

	let spriteMode = mode & ~(GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_X_FLIP | GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_Y_FLIP);
	if (stepU < 0) spriteMode |= GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_X_FLIP;
	if (stepV < 0) spriteMode |= GX_GPU_DRAW_MODE_TEXTURE_RECTANGLE_Y_FLIP;
	for (let row = 0; row < height; row = row ? height : lower) {
		const end = row ? height : upper;
		const v = gxGpuTextureV(origin.texture) + row * stepV + (row ? errorV : 0);
		for (let col = 0; col < width;) {
			const right = col ? width : split;
			const u = gxGpuTextureU(origin.texture) + col * stepU + (col ? errorU : 0);
			const texture = gxGpuPair16(u | (v << 8), gxGpuTextureAttribute(a.texture));
			drawGxGpuSoftwareSprite(software, commands, index, x + col, y + row,
				gxGpuPair16(right - col, end - row), true, texture, spriteMode);
			col = right;
		}
	}
	// Where rounding differs across the diagonal, let the original
	// triangles cover only the intervening rows.
	if (upper !== lower) {
		const top = Math.max(clipTop, y + upper), bottom = Math.min(clipBottom, y + lower);
		if (top < bottom) {
			drawTriangle(software, commands, index, state, a, b, c, top, bottom);
			drawTriangle(software, commands, index, state, c, b, d, top, bottom);
		}
	}
	return true;
}

export function drawGxGpuSoftwarePolygon(software: GxGpuSoftwareState, commands: GxGpuCommandBufferView, index: number): void {
	const start = commands.commandWordStart[index];
	const command = GX_GPU_GP0_COMMANDS[commands.commandOpcode[index]];
	const color = commands.words[start] & 0xffffff;
	const state = gxGpuBlockState(commands.commandOpcode[index], commands.commandDrawModeWord[index],
		commands.commandMaskBitModeWord[index], color);
	if (!(state & (GxGpuBlockState.Texture | GxGpuBlockState.Shade))) software.triangle.solid = gxGpuSoftwareRgb888WordToRgb555(color);
	const offset = commands.commandDrawingOffsetWord[index];
	const dx = gxGpuSigned11(offset);
	const dy = gxGpuDrawingOffsetY(offset);
	const vertices = software.triangle.vertices;
	const count = command.vertexCount;
	for (let i = 0; i < count; ++i) {
		const position = start + i * command.positionStride;
		const xy = commands.words[position + 1];
		const vertex = vertices[i];
		vertex.x = dx + gxGpuSigned11(xy);
		vertex.y = dy + gxGpuVertexY(xy);
		vertex.color = commands.words[start + i * command.colorStride];
		if (state & GxGpuBlockState.Texture) vertex.texture = commands.words[position + 2];
	}
	const ext = commands.commandVramYAddressExtensionWord[index];
	const tl = commands.commandDrawingAreaTopLeftWord[index];
	const br = commands.commandDrawingAreaBottomRightWord[index];
	const top = gxGpuDrawingAreaTop(tl, br, ext);
	const bottom = gxGpuDrawingAreaBottomExclusive(tl, br, ext);
	if (count === 4 && (state & GxGpuBlockState.Texture) && !gxGpuDrawModeDitherEnabled(commands.commandDrawModeWord[index])
		&& tryQuadSprite(software, commands, index, state, vertices[0], vertices[1], vertices[2], vertices[3], top, bottom)) return;
	drawTriangle(software, commands, index, state, vertices[0], vertices[1], vertices[2], top, bottom);
	if (count === 4) drawTriangle(software, commands, index, state, vertices[2], vertices[1], vertices[3], top, bottom);
}
