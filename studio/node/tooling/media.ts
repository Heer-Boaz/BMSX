import { readFile } from 'node:fs/promises';
import { loadRomToolingMedia } from 'cartlib/tools/media';
import { readExportedRomBuildFiles } from 'cartlib/tools/exported_build';
import type { HeadlessOptions } from 'bmsx-hosts/node/headless/options';

export async function readToolingMedia(options: HeadlessOptions) {
	const [system, cart, files] = await Promise.all([readFile(options.systemRomPath), readFile(options.romPath),
		readExportedRomBuildFiles(options.systemRomPath, options.romPath)]);
	return loadRomToolingMedia(system, cart, files);
}
