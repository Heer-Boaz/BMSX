import { GX_GPU_GP0_CPU_TO_VRAM_FIRST, GX_GPU_GP0_RECTANGLE_FIRST } from '../../../machine/ts/spec/gx/gp0';
import type { Direct16GxTexture } from './gx_texture_codec';

export const GX_GPU_CPU_TO_VRAM_HEADER_BYTES = 12;

export function encodeDirect16GxUpload(texture: Direct16GxTexture, x: number, y: number): Buffer {
	const stream = Buffer.alloc(GX_GPU_CPU_TO_VRAM_HEADER_BYTES + texture.words.length);
	stream.writeUInt32LE((GX_GPU_GP0_CPU_TO_VRAM_FIRST << 24) >>> 0, 0);
	stream.writeUInt32LE((x | (y << 16)) >>> 0, 4);
	stream.writeUInt32LE((texture.wordWidth | (texture.height << 16)) >>> 0, 8);
	texture.words.copy(stream, GX_GPU_CPU_TO_VRAM_HEADER_BYTES);
	return stream;
}

// A placement can change the page and CLUT, never the low UV bytes.
export function gxImageUv(u: number, v: number): number {
	return (u & 255) | ((v & 255) << 8);
}

export function gxImagePage(mode: number, x: number, y: number): number {
	// A 256-texel page spans 1, 2 or 4 units of 64 VRAM words
	// at the respective GP0 depth codes 0 (4-bit), 1 (8-bit), 2 (16-bit).
	return (mode << 7) | ((x >> 8) << mode)
		| ((y & 256) >> 4) | ((y & 512) << 2);
}

export function gxImageBlitCommand(width: number, height: number): number {
	const size = width !== height ? 0 : width === 1 ? 8 : width === 8 ? 16 : width === 16 ? 24 : 0;
	return ((GX_GPU_GP0_RECTANGLE_FIRST | 5 | size) << 24) | 0x00808080;
}
