import { GX_GPU_TEXTURE_MODE_DIRECT16, GX_GPU_TEXTURE_MODE_PALETTE8 } from 'bmsx-spec/gx/gp0';
import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import {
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

// Coverage depends on the block origin (framebuffer or texture aligned).
export function gxGpuBlockRightMask(end: number): number {
	return (0xff << (((end - 1) & 7) + 1)) & 0xff;
}

export const enum GxGpuBlockState {
	Modulate = 1,
	Blend = 2,
	Texture = 4,
	CheckMask = 8,
	BlendShift = 4,
	TextureShift = 6,
	Dither = 256,
	Shade = 512,
	Sprite = 1024,
}

export function gxGpuBlockState(opcode: number, drawMode: number, maskBitMode: number, polygon: boolean, color: number): number {
	let state = gxGpuMaskBitCheckBeforeDraw(maskBitMode) ? GxGpuBlockState.CheckMask : 0;
	if (gxGpuCommandSemiTransparencyEnabled(opcode)) {
		state |= GxGpuBlockState.Blend | (gxGpuDrawModeTransparencyMode(drawMode) << GxGpuBlockState.BlendShift);
	}
	const textured = gxGpuCommandTextureEnabled(opcode);
	const gouraud = polygon && gxGpuCommandGouraud(opcode);
	// A neutral factor produces 8 * texel before the GX 0..7 dither.
	// Unlike signed PSX dither, it cannot change the high five bits.
	const raw = textured && (gxGpuCommandRawTextureEnabled(opcode) || (!gouraud && color === 0x808080));
	if (textured) {
		state |= GxGpuBlockState.Texture | (gxGpuDrawModeTextureMode(drawMode) << GxGpuBlockState.TextureShift);
		if (!raw) state |= GxGpuBlockState.Modulate;
	}
	if (polygon && !raw) {
		if (gouraud) state |= GxGpuBlockState.Shade;
		if (gxGpuDitheredPolygon(drawMode, opcode)) state |= GxGpuBlockState.Dither;
	} else if (!polygon) {
		state |= GxGpuBlockState.Sprite;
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
			if (!(this.state & GxGpuBlockState.Sprite)) {
				textureTriangleBlocks(software);
			} else if (((this.state >>> GxGpuBlockState.TextureShift) & 3) === GX_GPU_TEXTURE_MODE_PALETTE8) {
				const cache = software.textureCache;
				const count = this.count * GX_GPU_BLOCK_PIXELS;
				for (let i = 0; i < count; ++i) this.samples[i] = cache.clut[cache.clutBase + this.red[i]];
			}
			if (this.state & GxGpuBlockState.Modulate) shadeBlocks(software, blend);
		}
		if (blend || !(this.state & GxGpuBlockState.Modulate)) blendBlocks(software);
		this.count = 0;
	}
}

// A flat, opaque span starts at its first covered word. E6 applies at the
// store, without staging a row of identical source blocks.
function setupOpaqueTriangle(software: GxGpuSoftwareState, check: boolean): void {
	const spans = software.triangle;
	const vram = software.vram;
	const word = spans.solid | software.blocks.mask;
	for (let row = 0; row < spans.count; ++row) {
		if (spans.left[row] === spans.right[row]) continue;
		const target = gxGpuSoftwareVramIndex(software, spans.left[row], spans.y[row]);
		const end = target + spans.right[row] - spans.left[row];
		if (check) {
			for (let i = target; i < end; ++i) gxGpuSoftwareWriteRgb555(vram, i, word, false, 0, 0x8000, 0);
		} else vram.fill(word, target, end);
	}
}

export function setupTriangleBlocks(software: GxGpuSoftwareState): void {
	const queue = software.blocks;
	const spans = software.triangle;
	const cache = software.textureCache;
	const state = queue.state;
	const textured = (state & GxGpuBlockState.Texture) !== 0;
	const shaded = (state & GxGpuBlockState.Shade) !== 0;
	const flat = !textured && !shaded;
	if (flat && !(state & GxGpuBlockState.Blend)) {
		setupOpaqueTriangle(software, (state & GxGpuBlockState.CheckMask) !== 0);
		return;
	}
	const dithered = (state & GxGpuBlockState.Dither) !== 0;
	const swizzled = (state >>> GxGpuBlockState.TextureShift & 3) < GX_GPU_TEXTURE_MODE_DIRECT16;
	const direct = !textured && !(state & GxGpuBlockState.Blend);
	const check = (state & GxGpuBlockState.CheckMask) ? 0x8000 : 0;
	const dx = spans.dx;
	for (let row = 0; row < spans.count; ++row) {
		if (spans.left[row] === spans.right[row]) continue;
		const x = spans.left[row] & ~7;
		const y = spans.y[row];
		const target = gxGpuSoftwareVramIndex(software, x, y);
		const phase = spans.left[row] - x;
		const count = (spans.right[row] - x + 7) >>> 3;
		const rightMask = gxGpuBlockRightMask(spans.right[row]);
		const attr = row * 4;
		const firstBlock = direct ? 0 : queue.reserve(software, count);
		let drawMask = (1 << phase) - 1;
		if (flat) {
			const first = firstBlock * GX_GPU_BLOCK_PIXELS;
			const end = first + count * GX_GPU_BLOCK_PIXELS;
			queue.pixels.fill(spans.solid, first, end);
			for (let i = 0; i < count; ++i) {
				if (i + 1 === count) drawMask |= rightMask;
				queue.target[firstBlock + i] = target + i * GX_GPU_BLOCK_PIXELS;
				queue.drawMask[firstBlock + i] = drawMask;
				drawMask = 0;
			}
			continue;
		}
		for (let i = 0; i < count; ++i) {
			if (i + 1 === count) drawMask |= rightMask;
			const offset = target + i * GX_GPU_BLOCK_PIXELS;
			const block = firstBlock + i;
			if (!direct) {
				queue.target[block] = offset;
				queue.drawMask[block] = drawMask;
			}
			for (let lane = 0; lane < GX_GPU_BLOCK_PIXELS; ++lane) {
				const pos = i * GX_GPU_BLOCK_PIXELS + lane;
				const dst = block * GX_GPU_BLOCK_PIXELS + lane;
				if (textured) {
					const u = ((spans.uvrg[attr] + pos * dx[0]) >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS) & cache.andX;
					const v = ((spans.uvrg[attr + 1] + pos * dx[1]) >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS) & cache.andY;
					if (swizzled) queue.samples[dst] = gxGpuSoftwareTextureOffset(u, v);
					else queue.addresses[dst] = ((cache.directX + u) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1)) + v * cache.directStride;
					if (shaded) {
						queue.red[dst] = (spans.uvrg[attr + 2] + pos * dx[2]) >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
						queue.green[dst] = (spans.uvrg[attr + 3] + pos * dx[3]) >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
						queue.blue[dst] = (spans.blue[row] + pos * spans.blueDx) >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS;
					}
				} else {
					const dither = dithered ? gxGpuSoftwareDitherOffset(x + pos, y) : 0;
					const pixel = gxGpuSoftwareShadeRgb555(
						(spans.uvrg[attr + 2] + pos * dx[2]) >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS & 255,
						(spans.uvrg[attr + 3] + pos * dx[3]) >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS & 255,
						(spans.blue[row] + pos * spans.blueDx) >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS & 255,
						dither);
					const keep = drawMask & (1 << lane);
					if (direct) {
						if (!keep) gxGpuSoftwareWriteRgb555(software.vram, offset + lane, pixel, false, 0, check, queue.mask);
					} else {
						queue.pixels[dst] = pixel;
					}
				}
			}
			drawMask = 0;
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
