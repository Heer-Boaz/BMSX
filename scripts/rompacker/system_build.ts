import { join } from 'node:path';
import type { BuildReporter } from '../lib/build_reporter';
import type { FileAccess } from '../lib/file_access';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import { romBuildKey, type PreparedRomArtifact, type RomArtifactStore } from './artifacts';
import { biosSourcePath, prepareRomInputs } from './build_inputs';
import { sourceTreeIdentity, TOOLCHAIN_ROOTS } from './build_state';
import { collectCartSourceFiles } from './cart_source_files';
import type { LinkedImageObserver } from './rombuilder';
import { stageUnit, type PreparedUnit } from './stage';

/** What needs BMSX's sources. A toolchain release bundles `released_system.ts` in its place: it
 * ships the BIOS builds and knows its own identity. */

export type SystemBuildOptions = { debug: boolean; optLevel: 0 | 1 | 2 | 3; force: boolean; inputAccess: FileAccess };

/** The identity of the toolchain code a build runs. */
// disable-next-line single_line_method_pattern -- the seam a toolchain release replaces with its fixed identity.
export function toolchainIdentity(access: FileAccess): string {
	return sourceTreeIdentity(TOOLCHAIN_ROOTS, access);
}

/** The BIOS is its Lua and its pre-baked objects (machine/bios/obj), compiled. */
export async function prepareSystemBuild(options: SystemBuildOptions, store: RomArtifactStore, stage: string,
	progress: BuildReporter, observeLinked?: LinkedImageObserver): Promise<PreparedRomArtifact> {
	const sourceFiles = collectCartSourceFiles([biosSourcePath]);
	const system: PreparedUnit = { inputs: await prepareRomInputs([join(biosSourcePath, 'obj')], sourceFiles, options.inputAccess),
		recipe: { domain: 'system', debug: options.debug, optLevel: options.optLevel, projectRoot: biosSourcePath, toolchain: toolchainIdentity(options.inputAccess) },
		sourceFiles, scenarioSourceFiles: [] };
	const key = romBuildKey({ target: SYSTEM_ROM_NAME, recipe: system.recipe, inputs: system.inputs.identity });
	const cached = options.force || observeLinked ? undefined : await store.find(SYSTEM_ROM_NAME, system.recipe, key);
	return cached !== undefined ? { artifact: cached, reused: true }
		: { artifact: await stageUnit(system, stage, SYSTEM_ROM_NAME, key, progress, observeLinked), reused: false };
}
