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
	gxGpuCommandRawTextureEnabled,
	gxGpuCommandRectangleHeight,
	gxGpuCommandRectangleWidth,
	gxGpuCommandSemiTransparencyEnabled,
	gxGpuCommandTextureEnabled,
	gxGpuDrawingOffsetY,
	gxGpuDrawModeTextureMode,
	gxGpuDrawModeTextureRectangleXFlip,
	gxGpuDrawModeTextureRectangleYFlip,
	gxGpuDrawModeTransparencyMode,
	gxGpuMaskBitCheckBeforeDraw,
	gxGpuMaskBitSetWhileDrawing,
	gxGpuTextureU,
	gxGpuTextureV,
	gxGpuVertexY,
} from '../gx_gpu_render_rules';
import { GX_GPU_BLOCK_PIXELS, GxGpuBlockState, gxGpuBlockState, type GxGpuBlockBuffer } from './gx_gpu_blocks';
import type { GxGpuSoftwareState } from './gx_gpu_state';
import { gxGpuSoftwareTextureOffset } from './gx_gpu_texture_cache';
import {
	gxGpuSoftwareModulateTexture,
	gxGpuSoftwareReadTexel,
	gxGpuSoftwareRgb888WordToRgb555,
	gxGpuSoftwareVramIndex,
	gxGpuSoftwareWriteRgb555,
} from './gx_gpu_vram';

// Reuse the clipped sprite and its source-aligned row across GP0 commands.
export class GxGpuSprite {
	public x = 0;
	public y = 0;
	public width = 0;
	public rows = 0;
	public lineShift = 0;
	public u = 0;
	public v = 0;
	public flipX = 0;
	public dv = 0;
	public modulation = 0;
	public solid = 0;
	public check = 0;
	public mask = 0;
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

// Only indexed sprites need the staged swizzled tile walk. A solid
// tile or a direct run goes straight from source to the final write.
function drawLinearSprite(software: GxGpuSoftwareState, textured: boolean, modulate: boolean, blend: boolean, mode: number): void {
	const sprite = software.sprite;
	const cache = software.textureCache;
	const flip = textured && sprite.flipX !== 0;
	const step = flip ? -1 : 1;
	const check = sprite.check, mask = sprite.mask;
	const pitch = GX_GPU_VRAM_X_ADDRESS_PERIOD << sprite.lineShift;
	const targetBase = gxGpuSoftwareVramIndex(software, sprite.x, sprite.y);
	if (!textured && !blend && !check) {
		let offset = targetBase;
		for (let rows = sprite.rows; rows; --rows, offset += pitch) {
			const target = offset & software.vramWordMask;
			software.vram.fill(sprite.solid | mask, target, target + sprite.width);
		}
		return;
	}
	const period = (cache.andX + 1) & ~cache.andX;
	for (let left = 0; left < sprite.width;) {
		let count = sprite.width - left;
		let start = 0;
		if (textured) {
			const u = sprite.u + left;
			start = (cache.directX + ((u ^ sprite.flipX) & cache.andX)) & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1);
			count = Math.min(count, period - (u & (period - 1)));
			count = Math.min(count, flip ? start + 1 : GX_GPU_VRAM_X_ADDRESS_PERIOD - start);
		}
		let offset = targetBase + left;
		let v = sprite.v;
		for (let rows = sprite.rows; rows; --rows, offset += pitch) {
			const target = offset & software.vramWordMask;
			let source = 0;
			if (textured) {
				source = cache.directBase + (v & cache.andY) * cache.directStride + start;
				v += sprite.dv;
			}
			for (let x = 0; x < count; ++x) {
				let pixel: number;
				if (textured) {
					pixel = cache.direct[source + x * step];
					if (!pixel) continue;
					if (modulate) pixel = gxGpuSoftwareModulateTexture(pixel, sprite.modulation, 0);
				} else pixel = sprite.solid;
				gxGpuSoftwareWriteRgb555(software.vram, target + x, pixel, blend && (!textured || (pixel & 0x8000) !== 0), mode, check, mask);
			}
		}
		left += count;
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
	const x = gxGpuSigned11(offset + xy);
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
	const textured = gxGpuCommandTextureEnabled(opcode);
	const modulate = textured && !gxGpuCommandRawTextureEnabled(opcode) && color !== 0x808080;
	const blend = gxGpuCommandSemiTransparencyEnabled(opcode);
	const blendMode = gxGpuDrawModeTransparencyMode(mode);
	const width = right - left;
	const rows = ((bottom - top - 1) >>> lineShift) + 1;
	const dot = width === 1 && rows === 1;
	const format = gxGpuDrawModeTextureMode(mode);
	const indexed = textured && format < GX_GPU_TEXTURE_MODE_DIRECT16 && !dot;
	const blocks = software.blocks;
	if (indexed) {
		let state = gxGpuBlockState(opcode, mode, mask, false);
		if (!modulate) state &= ~GxGpuBlockState.Modulate;
		blocks.select(software, state, modulate ? color : 0, mask);
	} else if (blocks.count) blocks.flush(software);

	const sprite = software.sprite;
	const cache = software.textureCache;
	if (textured) {
		const texture = commands.words[start + 2];
		const du = gxGpuDrawModeTextureRectangleXFlip(mode) ? -1 : 1;
		const dv = gxGpuDrawModeTextureRectangleYFlip(mode) ? -1 : 1;
		const u = gxGpuTextureU(texture) + (left - x) * du;
		const v = gxGpuTextureV(texture) + (top - y) * dv;
		const window = commands.commandTextureWindowWord[index];
		if (dot) {
			const texel = gxGpuSoftwareReadTexel(software, mode, texture, window, ext, u, v);
			if (!texel) return;
			sprite.solid = modulate ? gxGpuSoftwareModulateTexture(texel, color, 0) : texel;
		} else {
			cache.select(software, mode, texture, window, ext);
			cache.latch(software, left, top, right, bottom, ext,
				u * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE, v * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE,
				du * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE, 0, 0, dv * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE);
			sprite.flipX = du < 0 ? 255 : 0;
			sprite.u = u ^ sprite.flipX;
			sprite.v = v;
			sprite.dv = dv * (1 << lineShift);
		}
	} else sprite.solid = gxGpuSoftwareRgb888WordToRgb555(color);
	const check = gxGpuMaskBitCheckBeforeDraw(mask) ? 0x8000 : 0;
	const set = gxGpuMaskBitSetWhileDrawing(mask) ? 0x8000 : 0;
	// A fixed dot and a rectangle clipped to one visible pixel share the same sample.
	if (dot) {
		const target = gxGpuSoftwareVramIndex(software, left, top);
		const pixel = sprite.solid;
		const translucent = blend && (!textured || (pixel & 0x8000) !== 0);
		if (gxGpuSoftwareWriteRgb555(software.vram, target, pixel, translucent, blendMode, check, set)) cache.invalidateWord(target);
		return;
	}
	sprite.x = left;
	sprite.y = top;
	sprite.width = width;
	sprite.rows = rows;
	sprite.lineShift = lineShift;
	if (indexed) {
		const phase = sprite.u & 7;
		const end = phase + sprite.width;
		sprite.x -= phase;
		sprite.u &= ~7;
		sprite.count = (end + 7) >>> 3;
		sprite.firstMask = (1 << phase) - 1;
		sprite.lastMask = (0xff << (((end - 1) & 7) + 1)) & 0xff;
		setupIndexedSprite(software, format === GX_GPU_TEXTURE_MODE_PALETTE4);
		return;
	}
	sprite.check = check;
	sprite.mask = set;
	if (textured) sprite.modulation = color;
	else cache.invalidate(left, top, right, bottom, ext);
	drawLinearSprite(software, textured, modulate, blend, blendMode);
}
