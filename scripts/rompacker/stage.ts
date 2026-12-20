import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { romCompanion, romFileName, type RomBuildRecipe } from '../../toolchain/ts/rompack/build_manifest';
import type { BuildReporter } from '../lib/build_reporter';
import type { RomBuildInputs } from './build_inputs';

/** A file a build publishes in its ROM's companion folder without reading it, at `file` there. */
export type RomAttachment = { file: string; bytes: Buffer };

/** What one ROM is built from: its captured inputs and recipe, and the name of its target. A cart
 * links against the BIOS ROM `bios` and publishes its attachments with its index. */
export type PreparedUnit = {
	inputs: RomBuildInputs; recipe: RomBuildRecipe; sourceFiles: string[];
	scenarioSourceFiles: string[]; linkRoot?: string; target: string;
	bios?: { path: string; bytes: Buffer }; attachments: readonly RomAttachment[];
};

/** The unit's ROM below the folder it is built into: the BIOS lies under `system/`. */
export function unitRom(unit: PreparedUnit): string {
	return (unit.recipe.domain === 'system' ? 'system/' : '') + romFileName(unit.target, unit.recipe.debug);
}

/** Write `files` into the companion folder of the ROM `rom` below `root`. */
export async function writeCompanion(root: string, rom: string, files: readonly RomAttachment[]): Promise<void> {
	for (const { file, bytes } of files) {
		const path = join(root, romCompanion(rom), file);
		await mkdir(dirname(path), { recursive: true });
		await writeFile(path, bytes);
	}
}

/** Compile a unit into `root`, its index and attachments into the ROM's companion folder. */
export async function stageUnit(unit: PreparedUnit, root: string, progress: BuildReporter): Promise<void> {
	const { compileSystem, compileCart } = await import('./compile');
	const romFile = unitRom(unit), directory = dirname(join(root, romFile));
	const { index } = unit.bios === undefined ? await compileSystem(unit, directory, progress) : await compileCart(unit, directory, progress);
	await writeCompanion(root, romFile, [{ file: 'index.bin', bytes: Buffer.from(index) }, ...unit.attachments]);
}
