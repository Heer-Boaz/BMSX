import { readdir, readFile } from 'node:fs/promises';
import { join, parse } from 'node:path';
import { decodeRgbaPng } from 'cartlib/tools/png';
import type { ImageResource } from 'cartlib/tools/resource_types';
import { biosSourcePath } from '../rompacker/build_inputs';

/** The images the BIOS's system texture holds; the host overlay atlas draws them too. */
export const BIOS_IMAGE_PATH = join(biosSourcePath, 'res', 'img');

async function listImages(directory: string, files: string[]): Promise<void> {
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) await listImages(path, files);
		else if (entry.name.toLowerCase().endsWith('.png')) files.push(path);
	}
}

/** The images under `directories`, in the order their packing breaks ties in. */
export async function loadSystemImages(directories: readonly string[]): Promise<ImageResource[]> {
	const files: string[] = [];
	for (const directory of directories) await listImages(directory, files);
	files.sort((a, b) => a.localeCompare(b));
	return Promise.all(files.map(async (filepath, index): Promise<ImageResource> => ({
		filepath, name: parse(filepath).name, ext: '.png', type: 'image', id: index + 1, collisionType: 'aabb',
		targetAtlasName: 'system', img: decodeRgbaPng(await readFile(filepath)),
	})));
}

