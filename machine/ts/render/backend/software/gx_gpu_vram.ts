import { GX_GPU_TEXTURE_MODE_DIRECT16, GX_GPU_TEXTURE_MODE_PALETTE4 } from 'bmsx-spec/gx/gp0';
import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import {
	gxGpuDrawModeTextureMode,
	gxGpuDrawModeTexturePageBaseX,
	gxGpuDrawModeTexturePageBaseY,
	gxGpuTextureClutBaseX,
	gxGpuTextureClutBaseY,
	gxGpuTextureWindowAndX,
	gxGpuTextureWindowAndY,
	gxGpuTextureWindowOrX,
	gxGpuTextureWindowOrY,
	gxGpuTextureWordShift,
} from '../gx_gpu_render_rules';
import type { GxGpuSoftwareState } from './gx_gpu_state';

export function loadGxGpuSoftwareVramBytes(software: GxGpuSoftwareState, source: Uint8Array): void {
	software.vramBytes.set(source);
	software.textureCache.clear();
}

export function gxGpuSoftwareVramIndex(software: GxGpuSoftwareState, x: number, y: number): number {
	return (y * GX_GPU_VRAM_X_ADDRESS_PERIOD + (x & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1))) & software.vramWordMask;
}

// A point consumes its texel and any palette entry before the single store.
export function gxGpuSoftwareReadTexel(software: GxGpuSoftwareState, mode: number, texture: number, window: number,
	ext: number, u: number, v: number): number {
	u = (u & gxGpuTextureWindowAndX(window)) | gxGpuTextureWindowOrX(window);
	v = (v & gxGpuTextureWindowAndY(window)) | gxGpuTextureWindowOrY(window);
	const format = gxGpuDrawModeTextureMode(mode);
	const x = gxGpuDrawModeTexturePageBaseX(mode) + (u >>> gxGpuTextureWordShift(format));
	const y = gxGpuDrawModeTexturePageBaseY(mode, ext) + v;
	const word = software.vram[gxGpuSoftwareVramIndex(software, x, y)];
	if (format >= GX_GPU_TEXTURE_MODE_DIRECT16) return word;
	const index = format === GX_GPU_TEXTURE_MODE_PALETTE4
		? (word >>> ((u & 3) * 4)) & 15
		: (word >>> ((u & 1) * 8)) & 255;
	return software.vram[gxGpuSoftwareVramIndex(software, gxGpuTextureClutBaseX(texture) + index, gxGpuTextureClutBaseY(texture, ext))];
}

export function gxGpuSoftwareRgb888WordToRgb555(word: number): number {
	return ((word & 0xff) >>> 3)
		| ((((word >>> 8) & 0xff) >>> 3) << 5)
		| ((((word >>> 16) & 0xff) >>> 3) << 10);
}

export function gxGpuSoftwareRgb555ChannelTo8(channel: number): number {
	return (channel << 3) | (channel >>> 2);
}

export function gxGpuSoftwareTextureModulationChannel5(texture5: number, vertex8: number, ditherOffset: number): number {
	const channel5 = (((texture5 * vertex8) >>> 4) + ditherOffset) >> 3;
	return channel5 < 31 ? channel5 : 31;
}

export function gxGpuSoftwareModulateTexture(texel: number, color: number, dither: number): number {
	const r = gxGpuSoftwareTextureModulationChannel5(texel & 31, color & 255, dither);
	const g = gxGpuSoftwareTextureModulationChannel5(texel >>> 5 & 31, color >>> 8 & 255, dither);
	const b = gxGpuSoftwareTextureModulationChannel5(texel >>> 10 & 31, color >>> 16 & 255, dither);
	return (texel & 0x8000) | r | (g << 5) | (b << 10);
}

// Two RGB555 lanes per word. Peel a single destination halfword if the
// run starts off-pair. Read both source lanes before overwriting either.
export function gxGpuSoftwareTransferRun(software: GxGpuSoftwareState, target: number, source: Uint16Array, start: number,
	count: number, check: number, mask: number, reverse: boolean): void {
	const vram = software.vram;
	if (source === vram && !(check | mask)) {
		vram.copyWithin(target, start, start + count);
		return;
	}
	const step = reverse ? -1 : 1;
	const first = reverse ? count - 1 : 0;
	let remaining = count;
	let from = start + first;
	let to = target + first;
	if ((to & 1) !== +reverse) {
		gxGpuSoftwareWriteRgb555(vram, to, source[from], false, 0, check, mask);
		to += step;
		from += step;
		--remaining;
	}
	const pairs = software.vramPairs;
	const set = mask | (mask << 16);
	let dst = to >>> 1;
	from -= +reverse;
	if (check) {
		for (let n = remaining >>> 1; n; --n, dst += step, from += 2 * step) {
			const pixels = source[from] | (source[from + 1] << 16);
			const old = pairs[dst];
			const keep = Math.imul((old >>> 15) & 0x00010001, 0xffff);
			pairs[dst] = (old & keep) | ((pixels | set) & ~keep);
		}
	} else {
		for (let n = remaining >>> 1; n; --n, dst += step, from += 2 * step) {
			pairs[dst] = source[from] | (source[from + 1] << 16) | set;
		}
	}
	if (remaining & 1) {
		const last = reverse ? 0 : count - 1;
		gxGpuSoftwareWriteRgb555(vram, target + last, source[start + last], false, 0, check, mask);
	}
}

export function gxGpuSoftwareBlendRgb555(sourceWord: number, destinationWord: number, blendMode: number): number {
	let source = sourceWord | 0x8000;
	let destination = destinationWord;
	let color: number;
	switch (blendMode) {
		case 0:
			destination |= 0x8000;
			color = ((source + destination) - ((source ^ destination) & 0x0421)) >>> 1;
			break;
		case 1: {
			destination &= 0x7fff;
			const sum = source + destination;
			const carry = (sum - ((source ^ destination) & 0x8421)) & 0x8420;
			color = (sum - carry) | (carry - (carry >>> 5));
			break;
		}
		case 2: {
			destination |= 0x8000;
			source &= 0x7fff;
			const difference = destination - source + 0x108420;
			const borrow = (difference - ((destination ^ source) & 0x108420)) & 0x108420;
			color = (difference - borrow) & (borrow - (borrow >>> 5));
			break;
		}
		default: {
			destination &= 0x7fff;
			source = ((source >>> 2) & 0x1ce7) | 0x8000;
			const sum = source + destination;
			const carry = (sum - ((source ^ destination) & 0x8421)) & 0x8420;
			color = (sum - carry) | (carry - (carry >>> 5));
			break;
		}
	}
	return color & 0x7fff;
}

export function gxGpuSoftwareWriteRgb555(vram: Uint16Array, index: number, pixel: number,
	blend: boolean, blendMode: number, check: number, mask: number): boolean {
	const destination = vram[index];
	if (destination & check) return false;
	if (blend) pixel = gxGpuSoftwareBlendRgb555(pixel, destination, blendMode) | (pixel & 0x8000);
	vram[index] = pixel | mask;
	return true;
}

/** The dither matrix: 0 to 7 in a 4 x 4 pattern, added to a colour before its low three bits are dropped.
 * A colour whose low three bits are 0 keeps its level at every position. */
export function gxGpuSoftwareDitherOffset(x: number, y: number): number {
	const both = x ^ y;
	return ((both & 1) << 2) | ((y & 1) << 1) | ((both >> 1) & 1);
}

export function gxGpuSoftwareShadeRgb555(r8: number, g8: number, b8: number, dither: number): number {
	const r = Math.min((r8 + dither) >>> 3, 31);
	const g = Math.min((g8 + dither) >>> 3, 31);
	const b = Math.min((b8 + dither) >>> 3, 31);
	return r | (g << 5) | (b << 10);
}
