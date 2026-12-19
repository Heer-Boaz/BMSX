import { PNG } from 'pngjs';
import { resizePng } from '../common/png';
import type { CapturedSurfaceImage, ImageDecoder, PngImageEncoder } from '../../common/image';
import type { HeadlessGPUBackend } from 'bmsx-machine/render/headless/backend';

/** Read the actual composed CPU presentation, not the machine's game-frame history. */
export function capturePresentedImage(backend: HeadlessGPUBackend): CapturedSurfaceImage {
	const { width, height } = backend.latestPresentedFrame!;
	return { width, height, imageUrl: `data:image/png;base64,${encodeScreenshotPng(width, height, backend.borrowPresentedPixels()).toString('base64')}` };
}

export const encodePngImage: PngImageEncoder = async ({ width, height, pixels }) => {
	const png = new PNG({ width, height });
	png.data.set(pixels);
	return `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`;
};

/** Presented RGBA pixels, with opaque output alpha, as in the visible host surface. */
export function encodeScreenshotPng(width: number, height: number, pixels: Uint8Array): Buffer {
	const png = new PNG({ width, height });
	png.data.set(pixels);
	for (let offset = 3; offset < png.data.length; offset += 4) png.data[offset] = 255;
	return PNG.sync.write(png);
}

/** Node's headless image surface uses PNG, as do its screenshot producers. */
export const decodeImage: ImageDecoder = async (url, maxWidth, maxHeight) => {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`Image read failed (${response.status})`);
	const image = PNG.sync.read(Buffer.from(await response.arrayBuffer()));
	const scale = Math.min(1, maxWidth / image.width, maxHeight / image.height);
	const width = Math.max(1, Math.round(image.width * scale)), height = Math.max(1, Math.round(image.height * scale));
	return { width, height, pixels: resizePng(image, width, height).data as Buffer<ArrayBuffer> };
};
