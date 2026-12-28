import { GX_GPU_VRAM_X_ADDRESS_PERIOD } from 'bmsx-spec/gx/vram';
import type { GxGpuSoftwareState } from './gx_gpu_state';

export function loadGxGpuSoftwareVramBytes(software: GxGpuSoftwareState, source: Uint8Array): void {
	software.vramBytes.set(source);
	software.textureCache.clear();
}

export function gxGpuSoftwareVramIndex(software: GxGpuSoftwareState, x: number, y: number): number {
	return (y * GX_GPU_VRAM_X_ADDRESS_PERIOD + (x & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1))) & software.vramWordMask;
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

export function gxGpuSoftwareWriteMaskedVramWord(software: GxGpuSoftwareState, index: number, word: number, checkMaskBit: boolean, setMaskBit: boolean): void {
	const dstWord = software.vram[index];
	if (checkMaskBit && (dstWord & 0x8000) !== 0) {
		return;
	}
	const maskBit = setMaskBit ? 0x8000 : word & 0x8000;
	software.vram[index] = (word & 0x7fff) | maskBit;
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

function ditheredByte(byte: number, offset: number): number {
	const value = byte + offset;
	return value > 255 ? 255 : value;
}

export function gxGpuSoftwareWriteRenderVramPixel(software: GxGpuSoftwareState, x: number, y: number, r8: number, g8: number, b8: number, ditherEnabled: boolean, blendEnabled: boolean, blendMode: number, checkMaskBit: boolean, setMaskBit: boolean): void {
	let r = r8;
	let g = g8;
	let b = b8;
	if (ditherEnabled) {
		const offset = gxGpuSoftwareDitherOffset(x, y);
		r = ditheredByte(r, offset);
		g = ditheredByte(g, offset);
		b = ditheredByte(b, offset);
	}
	const index = gxGpuSoftwareVramIndex(software, x, y);
	const pixel = (r >>> 3) | ((g >>> 3) << 5) | ((b >>> 3) << 10);
	gxGpuSoftwareWriteRgb555(software.vram, index, pixel, blendEnabled, blendMode, checkMaskBit ? 0x8000 : 0, setMaskBit ? 0x8000 : 0);
}
