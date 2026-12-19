import { join } from 'node:path';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import type { BuildReporter } from '../lib/build_reporter';
import { romBuildKey, type PreparedRomArtifact, type RomArtifactStore } from './artifacts';
import { biosSourcePath, prepareRomInputs } from './build_inputs';
import { collectCartSourceFiles } from './cart_source_files';
import type { LinkedImageObserver } from './rombuilder';
import { stageUnit, type PreparedUnit } from './stage';
import { toolchainIdentity } from './system_build';

/** The BIOS build: BMSX's own, from its sources. A toolchain release ships its result. */

export type BiosBuildOptions = { debug: boolean; optLevel: 0 | 1 | 2 | 3; force: boolean };

/** The BIOS is its Lua and its pre-baked objects (machine/bios/obj), compiled. */
export async function prepareBiosBuild(options: BiosBuildOptions, store: RomArtifactStore, stage: string,
	progress: BuildReporter, observeLinked?: LinkedImageObserver): Promise<PreparedRomArtifact> {
	progress({ type: 'phase', message: 'Capture inputs' });
	const access = { kind: 'filesystem' } as const;
	const sourceFiles = collectCartSourceFiles([biosSourcePath]);
	const system: PreparedUnit = { inputs: await prepareRomInputs([join(biosSourcePath, 'obj')], sourceFiles, access),
		recipe: { domain: 'system', debug: options.debug, optLevel: options.optLevel, projectRoot: biosSourcePath, toolchain: toolchainIdentity(access) },
		sourceFiles, scenarioSourceFiles: [] };
	const key = romBuildKey({ target: SYSTEM_ROM_NAME, recipe: system.recipe, inputs: system.inputs.identity });
	const cached = options.force || observeLinked ? undefined : await store.find(SYSTEM_ROM_NAME, system.recipe, key);
	return cached !== undefined ? { artifact: cached, reused: true }
		: { artifact: await stageUnit(system, stage, SYSTEM_ROM_NAME, key, progress, observeLinked), reused: false };
}
