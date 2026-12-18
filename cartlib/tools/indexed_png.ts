import { decode } from 'fast-png';

export type IndexedImage = {
	width: number;
	height: number;
	indices: Uint8Array;
	palette: number[][];
};

/** Unpack PNG scanlines without passing PLTE indices through RGBA or Canvas. */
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
