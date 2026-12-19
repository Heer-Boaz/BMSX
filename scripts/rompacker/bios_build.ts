import { join } from 'node:path';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import type { BuildReporter } from '../lib/build_reporter';
import { biosSourcePath, prepareRomInputs } from './build_inputs';
import { collectCartSourceFiles } from './cart_source_files';
import type { PreparedUnit } from './stage';

/** The BIOS build: BMSX's own, from its sources. A toolchain release ships its result. */

export type BiosBuildOptions = { debug: boolean; optLevel: 0 | 1 | 2 | 3 };

/** Capture what the BIOS is built from: its Lua and its pre-baked objects (machine/bios/obj). */
export async function captureBios(options: BiosBuildOptions, progress: BuildReporter): Promise<PreparedUnit> {
	progress({ type: 'phase', message: 'Capture inputs' });
	const sourceFiles = collectCartSourceFiles([biosSourcePath]);
	return { inputs: await prepareRomInputs([join(biosSourcePath, 'obj')], sourceFiles, { kind: 'filesystem' }),
		recipe: { domain: 'system', debug: options.debug, optLevel: options.optLevel, projectRoot: biosSourcePath },
		sourceFiles, scenarioSourceFiles: [], target: SYSTEM_ROM_NAME, attachments: [] };
}
