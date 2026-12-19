import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { RomArtifact, RomBuildOutput, RomBuildRecipe } from '../../toolchain/ts/rompack/build_manifest';
import type { BuildReporter } from '../lib/build_reporter';
import { romBuildKey, type PreparedRomArtifact, type RomArtifactStore } from './artifacts';
import type { RomBuildInputs } from './build_inputs';
import type { LinkedImageObserver } from './rombuilder';

/** The BIOS build a cart links against: its artifact and where its ROM is. */
export type LinkedBios = { id: string; rom: string };

export type PreparedUnit = {
	inputs: RomBuildInputs; recipe: RomBuildRecipe; sourceFiles: string[];
	scenarioSourceFiles: string[]; linkRoot?: string;
};

/** A file a build publishes with its ROM without reading it, at `file` in the build. It is no input:
 * another attachment makes another build of the same compilation. */
export type RomAttachment = { file: string; bytes: Buffer; digest: string };

/** The artifact of a compilation and the attachments published with it. */
function describe(build: Omit<RomArtifact, 'id' | 'outputs'>, compiled: readonly RomBuildOutput[], attachments: readonly RomAttachment[]): RomArtifact {
	const result = { key: build.key, target: build.target, recipe: build.recipe, inputs: build.inputs,
		outputs: [...compiled, ...attachments.map(({ file, digest }) => ({ file, digest }))], systemId: build.systemId };
	return { id: romBuildKey(result), ...result };
}

async function writeAttachments(root: string, attachments: readonly RomAttachment[]): Promise<void> {
	for (const { file, bytes } of attachments) {
		await mkdir(dirname(join(root, file)), { recursive: true });
		await writeFile(join(root, file), bytes);
	}
}

/** The build of `cached`'s unchanged compilation with `attachments`: `cached` itself when it publishes
 * these already, else its compiled files, copied into `root`, with these. */
export async function reattach(store: RomArtifactStore, cached: RomArtifact, root: string, attachments: readonly RomAttachment[]): Promise<PreparedRomArtifact> {
	const compiled = cached.outputs.filter(output => output.file.endsWith('.rom') || basename(output.file) === 'index.bin');
	const artifact = describe(cached, compiled, attachments);
	if (artifact.id === cached.id) return { artifact: cached, reused: true };
	for (const { file } of compiled) {
		await mkdir(dirname(join(root, file)), { recursive: true });
		await copyFile(join(store.directory(cached.id), file), join(root, file));
	}
	await writeAttachments(root, attachments);
	return { artifact, reused: false };
}

/** Compile a unit into `root` and describe the artifact it makes with its attachments. A cart links
 * against `bios` and publishes that BIOS ROM under `system/`, so the build runs wherever it is copied. */
export async function stageUnit(unit: PreparedUnit, root: string, target: string, key: string, progress: BuildReporter,
	observeLinked?: LinkedImageObserver, bios?: LinkedBios, attachments: readonly RomAttachment[] = []) {
	const { compileSystem, compileCart } = await import('./compile');
	const prefix = bios === undefined ? 'system/' : '';
	const directory = join(root, prefix);
	const system = bios === undefined ? undefined : await readFile(bios.rom);
	const { rom, index } = system === undefined
		? await compileSystem(unit, directory, progress, observeLinked)
		: await compileCart(unit, directory, target, system, progress, observeLinked);
	await writeFile(join(directory, 'index.bin'), index);
	const compiled = [
		{ file: prefix + rom.file, digest: rom.digest },
		{ file: prefix + 'index.bin', digest: createHash('sha256').update(index).digest('hex') },
	];
	if (system !== undefined) {
		const file = `system/${basename(bios!.rom)}`;
		await mkdir(join(root, 'system'), { recursive: true });
		await writeFile(join(root, file), system);
		compiled.push({ file, digest: createHash('sha256').update(system).digest('hex') });
	}
	await writeAttachments(root, attachments);
	return describe({ key, target, recipe: unit.recipe, inputs: unit.inputs.identity, systemId: bios?.id }, compiled, attachments);
}
