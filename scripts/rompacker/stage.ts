import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { romCompanion, type RomArtifact, type RomBuildRecipe } from '../../toolchain/ts/rompack/build_manifest';
import type { BuildReporter } from '../lib/build_reporter';
import type { RomBuildInputs } from './build_inputs';
import { romFileName } from './rombuilder';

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

/** Compile a unit into `root`, its index and attachments into the ROM's companion folder, and describe
 * the build. */
export async function stageUnit(unit: PreparedUnit, root: string, progress: BuildReporter): Promise<RomArtifact> {
	const { compileSystem, compileCart } = await import('./compile');
	const romFile = unitRom(unit), directory = dirname(join(root, romFile));
	const { rom, index } = unit.bios === undefined ? await compileSystem(unit, directory, progress) : await compileCart(unit, directory, progress);
	const files = [{ file: 'index.bin', bytes: Buffer.from(index) }, ...unit.attachments];
	await writeCompanion(root, romFile, files);
	const [indexOutput, ...attached] = files.map(({ file, bytes }) => ({ file: `${romCompanion(romFile)}/${file}`, digest: createHash('sha256').update(bytes).digest('hex') }));
	const build = { target: unit.target, recipe: unit.recipe, rom: { file: romFile, digest: rom.digest }, index: indexOutput, attachments: attached };
	// The id names the build's content.
	return { id: createHash('sha256').update(JSON.stringify(build)).digest('hex'), ...build };
}
