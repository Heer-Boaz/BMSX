import {
	GX_GPU_TEXTURE_MODE_DIRECT16,
	gxGpuDrawingAreaBottomExclusive,
	gxGpuDrawingAreaLeft,
	gxGpuDrawingAreaRightExclusive,
	gxGpuDrawingAreaTop,
	gxGpuRectangleX,
	gxGpuRectangleY,
} from 'bmsx-spec/gx/gp0';
import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import { GX_GPU_SKIPPED_LINE_NONE, type GxGpuCommandBufferView } from '../../../machine/devices/gx/gpu_command_buffer';
import {
	GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE,
	gxGpuCommandRawTextureEnabled,
	gxGpuCommandSemiTransparencyEnabled,
	gxGpuCommandTextureEnabled,
	gxGpuDrawModeTextureMode,
	gxGpuDrawModeTextureRectangleXFlip,
	gxGpuDrawModeTextureRectangleYFlip,
	gxGpuDrawModeTransparencyMode,
	gxGpuMaskBitCheckBeforeDraw,
	gxGpuMaskBitSetWhileDrawing,
	gxGpuTextureU,
	gxGpuTextureV,
} from '../gx_gpu_render_rules';
import { GX_GPU_BLOCK_PIXELS } from './gx_gpu_blocks';
import type { GxGpuSoftwareState } from './gx_gpu_state';
import { gxGpuSoftwareTextureOffset, gxGpuSoftwareTextureRowStep } from './gx_gpu_texture_cache';
import {
	gxGpuSoftwareModulateTexture,
	gxGpuSoftwareReadTexel,
	gxGpuSoftwareRgb888WordToRgb555,
	gxGpuSoftwareVramIndex,
	gxGpuSoftwareWriteRgb555,
} from './gx_gpu_vram';

// Reuse the clipped sprite across GP0 commands.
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
}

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
	// Both pitches (VRAM and the overlap latch) are powers of two.
	// Keep V, its step and its window bits in word offsets throughout.
	const stride = textured ? cache.directStride : GX_GPU_VRAM_X_ADDRESS_PERIOD;
	const startV = textured ? sprite.v * stride : 0;
	const dv = textured ? sprite.dv * stride : 0;
	const window = (cache.andY * stride) | (stride - 1);
	const period = (cache.andX + 1) & ~cache.andX;
	for (let left = 0; left < sprite.width;) {
		let count = sprite.width - left;
		let start = 0;
		if (textured) {
			const u = sprite.u + left;
			start = (cache.directX + ((u ^ sprite.flipX) & cache.andX)) & (stride - 1);
			count = Math.min(count, period - (u & (period - 1)));
			count = Math.min(count, flip ? start + 1 : stride - start);
		}
		let offset = targetBase + left;
		let address = startV + start;
		for (let rows = sprite.rows; rows; --rows, offset += pitch) {
			const target = offset & software.vramWordMask;
			if (!textured) {
				for (let x = 0; x < count; ++x) gxGpuSoftwareWriteRgb555(software.vram, target + x, sprite.solid, blend, mode, check, mask);
				continue;
			}
			const source = cache.directBase + (address & window);
			address += dv;
			for (let x = 0; x < count; ++x) {
				const texel = cache.direct[source + x * step];
				if (!texel) continue;
				const pixel = modulate ? gxGpuSoftwareModulateTexture(texel, sprite.modulation, 0) : texel;
				gxGpuSoftwareWriteRgb555(software.vram, target + x, pixel, blend && (texel & 0x8000) !== 0, mode, check, mask);
			}
		}
		left += count;
	}
}

// Walk a swizzled tile half-column at a time, consuming the palette
// lookup directly. The window cannot change the low three U bits.
function drawIndexedSprite(software: GxGpuSoftwareState, modulate: boolean, blend: boolean, mode: number): void {
	const sprite = software.sprite;
	const cache = software.textureCache;
	const step = sprite.flipX ? -1 : 1;
	const andY = gxGpuSoftwareTextureOffset(0, cache.andY);
	const startV = gxGpuSoftwareTextureOffset(0, sprite.v);
	const dv = gxGpuSoftwareTextureRowStep(sprite.dv);
	const pitch = GX_GPU_VRAM_X_ADDRESS_PERIOD << sprite.lineShift;
	const targetBase = gxGpuSoftwareVramIndex(software, sprite.x, sprite.y);
	for (let left = 0; left < sprite.width;) {
		const u = sprite.u + left;
		const count = Math.min(sprite.width - left, GX_GPU_BLOCK_PIXELS - (u & 7));
		const column = cache.indicesBase + gxGpuSoftwareTextureOffset((u ^ sprite.flipX) & cache.andX, 0);
		let target = targetBase + left;
		let v = startV;
		for (let rows = sprite.rows; rows; --rows, target += pitch, v = (v + dv) & ~0xf00) {
			const source = column + (v & andY);
			for (let x = 0; x < count; ++x) {
				const texel = cache.clut[cache.clutBase + cache.indices[source + x * step]];
				if (!texel) continue;
				const pixel = modulate ? gxGpuSoftwareModulateTexture(texel, sprite.modulation, 0) : texel;
				gxGpuSoftwareWriteRgb555(software.vram, target + x, pixel, blend && (texel & 0x8000) !== 0, mode, sprite.check, sprite.mask);
			}
		}
		left += count;
	}
}

export function drawGxGpuSoftwareSprite(software: GxGpuSoftwareState, commands: GxGpuCommandBufferView, index: number): void {
	const start = commands.commandWordStart[index];
	const opcode = commands.commandOpcode[index];
	const xy = commands.words[start + 1];
	const size = commands.commandRectangleSize[index];
	const offset = commands.commandDrawingOffsetWord[index];
	const x = gxGpuRectangleX(xy, offset);
	const y = gxGpuRectangleY(xy, offset);
	const ext = commands.commandVramYAddressExtensionWord[index];
	const tl = commands.commandDrawingAreaTopLeftWord[index];
	const br = commands.commandDrawingAreaBottomRightWord[index];
	const left = Math.max(gxGpuDrawingAreaLeft(tl, br), x);
	const right = Math.min(gxGpuDrawingAreaRightExclusive(tl, br), x + (size & 0xffff));
	const bottom = Math.min(gxGpuDrawingAreaBottomExclusive(tl, br, ext), y + (size >>> 16));
	let top = Math.max(gxGpuDrawingAreaTop(tl, br, ext), y);
	const skipped = commands.commandSkippedLineParity[index];
	if ((top & 1) === skipped) ++top;
	if (left >= right || top >= bottom) return;

	const lineShift = skipped === GX_GPU_SKIPPED_LINE_NONE ? 0 : 1;
	const mode = commands.commandDrawModeWord[index];
	const mask = commands.commandMaskBitModeWord[index];
	const color = commands.words[start] & 0xffffff;
	const textured = gxGpuCommandTextureEnabled(opcode);
	const blend = gxGpuCommandSemiTransparencyEnabled(opcode);
	const blendMode = gxGpuDrawModeTransparencyMode(mode);
	const width = right - left;
	const rows = ((bottom - top - 1) >>> lineShift) + 1;
	const dot = width === 1 && rows === 1;
	software.blocks.flush(software);

	const sprite = software.sprite;
	const cache = software.textureCache;
	let modulate = false;
	if (textured) {
		modulate = !gxGpuCommandRawTextureEnabled(opcode) && color !== 0x808080;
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
			if (cache.invalidate(left, top, right, bottom, ext)) {
				cache.latch(software, left, top, right, bottom, ext,
					u * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE, v * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE,
					du * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE, 0, 0, dv * GX_GPU_TRIANGLE_ATTRIBUTE_FRACTION_SCALE);
			}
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
	sprite.check = check;
	sprite.mask = set;
	if (!textured) {
		cache.invalidate(left, top, right, bottom, ext);
		drawLinearSprite(software, false, false, blend, blendMode);
		return;
	}
	sprite.modulation = color;
	const format = gxGpuDrawModeTextureMode(mode);
	if (format < GX_GPU_TEXTURE_MODE_DIRECT16) {
		// 1024 logical rows can cross the 512-row physical seam once.
		// Keep the original source latch and advance V across that seam.
		const first = gxGpuSoftwareVramIndex(software, 0, top);
		const available = ((software.vramWordMask - first) >>> (10 + lineShift)) + 1;
		sprite.rows = Math.min(rows, available);
		let remaining = rows;
		for (;;) {
			drawIndexedSprite(software, modulate, blend, blendMode);
			remaining -= sprite.rows;
			if (!remaining) return;
			sprite.y += sprite.rows << lineShift;
			sprite.v += sprite.rows * sprite.dv;
			sprite.rows = remaining;
		}
	}
	drawLinearSprite(software, true, modulate, blend, blendMode);
}
