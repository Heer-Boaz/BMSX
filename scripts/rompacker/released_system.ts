import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import type * as SystemBuild from './system_build';

/** A toolchain release's `system_build.ts`: the release ships its BIOS builds in its package and
 * fixes its identity when it is made (scripts/products/toolchain_release.ts). */

declare const BMSX_TOOLCHAIN_IDENTITY: string;

// disable-next-line single_line_method_pattern -- replaces the checkout's seam in system_build.ts.
export const toolchainIdentity: typeof SystemBuild.toolchainIdentity = () => BMSX_TOOLCHAIN_IDENTITY;

/** The shipped BIOS ROM of the requested recipe. */
// disable-next-line single_line_method_pattern -- replaces the checkout's seam in system_build.ts.
export const toolchainBios: typeof SystemBuild.toolchainBios = debug =>
	join(dirname(fileURLToPath(import.meta.resolve('bmsx-sdk/package.json'))), 'system', `${SYSTEM_ROM_NAME}${debug ? '.debug' : ''}.rom`);
