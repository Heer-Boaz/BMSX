import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { romCompanion } from 'bmsx-sdk/toolchain/ts/rompack/build_manifest';
import type { RomBuildFiles } from './media';
import { CART_RESOURCES_FILE } from './resources';

/** A file of the build beside the ROM at `rom`, in its companion folder; null when the build has none. */
export async function readRomCompanionFile(rom: string, file: string): Promise<Buffer | null> {
	const path = join(romCompanion(rom), file);
	return existsSync(path) ? readFile(path) : null;
}

/** What tooling reads besides the ROMs of the builds exported at these paths: their indexes and the
 * cart's resources, from the ROMs' companion folders. */
export async function readExportedRomBuildFiles(systemRom: string, cartridgeRom: string): Promise<RomBuildFiles> {
	const [system, cartridge, resources] = await Promise.all([readFile(join(romCompanion(systemRom), 'index.bin')),
		readFile(join(romCompanion(cartridgeRom), 'index.bin')), readRomCompanionFile(cartridgeRom, CART_RESOURCES_FILE)]);
	return { system, cartridge, resources };
}
