import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { romCompanion, type RomArtifact, type RomBuildRecipe } from '../../toolchain/ts/rompack/build_manifest';
import type { BuildReporter } from '../lib/build_reporter';
import type { RomBuildInputs } from './build_inputs';

export type PreparedUnit = {
	inputs: RomBuildInputs; recipe: RomBuildRecipe; sourceFiles: string[];
	scenarioSourceFiles: string[]; linkRoot?: string;
};

/** A file a build publishes in its ROM's companion folder without reading it, at `file` there. */
export type RomAttachment = { file: string; bytes: Buffer };

/** Compile a unit into `root`, its index and attachments into the ROM's companion folder, and describe
 * the build. A cart links against the BIOS ROM `bios`; the BIOS lies under `system/`. */
export async function stageUnit(unit: PreparedUnit, root: string, target: string, progress: BuildReporter,
	bios?: Buffer, attachments: readonly RomAttachment[] = []): Promise<RomArtifact> {
	const { compileSystem, compileCart } = await import('./compile');
	const prefix = bios === undefined ? 'system/' : '';
	const directory = join(root, prefix);
	const { rom, index } = bios === undefined
		? await compileSystem(unit, directory, progress)
		: await compileCart(unit, directory, target, bios, progress);
	const companion = romCompanion(prefix + rom.file);
	const files = [{ file: `${companion}/index.bin`, bytes: index }, ...attachments.map(({ file, bytes }) => ({ file: `${companion}/${file}`, bytes }))];
	for (const { file, bytes } of files) {
		await mkdir(dirname(join(root, file)), { recursive: true });
		await writeFile(join(root, file), bytes);
	}
	const [indexOutput, ...attached] = files.map(({ file, bytes }) => ({ file, digest: createHash('sha256').update(bytes).digest('hex') }));
	const build = { target, recipe: unit.recipe, rom: { file: prefix + rom.file, digest: rom.digest }, index: indexOutput, attachments: attached };
	// The id names the build's content.
	return { id: createHash('sha256').update(JSON.stringify(build)).digest('hex'), ...build };
}
