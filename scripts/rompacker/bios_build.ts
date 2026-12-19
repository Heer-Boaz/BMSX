import { join } from 'node:path';
import type { RomArtifact } from '../../toolchain/ts/rompack/build_manifest';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import type { BuildReporter } from '../lib/build_reporter';
import { biosSourcePath, prepareRomInputs } from './build_inputs';
import { collectCartSourceFiles } from './cart_source_files';
import { stageUnit, type PreparedUnit } from './stage';

/** The BIOS build: BMSX's own, from its sources. A toolchain release ships its result. */

export type BiosBuildOptions = { debug: boolean; optLevel: 0 | 1 | 2 | 3 };

/** The BIOS is its Lua and its pre-baked objects (machine/bios/obj), compiled into `root`'s `system/`. */
export async function packBios(options: BiosBuildOptions, root: string, progress: BuildReporter): Promise<RomArtifact> {
	progress({ type: 'phase', message: 'Capture inputs' });
	const sourceFiles = collectCartSourceFiles([biosSourcePath]);
	const system: PreparedUnit = { inputs: await prepareRomInputs([join(biosSourcePath, 'obj')], sourceFiles, { kind: 'filesystem' }),
		recipe: { domain: 'system', debug: options.debug, optLevel: options.optLevel, projectRoot: biosSourcePath },
		sourceFiles, scenarioSourceFiles: [] };
	return stageUnit(system, root, SYSTEM_ROM_NAME, progress);
}
