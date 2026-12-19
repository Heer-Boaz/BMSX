import { decode } from 'fast-png';
import { PNG } from 'pngjs';
import type { RgbaImage } from 'bmsx/machine/ts/render/image';

export type IndexedImage = {
	width: number;
	height: number;
	indices: Uint8Array;
	palette: number[][];
};

/** Any PNG, whatever its colour type and depth, as straight 8-bit RGBA: colours under any alpha
 * stay as authored. */
export function decodeRgbaPng(bytes: Buffer): RgbaImage {
	const { width, height, data } = PNG.sync.read(bytes);
	return { width, height, pixels: new Uint8Array(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength) };
}

/** Copy `image` into `target` with its top-left corner at x, y. */
export function blitRgba(target: RgbaImage, image: RgbaImage, x: number, y: number): void {
	const rowBytes = image.width * 4;
	for (let row = 0; row < image.height; row++) {
		target.pixels.set(image.pixels.subarray(row * rowBytes, row * rowBytes + rowBytes), ((y + row) * target.width + x) * 4);
	}
}

/** Unpack PNG scanlines without passing PLTE indices through RGBA. */
export function decodeIndexedPng(bytes: Buffer, path: string): IndexedImage {
	const { width, height, palette, data, depth, channels } = decode(bytes, { checkCrc: true });
	if (!palette || channels !== 1) throw new Error(`${path}: @palette8 requires an indexed PNG with a palette.`);
	if (depth === 8) return { width, height, palette, indices: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
	const indices = new Uint8Array(width * height);
	const stride = (width * depth + 7) >> 3;
	const mask = (1 << depth) - 1;
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const bit = x * depth;
			indices[y * width + x] = (data[y * stride + (bit >> 3)] >> (8 - depth - (bit & 7))) & mask;
		}
	}
	return { width, height, palette, indices };
}
