import { join } from 'node:path';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import type { BuildReporter } from '../lib/build_reporter';
import { prepareRomInputs } from './build_inputs';
import { collectCartSourceFiles } from './cart_source_files';
import type { PreparedUnit } from './stage';

/** Where a BIOS keeps its pre-baked objects, in its project. */
export const BIOS_OBJECT_DIRECTORY = 'obj';

export type BiosBuildOptions = { projectRoot: string; optLevel: 0 | 1 | 2 | 3 };

/** Capture what a BIOS is built from: its project's Lua and pre-baked objects. BMSX's own is machine/bios; a
 * toolchain release ships its build. */
export async function captureBios(options: BiosBuildOptions, progress: BuildReporter): Promise<PreparedUnit> {
	progress({ type: 'phase', message: 'Capture inputs' });
	const { projectRoot, optLevel } = options;
	const sourceFiles = collectCartSourceFiles([projectRoot]);
	return { inputs: await prepareRomInputs([join(projectRoot, BIOS_OBJECT_DIRECTORY)], sourceFiles, { kind: 'filesystem' }),
		recipe: { domain: 'system', optLevel, projectRoot },
		sourceFiles, target: SYSTEM_ROM_NAME, attachments: [] };
}
