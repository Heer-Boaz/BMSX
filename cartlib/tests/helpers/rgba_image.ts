import { PNG } from 'pngjs';
import type { RgbaImage } from 'bmsx/machine/ts/render/image';

/** An opaque rectangle: x, y, width, height and its 0xRRGGBB colour. */
export type Fill = readonly [x: number, y: number, width: number, height: number, color: number];

/** Opaque rectangles on transparent black. */
export function filledImage(width: number, height: number, fills: readonly Fill[] = []): RgbaImage {
	const pixels = new Uint8Array(width * height * 4);
	for (const [left, top, fillWidth, fillHeight, color] of fills) {
		for (let y = top; y < top + fillHeight; y++) {
			for (let x = left; x < left + fillWidth; x++) {
				pixels.set([color >>> 16, (color >>> 8) & 0xff, color & 0xff, 0xff], (y * width + x) * 4);
			}
		}
	}
	return { width, height, pixels };
}

export function encodePng({ width, height, pixels }: RgbaImage): Buffer {
	const png = new PNG({ width, height });
	png.data = Buffer.from(pixels);
	return PNG.sync.write(png);
}
