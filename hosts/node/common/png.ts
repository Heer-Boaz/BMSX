import { PNG } from 'pngjs';

/** Nearest-neighbour sampling at pixel centres, preserving the original alpha. */
export function resizePng(image: PNG, width: number, height: number): PNG {
	if (width === image.width && height === image.height) return image;
	const resized = new PNG({ width, height });
	const pixels = resized.data;
	const stepX = image.width / width, stepY = image.height / height;
	for (let y = 0; y < height; y++) {
		const row = Math.trunc((y + 0.5) * stepY) * image.width;
		for (let x = 0; x < width; x++) {
			const source = (row + Math.trunc((x + 0.5) * stepX)) * 4, target = (y * width + x) * 4;
			pixels[target] = image.data[source]; pixels[target + 1] = image.data[source + 1];
			pixels[target + 2] = image.data[source + 2]; pixels[target + 3] = image.data[source + 3];
		}
	}
	return resized;
}
