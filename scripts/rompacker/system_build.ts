import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { FileAccess } from '../lib/file_access';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import { sourceTreeIdentity, TOOLCHAIN_ROOTS } from './build_state';

/** What needs BMSX's checkout. A toolchain release bundles `released_system.ts` in its place: it
 * ships its BIOS builds and knows its own identity. */

/** The identity of the toolchain code a build runs. */
// disable-next-line single_line_method_pattern -- the seam a toolchain release replaces with its fixed identity.
export function toolchainIdentity(access: FileAccess): string {
	return sourceTreeIdentity(TOOLCHAIN_ROOTS, access);
}

/** The BIOS ROM a cart links against unless it names another: the one this checkout builds (`npm run
 * build:bios`) into its dist/system, wherever the build runs. */
// disable-next-line single_line_method_pattern -- the seam a toolchain release replaces with its shipped BIOS.
export function toolchainBios(debug: boolean): string {
	return join(dirname(createRequire(import.meta.url).resolve('bmsx/package.json')), 'dist', 'system', `${SYSTEM_ROM_NAME}${debug ? '.debug' : ''}.rom`);
}
