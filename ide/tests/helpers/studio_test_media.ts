import { readFile } from 'node:fs/promises';
import { RomArtifactStore } from '../../../scripts/rompacker/artifacts';
import { readExportedRomBuildFiles } from '../../../cartlib/tools/resources';
import type { RomBuildFiles } from '../../../cartlib/tools/media';

// A suite installs its media before starting the workers. Share only the immutable inputs.
const media = new Map<string, Promise<{ bios: Uint8Array; cart: Uint8Array; files: RomBuildFiles }>>();
export function studioTestMedia(path = 'dist/studio_test.debug.rom') {
	let inputs = media.get(path);
	if (!inputs) {
		const system = 'dist/system/bmsx-bios.debug.rom';
		inputs = Promise.all([readFile(system), readFile(path), readExportedRomBuildFiles(new RomArtifactStore(), system, path)])
			.then(([bios, cart, files]) => ({ bios, cart, files }));
		media.set(path, inputs);
	}
	return inputs;
}
