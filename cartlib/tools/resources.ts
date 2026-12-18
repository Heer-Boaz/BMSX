import type { RomArtifactStore } from '../../scripts/rompacker/artifacts';
import type { RomAsset } from './assets';
import type { RomBuildFiles } from './media';

/** The file cartlib's build writes next to a cart's data objects and attaches to its builds. */
export const CART_RESOURCES_FILE = 'resources.bin';

/** `resources.bin`: a cart's assets as tooling reads them. Each names its data symbols the way the
 * converters named them; the linker map of a build places them. */
export type CartResources = { resources: RomAsset[] };

/** What tooling reads besides the ROMs of the builds exported at these paths. */
export async function readExportedRomBuildFiles(store: RomArtifactStore, systemRom: string, cartridgeRom: string): Promise<RomBuildFiles> {
	const [system, cartridge, resources] = await Promise.all([store.readExportFile(systemRom, 'index.bin'),
		store.readExportFile(cartridgeRom, 'index.bin'), store.readExportFile(cartridgeRom, CART_RESOURCES_FILE)]);
	return { system: system!, cartridge: cartridge!, resources };
}
