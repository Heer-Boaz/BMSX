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
	gxGpuSoftwareBlendRgb555,
	gxGpuSoftwareDitherOffset,
	gxGpuSoftwareTextureModulationChannel5,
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
	Sprite = 1024,
}

export function gxGpuBlockState(opcode: number, drawMode: number, maskBitMode: number, polygon: boolean): number {
	let state = gxGpuMaskBitCheckBeforeDraw(maskBitMode) ? GxGpuBlockState.CheckMask : 0;
	if (gxGpuCommandSemiTransparencyEnabled(opcode)) {
		state |= GxGpuBlockState.Blend | (gxGpuDrawModeTransparencyMode(drawMode) << GxGpuBlockState.BlendShift);
	}
	const textured = gxGpuCommandTextureEnabled(opcode);
	const raw = textured && gxGpuCommandRawTextureEnabled(opcode);
	if (textured) {
		state |= GxGpuBlockState.Texture | (gxGpuDrawModeTextureMode(drawMode) << GxGpuBlockState.TextureShift);
		if (!raw) state |= GxGpuBlockState.Modulate;
	}
	if (polygon) {
		if (!raw && gxGpuCommandGouraud(opcode)) state |= GxGpuBlockState.Shade;
		if (gxGpuDitheredPolygon(drawMode, opcode)) state |= GxGpuBlockState.Dither;
	} else {
		state |= GxGpuBlockState.Sprite;
	}
	return state;
}

// Parallel typed arrays keep the block queue free of per-pixel and per-block
// objects. The address storage is reused for RGB555 words or solid coverage.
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

export function setupTriangleBlocks(software: GxGpuSoftwareState): void {
	const queue = software.blocks;
	const spans = software.triangle;
	const cache = software.textureCache;
	const state = queue.state;
	const textured = (state & GxGpuBlockState.Texture) !== 0;
	const shaded = (state & GxGpuBlockState.Shade) !== 0;
	const dithered = (state & GxGpuBlockState.Dither) !== 0;
	const swizzled = (state >>> GxGpuBlockState.TextureShift & 3) < GX_GPU_TEXTURE_MODE_DIRECT16;
	const direct = !textured && (state & (GxGpuBlockState.Blend | GxGpuBlockState.CheckMask)) === 0;
	const dx = spans.dx;
	for (let row = 0; row < spans.count; ++row) {
		const x = spans.left[row] & ~7;
		const y = spans.y[row];
		const target = gxGpuSoftwareVramIndex(software, x, y);
		const count = spans.blocks[row];
		const attr = row * 4;
		const firstBlock = direct ? 0 : queue.reserve(software, count);
		let drawMask = (1 << (spans.left[row] & 7)) - 1;
		for (let i = 0; i < count; ++i) {
			if (i + 1 === count) drawMask |= spans.rightMask[row];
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
					const r = Math.min(255, ((spans.uvrg[attr + 2] + pos * dx[2]) >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS & 255) + dither);
					const g = Math.min(255, ((spans.uvrg[attr + 3] + pos * dx[3]) >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS & 255) + dither);
					const b = Math.min(255, ((spans.blue[row] + pos * spans.blueDx) >>> GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_BITS & 255) + dither);
					const pixel = (r >>> 3) | ((g >>> 3) << 5) | ((b >>> 3) << 10);
					const keep = drawMask & (1 << lane);
					if (direct) {
						if (!keep) software.vram[offset + lane] = pixel | queue.mask;
					} else {
						queue.samples[dst] = keep ? 0xffff : 0;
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
			const r = gxGpuSoftwareTextureModulationChannel5(texture & 31, shaded ? queue.red[index] : color & 255, dither);
			const g = gxGpuSoftwareTextureModulationChannel5(texture >>> 5 & 31, shaded ? queue.green[index] : color >>> 8 & 255, dither);
			const b = gxGpuSoftwareTextureModulationChannel5(texture >>> 10 & 31, shaded ? queue.blue[index] : color >>> 16, dither);
			const pixel = (texture & 0x8000) | r | (g << 5) | (b << 10);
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
			const keep = textured ? queue.samples[index] === 0 || (mask & (1 << lane)) : queue.samples[index];
			const dst = software.vram[target + lane];
			if (keep || (check && (dst & 0x8000))) continue;
			let pixel = pixels[index];
			if (blend && (!textured || (pixel & 0x8000))) {
				pixel = gxGpuSoftwareBlendRgb555(pixel, dst, mode) | (pixel & 0x8000);
			}
			software.vram[target + lane] = pixel | queue.mask;
		}
	}
}
