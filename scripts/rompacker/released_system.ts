import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { RomArtifact } from '../../toolchain/ts/rompack/build_manifest';
import type * as SystemBuild from './system_build';

/** A toolchain release's `system_build.ts`: the release ships its BIOS builds next to its code and
 * fixes its identity when it is made (scripts/products/toolchain_release.ts). */

declare const BMSX_TOOLCHAIN_IDENTITY: string;

export const toolchainIdentity: typeof SystemBuild.toolchainIdentity = () => BMSX_TOOLCHAIN_IDENTITY;

/** Publish the shipped BIOS build of the requested recipe. */
export const prepareSystemBuild: typeof SystemBuild.prepareSystemBuild = async (options, store, stage) => {
	const directory = join(import.meta.dirname, 'bios', options.debug ? 'debug' : 'release');
	const artifact: RomArtifact = JSON.parse(await readFile(join(directory, 'artifact.json'), 'utf8'));
	if (artifact.recipe.optLevel !== options.optLevel) throw new Error(`This toolchain ships its BIOS built at -O${artifact.recipe.optLevel}.`);
	const cached = options.force ? undefined : await store.find(artifact.target, artifact.recipe, artifact.key);
	if (cached !== undefined) return { artifact: cached, reused: true };
	for (const output of artifact.outputs) {
		await mkdir(dirname(join(stage, output.file)), { recursive: true });
		await copyFile(join(directory, output.file), join(stage, output.file));
	}
	return { artifact, reused: false };
};
