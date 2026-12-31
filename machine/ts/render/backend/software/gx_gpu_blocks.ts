import { GX_GPU_TEXTURE_MODE_DIRECT16 } from 'bmsx-spec/gx/gp0';
import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import {
	GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK,
	GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS,
	gxGpuCommandGouraud,
	gxGpuCommandRawTextureEnabled,
	gxGpuCommandSemiTransparencyEnabled,
	gxGpuCommandTextureEnabled,
	gxGpuDitheredPolygon,
	gxGpuDrawModeTextureMode,
	gxGpuDrawModeTransparencyMode,
	gxGpuMaskBitCheckBeforeDraw,
	gxGpuMaskBitSetWhileDrawing,
} from '../gx_gpu_render_rules';
import type { GxGpuSoftwareState } from './gx_gpu_state';
import { gxGpuSoftwareTextureOffset } from './gx_gpu_texture_cache';
import {
	gxGpuSoftwareWriteRgb555,
	gxGpuSoftwareShadeRgb555,
	gxGpuSoftwareDitherOffset,
	gxGpuSoftwareModulateTexture,
	gxGpuSoftwareVramIndex,
} from './gx_gpu_vram';

export const GX_GPU_BLOCK_PIXELS = 8;
export const GX_GPU_BLOCK_BATCH = 64;
const GX_GPU_BLOCK_ROW = GX_GPU_VRAM_X_ADDRESS_PERIOD / GX_GPU_BLOCK_PIXELS;
const LANES = GX_GPU_BLOCK_ROW * GX_GPU_BLOCK_PIXELS;

export const enum GxGpuBlockState {
	Modulate = 1,
	Blend = 2,
	Texture = 4,
	CheckMask = 8,
	BlendShift = 4,
	TextureShift = 6,
	Dither = 256,
	Shade = 512,
}

export function gxGpuBlockState(opcode: number, drawMode: number, maskBitMode: number, color: number): number {
	let state = gxGpuMaskBitCheckBeforeDraw(maskBitMode) ? GxGpuBlockState.CheckMask : 0;
	if (gxGpuCommandSemiTransparencyEnabled(opcode)) {
		state |= GxGpuBlockState.Blend | (gxGpuDrawModeTransparencyMode(drawMode) << GxGpuBlockState.BlendShift);
	}
	const textured = gxGpuCommandTextureEnabled(opcode);
	const gouraud = gxGpuCommandGouraud(opcode);
	// A neutral factor produces 8 * texel before the GX 0..7 dither.
	// Unlike signed PSX dither, it cannot change the high five bits.
	const raw = textured && (gxGpuCommandRawTextureEnabled(opcode) || (!gouraud && color === 0x808080));
	if (textured) {
		state |= GxGpuBlockState.Texture | (gxGpuDrawModeTextureMode(drawMode) << GxGpuBlockState.TextureShift);
		if (!raw) state |= GxGpuBlockState.Modulate;
	}
	if (!raw) {
		if (gouraud) state |= GxGpuBlockState.Shade;
		if (gxGpuDitheredPolygon(drawMode, opcode)) state |= GxGpuBlockState.Dither;
	}
	return state;
}

// Parallel typed arrays keep the block queue free of per-pixel and per-block
// objects. The address storage is reused for RGB555 words; drawMask holds coverage.
export class GxGpuBlockBuffer {
	public readonly addresses = new Uint32Array(LANES);
	// The direct gather narrows in order, never touching an unread address.
	public readonly samples = new Uint16Array(this.addresses.buffer, 0, LANES);
	public readonly red = new Uint8Array(LANES);
	public readonly green = new Uint8Array(LANES);
	public readonly blue = new Uint8Array(LANES);
	public readonly pixels = new Uint16Array(LANES);
	public readonly drawMask = new Uint8Array(GX_GPU_BLOCK_ROW);
	public readonly target = new Uint32Array(GX_GPU_BLOCK_ROW);
	public count = 0;
	public state = 0;
	public color = 0;
	public mask = 0;

	public select(software: GxGpuSoftwareState, state: number, flatColor: number, maskBitMode: number): void {
		const mask = gxGpuMaskBitSetWhileDrawing(maskBitMode) ? 0x8000 : 0;
		if (this.state !== state || this.color !== flatColor || this.mask !== mask) {
			this.flush(software);
			this.state = state;
			this.color = flatColor;
			this.mask = mask;
		}
	}

	public reserve(software: GxGpuSoftwareState, size: number): number {
		if (this.count + size > GX_GPU_BLOCK_BATCH) this.flush(software);
		const first = this.count;
		this.count += size;
		return first;
	}

	public flush(software: GxGpuSoftwareState): void {
		if (this.count === 0) return;
		const blend = (this.state & GxGpuBlockState.Blend) !== 0;
		if (this.state & GxGpuBlockState.Texture) {
			textureTriangleBlocks(software);
			if (this.state & GxGpuBlockState.Modulate) shadeBlocks(software, blend);
		}
		if (blend || !(this.state & GxGpuBlockState.Modulate)) blendBlocks(software);
		this.count = 0;
	}
}

// One word across a span. E6 applies at the store, without staging a row
// of identical source blocks.
function fillSpan(vram: Uint16Array, word: number, target: number, end: number, check: number): void {
	if (check) {
		for (let i = target; i < end; ++i) gxGpuSoftwareWriteRgb555(vram, i, word, false, 0, check, 0);
	} else vram.fill(word, target, end);
}

function setupOpaqueTriangle(software: GxGpuSoftwareState, check: number): void {
	const spans = software.triangle;
	const word = spans.solid | software.blocks.mask;
	for (let row = 0; row < spans.count; ++row) {
		const left = spans.left[row], right = spans.right[row];
		if (left === right) continue;
		const target = gxGpuSoftwareVramIndex(software, left, spans.y[row]);
		fillSpan(software.vram, word, target, target + right - left, check);
	}
}

// Queues the blocks of a span with the coverage of both edges.
function reserveSpan(software: GxGpuSoftwareState, left: number, right: number, y: number): number {
	const queue = software.blocks;
	const x = left & ~7;
	const target = gxGpuSoftwareVramIndex(software, x, y);
	const count = (right - x + 7) >>> 3;
	const first = queue.reserve(software, count);
	for (let i = 0; i < count; ++i) {
		queue.target[first + i] = target + i * GX_GPU_BLOCK_PIXELS;
		queue.drawMask[first + i] = 0;
	}
	queue.drawMask[first] = (1 << (left - x)) - 1;
	// An exclusive end at the block boundary leaves all eight lanes writable.
	queue.drawMask[first + count - 1] |= 0xff << (((right - 1) & 7) + 1);
	return first;
}

function shadeAttributes(r: number, g: number, b: number, dither: number): number {
	return gxGpuSoftwareShadeRgb555(r >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS,
		g >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS, b >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS, dither);
}

// An opaque pixel goes straight to VRAM, a blended one to its block. A
// gradient that only runs down the screen has one colour per span, which
// dithering turns into a pattern of four words.
function setupShadedTriangle(software: GxGpuSoftwareState, blend: boolean, check: number): void {
	const queue = software.blocks;
	const spans = software.triangle;
	const dithered = (queue.state & GxGpuBlockState.Dither) !== 0;
	const pixels = blend ? queue.pixels : software.vram;
	const mask = blend ? 0 : queue.mask;
	const dr = spans.dx[2], dg = spans.dx[3], db = spans.blueDx;
	const level = (dr | dg | db) === 0;
	for (let row = 0; row < spans.count; ++row) {
		const left = spans.left[row], right = spans.right[row];
		if (left === right) continue;
		const y = spans.y[row];
		const phase = left & 7;
		// The 20-bit sums wrap, so they stay small integers while they advance.
		let r = (spans.uvrg[row * 4 + 2] + phase * dr) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
		let g = (spans.uvrg[row * 4 + 3] + phase * dg) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
		let b = (spans.blue[row] + phase * db) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
		const target = blend
			? reserveSpan(software, left, right, y) * GX_GPU_BLOCK_PIXELS + phase
			: gxGpuSoftwareVramIndex(software, left, y);
		const end = target + right - left;
		if (level && !dithered) {
			fillSpan(pixels, shadeAttributes(r, g, b, 0) | mask, target, end, check);
		} else if (level) {
			for (let lane = 0; lane < 4; ++lane) {
				const word = shadeAttributes(r, g, b, gxGpuSoftwareDitherOffset(left + lane, y)) | mask;
				for (let i = target + lane; i < end; i += 4) gxGpuSoftwareWriteRgb555(pixels, i, word, false, 0, check, 0);
			}
		} else {
			for (let i = target, x = left; i < end; ++i, ++x) {
				const pixel = shadeAttributes(r, g, b, dithered ? gxGpuSoftwareDitherOffset(x, y) : 0);
				gxGpuSoftwareWriteRgb555(pixels, i, pixel, false, 0, check, mask);
				r = (r + dr) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
				g = (g + dg) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
				b = (b + db) & GX_GPU_TRIANGLE_ATTRIBUTE_ACCUMULATOR_MASK;
			}
		}
	}
}

function setupFlatBlocks(software: GxGpuSoftwareState): void {
	const queue = software.blocks;
	const spans = software.triangle;
	for (let row = 0; row < spans.count; ++row) {
		const left = spans.left[row], right = spans.right[row];
		if (left === right) continue;
		const first = reserveSpan(software, left, right, spans.y[row]);
		queue.pixels.fill(spans.solid, first * GX_GPU_BLOCK_PIXELS, queue.count * GX_GPU_BLOCK_PIXELS);
	}
}

export function setupTriangleBlocks(software: GxGpuSoftwareState): void {
	const queue = software.blocks;
	const spans = software.triangle;
	const cache = software.textureCache;
	const state = queue.state;
	const shaded = (state & GxGpuBlockState.Shade) !== 0;
	if (!(state & GxGpuBlockState.Texture)) {
		const blend = (state & GxGpuBlockState.Blend) !== 0;
		// Blending reads VRAM at the flush, and applies E6 there.
		const check = !blend && (state & GxGpuBlockState.CheckMask) ? 0x8000 : 0;
		if (shaded) setupShadedTriangle(software, blend, check);
		else if (blend) setupFlatBlocks(software);
		else setupOpaqueTriangle(software, check);
		return;
	}
	const swizzled = (state >>> GxGpuBlockState.TextureShift & 3) < GX_GPU_TEXTURE_MODE_DIRECT16;
	const dx = spans.dx;
	for (let row = 0; row < spans.count; ++row) {
		const left = spans.left[row], right = spans.right[row];
		if (left === right) continue;
		const attr = row * 4;
		const first = reserveSpan(software, left, right, spans.y[row]) * GX_GPU_BLOCK_PIXELS;
		const end = queue.count * GX_GPU_BLOCK_PIXELS;
		for (let dst = first; dst < end; ++dst) {
			const pos = dst - first;
			const u = ((spans.uvrg[attr] + pos * dx[0]) >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS) & cache.andX;
			const v = ((spans.uvrg[attr + 1] + pos * dx[1]) >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS) & cache.andY;
			if (swizzled) queue.samples[dst] = gxGpuSoftwareTextureOffset(u, v);
			else queue.addresses[dst] = ((cache.directX + u) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1)) + v * cache.directStride;
			if (shaded) {
				queue.red[dst] = (spans.uvrg[attr + 2] + pos * dx[2]) >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
				queue.green[dst] = (spans.uvrg[attr + 3] + pos * dx[3]) >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
				queue.blue[dst] = (spans.blue[row] + pos * spans.blueDx) >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
			}
		}
	}
}

function textureTriangleBlocks(software: GxGpuSoftwareState): void {
	const cache = software.textureCache;
	const queue = software.blocks;
	const samples = queue.samples;
	const count = queue.count * GX_GPU_BLOCK_PIXELS;
	if ((queue.state >>> GxGpuBlockState.TextureShift & 3) < GX_GPU_TEXTURE_MODE_DIRECT16) {
		for (let i = 0; i < count; ++i) {
			samples[i] = cache.clut[cache.clutBase + cache.indices[cache.indicesBase + samples[i]]];
		}
	} else {
		for (let i = 0; i < count; ++i) samples[i] = cache.direct[cache.directBase + queue.addresses[i]];
	}
}

function shadeBlocks(software: GxGpuSoftwareState, blend: boolean): void {
	const queue = software.blocks;
	const color = queue.color;
	const shaded = (queue.state & GxGpuBlockState.Shade) !== 0;
	const dithered = (queue.state & GxGpuBlockState.Dither) !== 0;
	const check = (queue.state & GxGpuBlockState.CheckMask) !== 0;
	for (let i = 0; i < queue.count; ++i) {
		const target = queue.target[i];
		const mask = queue.drawMask[i];
		for (let lane = 0; lane < GX_GPU_BLOCK_PIXELS; ++lane) {
			const index = i * GX_GPU_BLOCK_PIXELS + lane;
			const texture = queue.samples[index];
			const dither = dithered ? gxGpuSoftwareDitherOffset(lane, target >>> 10) : 0;
			const rgb = shaded ? queue.red[index] | (queue.green[index] << 8) | (queue.blue[index] << 16) : color;
			const pixel = gxGpuSoftwareModulateTexture(texture, rgb, dither);
			if (blend) queue.pixels[index] = pixel;
			else if (texture !== 0 && !(mask & (1 << lane)) && (!check || !(software.vram[target + lane] & 0x8000))) {
				software.vram[target + lane] = pixel | queue.mask;
			}
		}
	}
}

function blendBlocks(software: GxGpuSoftwareState): void {
	const queue = software.blocks;
	const textured = (queue.state & GxGpuBlockState.Texture) !== 0;
	const blend = (queue.state & GxGpuBlockState.Blend) !== 0;
	const check = (queue.state & GxGpuBlockState.CheckMask) !== 0;
	const mode = (queue.state >>> GxGpuBlockState.BlendShift) & 3;
	const pixels = textured && !(queue.state & GxGpuBlockState.Modulate) ? queue.samples : queue.pixels;
	for (let i = 0; i < queue.count; ++i) {
		const target = queue.target[i];
		const mask = queue.drawMask[i];
		for (let lane = 0; lane < GX_GPU_BLOCK_PIXELS; ++lane) {
			const index = i * GX_GPU_BLOCK_PIXELS + lane;
			if ((mask & (1 << lane)) || (textured && queue.samples[index] === 0)) continue;
			const pixel = pixels[index];
			gxGpuSoftwareWriteRgb555(software.vram, target + lane, pixel, blend && (!textured || (pixel & 0x8000) !== 0), mode, check ? 0x8000 : 0, queue.mask);
		}
	}
}
