import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';

/** What needs BMSX's checkout. A toolchain release bundles `released_system.ts` in its place: it
 * ships its BIOS builds and knows its own identity. */

/** The identity of the ROM builder: the program esbuild builds of the cart and BIOS builds, with
 * everything it bundles. A change that does not reach a build leaves it as it is. */
export function toolchainIdentity(): string {
	const root = resolve(import.meta.dirname, '../..');
	const { outputFiles } = buildSync({ entryPoints: ['scripts/rompacker/build.ts', 'scripts/rompacker/bios_build.ts', 'scripts/rompacker/stage.ts'],
		absWorkingDir: root, outdir: 'identity', bundle: true, write: false, platform: 'node', format: 'esm', external: ['esbuild'], logLevel: 'silent' });
	const hash = createHash('sha256');
	for (const file of outputFiles) hash.update(file.contents);
	return hash.digest('hex');
}

/** The BIOS ROM a cart links against unless it names another: the one this checkout builds (`npm run
 * build:bios`) into its dist/system, wherever the build runs. */
// disable-next-line single_line_method_pattern -- the seam a toolchain release replaces with its shipped BIOS.
export function toolchainBios(debug: boolean): string {
	return join(dirname(createRequire(import.meta.url).resolve('bmsx-sdk/package.json')), 'dist', 'system', `${SYSTEM_ROM_NAME}${debug ? '.debug' : ''}.rom`);
}
