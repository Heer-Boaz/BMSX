import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RomArtifact } from '../../toolchain/ts/rompack/build_manifest';
import type * as SystemBuild from './system_build';

/** A toolchain release's `system_build.ts`: the release ships its BIOS builds next to its code and
 * fixes its identity when it is made (scripts/products/toolchain_release.ts). */

declare const BMSX_TOOLCHAIN_IDENTITY: string;

export const toolchainIdentity: typeof SystemBuild.toolchainIdentity = () => BMSX_TOOLCHAIN_IDENTITY;

/** The shipped BIOS build of the requested recipe. */
export const readToolchainBios: typeof SystemBuild.readToolchainBios = async (_store, debug) => {
	const directory = join(import.meta.dirname, 'bios', debug ? 'debug' : 'release');
	const artifact: RomArtifact = JSON.parse(await readFile(join(directory, 'artifact.json'), 'utf8'));
	return { id: artifact.id, rom: join(directory, artifact.outputs.find(output => output.file.endsWith('.rom'))!.file) };
};
