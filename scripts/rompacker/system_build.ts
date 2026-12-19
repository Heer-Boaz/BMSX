import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { FileAccess } from '../lib/file_access';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import { DEFAULT_BUILD_STORE, RomArtifactStore } from './artifacts';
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
 * build:bios`), as exported to its dist/system, wherever the build runs. */
export function readToolchainBios(debug: boolean): Promise<LinkedBios> {
	const checkout = dirname(createRequire(import.meta.url).resolve('bmsx/package.json'));
	const path = join(checkout, 'dist', 'system', `${SYSTEM_ROM_NAME}${debug ? '.debug' : ''}.rom`);
	return new RomArtifactStore(join(checkout, DEFAULT_BUILD_STORE)).readExportRom(path, `Build the BIOS first: no BIOS build is exported at ${path}.`);
}
