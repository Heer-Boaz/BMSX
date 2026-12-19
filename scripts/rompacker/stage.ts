import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { RomBuildRecipe } from '../../toolchain/ts/rompack/build_manifest';
import type { BuildReporter } from '../lib/build_reporter';
import { romBuildKey } from './artifacts';
import type { RomBuildInputs } from './build_inputs';
import type { LinkedImageObserver } from './rombuilder';

/** The BIOS build a cart links against: its artifact and where its ROM is. */
export type LinkedBios = { id: string; rom: string };

export type PreparedUnit = {
	inputs: RomBuildInputs; recipe: RomBuildRecipe; sourceFiles: string[];
	scenarioSourceFiles: string[]; linkRoot?: string;
};

/** Compile a unit into `root` and describe the artifact it makes. A cart links against `bios`. */
export async function stageUnit(unit: PreparedUnit, root: string, target: string, key: string, progress: BuildReporter,
	observeLinked?: LinkedImageObserver, bios?: LinkedBios) {
	const { compileSystem, compileCart } = await import('./compile');
	const prefix = bios === undefined ? 'system/' : '';
	const directory = join(root, prefix);
	const { rom, index } = bios === undefined
		? await compileSystem(unit, directory, progress, observeLinked)
		: await compileCart(unit, directory, target, await readFile(bios.rom), progress, observeLinked);
	await writeFile(join(directory, 'index.bin'), index);
	const outputs = [
		{ file: prefix + rom.file, digest: rom.digest },
		{ file: prefix + 'index.bin', digest: createHash('sha256').update(index).digest('hex') },
	];
	for (const path of unit.inputs.attachments) {
		const file = unit.inputs.files.get(path)!;
		await writeFile(join(directory, basename(path)), file.bytes);
		outputs.push({ file: prefix + basename(path), digest: file.digest });
	}
	const result = { key, target, recipe: unit.recipe, inputs: unit.inputs.identity, outputs, systemId: bios?.id };
	return { id: romBuildKey(result), ...result };
}
