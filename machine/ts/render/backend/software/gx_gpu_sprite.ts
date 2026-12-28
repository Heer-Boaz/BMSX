import {
	GX_GPU_TEXTURE_MODE_DIRECT16,
	GX_GPU_TEXTURE_MODE_PALETTE4,
	gxGpuDrawingAreaBottomExclusive,
	gxGpuDrawingAreaLeft,
	gxGpuDrawingAreaRightExclusive,
	gxGpuDrawingAreaTop,
	gxGpuSigned11,
} from 'bmsx-spec/gx/gp0';
import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import { GX_GPU_SKIPPED_LINE_NONE, type GxGpuCommandBufferView } from '../../../machine/devices/gx/gpu_command_buffer';
import {
	GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE,
	gxGpuCommandRectangleHeight,
	gxGpuCommandRectangleWidth,
	gxGpuDrawingOffsetY,
	gxGpuDrawModeTextureRectangleXFlip,
	gxGpuDrawModeTextureRectangleYFlip,
	gxGpuTextureU,
	gxGpuTextureV,
	gxGpuVertexY,
} from '../gx_gpu_render_rules';
import { GX_GPU_BLOCK_BATCH, GX_GPU_BLOCK_PIXELS, GxGpuBlockState, gxGpuBlockState, type GxGpuBlockBuffer } from './gx_gpu_blocks';
import type { GxGpuSoftwareState } from './gx_gpu_state';
import { gxGpuSoftwareTextureOffset } from './gx_gpu_texture_cache';
import { gxGpuSoftwareRgb888WordToRgb555, gxGpuSoftwareVramIndex } from './gx_gpu_vram';

// Reuse the clipped sprite and its source-aligned row across GP0 commands.
export class GxGpuSprite {
	public x = 0;
	public y = 0;
	public rows = 0;
	public lineShift = 0;
	public u = 0;
	public v = 0;
	public flipX = 0;
	public dv = 0;
	public count = 0;
	public firstMask = 0;
	public lastMask = 0;
}

// Only the first and last column can project masked lanes outside a VRAM row.
function shiftEdge(queue: GxGpuBlockBuffer, palette8: boolean, column: number, rows: number, stride: number, shift: number): void {
	const left = shift > 0 ? shift : 0;
	const right = shift < 0 ? -shift : 0;
	const count = GX_GPU_BLOCK_PIXELS - left - right;
	const mask = ~(((~queue.drawMask[column] & 0xff) >>> left) << right);
	const words = palette8 ? queue.red : queue.samples;
	for (let row = 0; row < rows; ++row) {
		const block = column + row * stride;
		const offset = block * GX_GPU_BLOCK_PIXELS;
		queue.target[block] += shift;
		queue.drawMask[block] = mask;
		words.copyWithin(offset + right, offset + left, offset + left + count);
	}
}

function setupSolidSprite(software: GxGpuSoftwareState, pixel: number, phase: number, width: number): void {
	const sprite = software.sprite;
	const queue = software.blocks;
	let y = sprite.y;
	for (let row = 0; row < sprite.rows; ++row, y += 1 << sprite.lineShift) {
		const blocks = queue.reserve(software, sprite.count);
		const target = gxGpuSoftwareVramIndex(software, sprite.x, y);
		const first = blocks * GX_GPU_BLOCK_PIXELS;
		const end = first + sprite.count * GX_GPU_BLOCK_PIXELS;
		queue.pixels.fill(pixel, first, end);
		if (phase) queue.samples.fill(0xffff, first, first + phase);
		queue.samples.fill(0, first + phase, first + phase + width);
		if (sprite.lastMask) queue.samples.fill(0xffff, first + phase + width, end);
		for (let i = 0; i < sprite.count; ++i) queue.target[blocks + i] = target + i * GX_GPU_BLOCK_PIXELS;
	}
}

function setupDirectSprite(software: GxGpuSoftwareState): void {
	const sprite = software.sprite;
	const cache = software.textureCache;
	const queue = software.blocks;
	const step = sprite.flipX ? -1 : 1;
	const start = sprite.flipX ? 7 : 0;
	if (sprite.count === 1) {
		const u = (sprite.u ^ (sprite.flipX & ~7)) & cache.andX;
		const base = cache.directBase + ((cache.directX + u) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1)) + start;
		const mask = sprite.firstMask | sprite.lastMask;
		const right = GX_GPU_VRAM_X_ADDRESS_PERIOD - GX_GPU_BLOCK_PIXELS - sprite.x;
		const shift = sprite.x < 0 ? -sprite.x : Math.min(right, 0);
		let v = sprite.v;
		let y = sprite.y;
		let rows = sprite.rows;
		while (rows) {
			const run = Math.min(rows, GX_GPU_BLOCK_BATCH);
			const blocks = queue.reserve(software, run);
			for (let i = 0; i < run; ++i, y += 1 << sprite.lineShift, v += sprite.dv) {
				const block = blocks + i;
				const source = base + (v & cache.andY) * cache.directStride;
				queue.target[block] = (y * GX_GPU_VRAM_X_ADDRESS_PERIOD & software.vramWordMask) + sprite.x;
				queue.drawMask[block] = mask;
				for (let lane = 0; lane < GX_GPU_BLOCK_PIXELS; ++lane) {
					queue.samples[block * GX_GPU_BLOCK_PIXELS + lane] = cache.direct[source + lane * step];
				}
			}
			if (shift) shiftEdge(queue, false, blocks, run, 1, shift);
			rows -= run;
		}
		return;
	}
	for (let first = 0; first < sprite.count; first += GX_GPU_BLOCK_BATCH) {
		const count = Math.min(GX_GPU_BLOCK_BATCH, sprite.count - first);
		const x = sprite.x + first * GX_GPU_BLOCK_PIXELS;
		const right = GX_GPU_VRAM_X_ADDRESS_PERIOD - x - count * GX_GPU_BLOCK_PIXELS;
		const firstMask = first === 0 ? sprite.firstMask : 0;
		const lastMask = first + count === sprite.count ? sprite.lastMask : 0;
		const u0 = (sprite.u + first * GX_GPU_BLOCK_PIXELS) ^ (sprite.flipX & ~7);
		let v = sprite.v;
		let y = sprite.y;
		for (let row = 0; row < sprite.rows; ++row, y += 1 << sprite.lineShift, v += sprite.dv) {
			const blocks = queue.reserve(software, count);
			const pixels = cache.directBase + (v & cache.andY) * cache.directStride;
			const target = (y * GX_GPU_VRAM_X_ADDRESS_PERIOD & software.vramWordMask) + x;
			let mask = firstMask;
			for (let i = 0; i < count; ++i) {
				const dx = i * GX_GPU_BLOCK_PIXELS;
				const u = (u0 + dx * step) & cache.andX;
				const source = pixels + ((cache.directX + u) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1)) + start;
				const block = blocks + i;
				if (i + 1 === count) mask |= lastMask;
				queue.target[block] = target + dx;
				queue.drawMask[block] = mask;
				for (let lane = 0; lane < GX_GPU_BLOCK_PIXELS; ++lane) {
					queue.samples[block * GX_GPU_BLOCK_PIXELS + lane] = cache.direct[source + lane * step];
				}
				mask = 0;
			}
			if (x < 0) shiftEdge(queue, false, blocks, 1, 1, -x);
			if (right < 0) shiftEdge(queue, false, blocks + count - 1, 1, 1, right);
		}
	}
}

// A full tile supplies two blocks per row. Only a partly covered first
// or last tile can supply a single block. Fold E2 into both half-addresses.
function setupIndexedSprite(software: GxGpuSoftwareState, fourBit: boolean): void {
	const sprite = software.sprite;
	const cache = software.textureCache;
	const queue = software.blocks;
	const step = sprite.flipX ? -1 : 1;
	const start = sprite.flipX ? 7 : 0;
	let first = 0;
	while (first < sprite.count) {
		const u = sprite.u + first * GX_GPU_BLOCK_PIXELS;
		const width = (u & 8) || first + 1 === sprite.count ? 1 : 2;
		const x = sprite.x + first * GX_GPU_BLOCK_PIXELS;
		const right = GX_GPU_VRAM_X_ADDRESS_PERIOD - x - width * GX_GPU_BLOCK_PIXELS;
		const firstMask = first === 0 ? sprite.firstMask : 0;
		const lastMask = first + width === sprite.count ? sprite.lastMask : 0;
		const sourceX = (u ^ sprite.flipX) & cache.andX & ~7;
		const secondX = sourceX ^ (cache.andX & 8);
		const a = cache.indicesBase + gxGpuSoftwareTextureOffset(sourceX, 0) + start;
		const b = cache.indicesBase + gxGpuSoftwareTextureOffset(secondX, 0) + start;
		let v = sprite.v;
		let y = sprite.y;
		let rows = sprite.rows;
		while (rows) {
			const toEdge = sprite.dv < 0 ? v & 15 : ~v & 15;
			const run = Math.min(rows, (toEdge >>> sprite.lineShift) + 1);
			const blocks = queue.reserve(software, run * width);
			const tileY = (v & cache.andY & 0xf0) << 8;
			for (let r = 0; r < run; ++r, y += 1 << sprite.lineShift, v += sprite.dv) {
				const target = (y * GX_GPU_VRAM_X_ADDRESS_PERIOD & software.vramWordMask) + x;
				const offset = tileY + ((v & cache.andY & 15) << 4);
				for (let half = 0; half < width; ++half) {
					const block = blocks + r * width + half;
					const source = (half ? b : a) + offset;
					queue.target[block] = target + half * GX_GPU_BLOCK_PIXELS;
					queue.drawMask[block] = width === 1 ? firstMask | lastMask : half ? lastMask : firstMask;
					const dst = block * GX_GPU_BLOCK_PIXELS;
					if (fourBit) {
						for (let i = 0; i < GX_GPU_BLOCK_PIXELS; ++i) {
							queue.samples[dst + i] = cache.clut[cache.clutBase + cache.indices[source + i * step]];
						}
					} else {
						for (let i = 0; i < GX_GPU_BLOCK_PIXELS; ++i) queue.red[dst + i] = cache.indices[source + i * step];
					}
				}
			}
			if (x < 0) shiftEdge(queue, !fourBit, blocks, run, width, -x);
			if (right < 0) shiftEdge(queue, !fourBit, blocks + width - 1, run, width, right);
			rows -= run;
		}
		first += width;
	}
}

export function drawGxGpuSoftwareSprite(software: GxGpuSoftwareState, commands: GxGpuCommandBufferView, index: number): void {
	const start = commands.commandWordStart[index];
	const opcode = commands.commandOpcode[index];
	const xy = commands.words[start + 1];
	const size = commands.words[start + commands.drawSizeOffset[commands.commandDrawIndex[index]]];
	const offset = commands.commandDrawingOffsetWord[index];
	const x = gxGpuSigned11(gxGpuSigned11(offset) + gxGpuSigned11(xy));
	const y = gxGpuSigned11(gxGpuDrawingOffsetY(offset) + gxGpuVertexY(xy));
	const ext = commands.commandVramYAddressExtensionWord[index];
	const tl = commands.commandDrawingAreaTopLeftWord[index];
	const br = commands.commandDrawingAreaBottomRightWord[index];
	const left = Math.max(gxGpuDrawingAreaLeft(tl, br), x);
	const right = Math.min(gxGpuDrawingAreaRightExclusive(tl, br), x + gxGpuCommandRectangleWidth(opcode, size));
	const bottom = Math.min(gxGpuDrawingAreaBottomExclusive(tl, br, ext), y + gxGpuCommandRectangleHeight(opcode, size));
	let top = Math.max(gxGpuDrawingAreaTop(tl, br, ext), y);
	const skipped = commands.commandSkippedLineParity[index];
	if ((top & 1) === skipped) ++top;
	if (left >= right || top >= bottom) return;

	const lineShift = skipped === GX_GPU_SKIPPED_LINE_NONE ? 0 : 1;
	const mode = commands.commandDrawModeWord[index];
	const mask = commands.commandMaskBitModeWord[index];
	const color = commands.words[start] & 0xffffff;
	let state = gxGpuBlockState(opcode, mode, mask, false);
	if (color === 0x808080) state &= ~GxGpuBlockState.Modulate;
	software.blocks.select(software, state, state & GxGpuBlockState.Modulate ? color : 0, mask);
	const sprite = software.sprite;
	sprite.y = top;
	sprite.rows = ((bottom - top - 1) >>> lineShift) + 1;
	sprite.lineShift = lineShift;
	const cache = software.textureCache;
	let phase: number;
	if (state & GxGpuBlockState.Texture) {
		const texture = commands.words[start + 2];
		const du = gxGpuDrawModeTextureRectangleXFlip(mode) ? -1 : 1;
		const dv = gxGpuDrawModeTextureRectangleYFlip(mode) ? -1 : 1;
		const u = gxGpuTextureU(texture) + (left - x) * du;
		const v = gxGpuTextureV(texture) + (top - y) * dv;
		cache.select(software, mode, texture, commands.commandTextureWindowWord[index], ext);
		cache.latch(software, left, top, right, bottom, ext,
			u * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE, v * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE,
			du * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE, 0, 0, dv * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE);
		sprite.flipX = du < 0 ? 255 : 0;
		phase = (u ^ sprite.flipX) & 7;
		sprite.u = (u ^ sprite.flipX) & ~7;
		sprite.v = v;
		sprite.dv = dv * (1 << lineShift);
	} else {
		cache.invalidate(left, top, right, bottom, ext);
		if (!(state & (GxGpuBlockState.Blend | GxGpuBlockState.CheckMask))) {
			const pixel = gxGpuSoftwareRgb888WordToRgb555(color) | software.blocks.mask;
			let y = top;
			for (let row = 0; row < sprite.rows; ++row, y += 1 << lineShift) {
				const target = gxGpuSoftwareVramIndex(software, left, y);
				software.vram.fill(pixel, target, target + right - left);
			}
			return;
		}
		phase = Math.max(0, left + ((right - left + 7) & ~7) - GX_GPU_VRAM_X_ADDRESS_PERIOD);
	}
	const end = phase + right - left;
	sprite.x = left - phase;
	sprite.count = (end + 7) >>> 3;
	sprite.firstMask = (1 << phase) - 1;
	sprite.lastMask = (0xff << (((end - 1) & 7) + 1)) & 0xff;
	const textureMode = state >>> GxGpuBlockState.TextureShift & 3;
	if (!(state & GxGpuBlockState.Texture)) setupSolidSprite(software, gxGpuSoftwareRgb888WordToRgb555(color), phase, right - left);
	else if (textureMode < GX_GPU_TEXTURE_MODE_DIRECT16) setupIndexedSprite(software, textureMode === GX_GPU_TEXTURE_MODE_PALETTE4);
	else setupDirectSprite(software);
}
