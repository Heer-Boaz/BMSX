import { join } from 'node:path';
import type { FileAccess } from '../lib/file_access';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import type { RomArtifactStore } from './artifacts';
import { sourceTreeIdentity, TOOLCHAIN_ROOTS } from './build_state';
import type { LinkedBios } from './stage';

/** What needs BMSX's checkout. A toolchain release bundles `released_system.ts` in its place: it
 * ships its BIOS builds and knows its own identity. */

/** The identity of the toolchain code a build runs. */
// disable-next-line single_line_method_pattern -- the seam a toolchain release replaces with its fixed identity.
export function toolchainIdentity(access: FileAccess): string {
	return sourceTreeIdentity(TOOLCHAIN_ROOTS, access);
}

/** The BIOS a cart links against unless it names another: the one this checkout builds (`npm run
 * build:bios`), as exported to dist/system. */
export function readToolchainBios(store: RomArtifactStore, debug: boolean): Promise<LinkedBios> {
	const path = join('dist', 'system', `${SYSTEM_ROM_NAME}${debug ? '.debug' : ''}.rom`);
	return store.readExportRom(path, `Build the BIOS first: no BIOS build is exported at ${path}.`);
}
