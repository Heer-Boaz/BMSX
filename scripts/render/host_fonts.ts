import type { RgbaImage } from '../../machine/ts/render/image';
import type { ImageResource, Resource } from 'cartlib/tools/resource_types';

function blankImage(width: number, height: number): RgbaImage {
	return { width, height, pixels: new Uint8Array(width * height * 4) };
}

function plotWhite(image: RgbaImage, x: number, y: number): void {
	image.pixels.fill(0xff, (y * image.width + x) * 4, (y * image.width + x) * 4 + 4);
}

/** Bake host punctuation and text styles once; the glyph draw datapath stays unchanged. */
export function addHostFontResources(resources: Resource[]): void {
	for (const dotName of ['msx_6b_font_dot', 'tiny_3b_font_code_0x2e']) {
		const dot = resources.find((resource): resource is ImageResource => resource.type === 'image' && resource.name === dotName)!;
		const prefix = dotName.startsWith('msx_') ? 'msx_6b_font' : 'tiny_3b_font';
		const { width, height } = dot.img!;
		const ellipsis = blankImage(6, height);
		for (let x = 0; x < 6; x += 2) plotWhite(ellipsis, x, height - 2);
		resources.push({ ...dot, name: `${prefix}_ellipsis`, img: ellipsis });
		const middleDot = blankImage(width, height);
		plotWhite(middleDot, (width - 1) >> 1, (height - 2) >> 1);
		resources.push({ ...dot, name: `${prefix}_middle_dot`, img: middleDot });
	}
	const count = resources.length;
	for (let index = 0; index < count; index++) {
		const resource = resources[index];
		if (resource.type !== 'image' || 'indices' in resource.img || !(resource.name.startsWith('msx_6b_font_') || resource.name.startsWith('tiny_3b_font_'))) continue;
		const image = resource.img;
		const italic = blankImage(image.width + ((image.height - 1) >> 2), image.height);
		const rowBytes = image.width * 4;
		for (let y = 0; y < image.height; y++) {
			italic.pixels.set(image.pixels.subarray(y * rowBytes, y * rowBytes + rowBytes), (y * italic.width + ((image.height - 1 - y) >> 2)) * 4);
		}
		resources.push({ ...resource, name: `${resource.name}_italic`, img: italic });
	}
}
