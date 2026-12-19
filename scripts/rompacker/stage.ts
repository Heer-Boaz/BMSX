import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { romCompanion, type RomArtifact, type RomBuildRecipe } from '../../toolchain/ts/rompack/build_manifest';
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

/** A file a build publishes in its ROM's companion folder without reading it, at `file` there. It is no
 * input: another attachment makes another build of the same compilation. */
export type RomAttachment = { file: string; bytes: Buffer; digest: string };

type Compiled = Pick<RomArtifact, 'rom' | 'index'>;

/** The artifact of a compilation and the attachments published with it. */
function describe(build: Omit<RomArtifact, 'id' | 'rom' | 'index' | 'attachments'>, compiled: Compiled, attachments: readonly RomAttachment[]): RomArtifact {
	const companion = romCompanion(compiled.rom.file);
	const result = { key: build.key, target: build.target, recipe: build.recipe, inputs: build.inputs, rom: compiled.rom, index: compiled.index,
		attachments: attachments.map(({ file, digest }) => ({ file: `${companion}/${file}`, digest })), systemId: build.systemId };
	return { id: romBuildKey(result), ...result };
}

async function writeAttachments(root: string, artifact: RomArtifact, attachments: readonly RomAttachment[]): Promise<void> {
	for (let index = 0; index < attachments.length; index += 1) {
		const file = join(root, artifact.attachments[index].file);
		await mkdir(dirname(file), { recursive: true });
		await writeFile(file, attachments[index].bytes);
	}
}

/** The build of `cached`'s unchanged compilation with `attachments`: `cached` itself when it publishes
 * these already, else its ROM and index, copied into `root`, with these. */
export async function reattach(store: RomArtifactStore, cached: RomArtifact, root: string, attachments: readonly RomAttachment[]): Promise<PreparedRomArtifact> {
	const artifact = describe(cached, cached, attachments);
	if (artifact.id === cached.id) return { artifact: cached, reused: true };
	for (const { file } of [cached.rom, cached.index]) {
		await mkdir(dirname(join(root, file)), { recursive: true });
		await copyFile(join(store.directory(cached.id), file), join(root, file));
	}
	await writeAttachments(root, artifact, attachments);
	return { artifact, reused: false };
}

/** Compile a unit into `root` and describe the artifact it makes with its attachments. A cart links against `bios`. */
export async function stageUnit(unit: PreparedUnit, root: string, target: string, key: string, progress: BuildReporter,
	observeLinked?: LinkedImageObserver, bios?: LinkedBios, attachments: readonly RomAttachment[] = []) {
	const { compileSystem, compileCart } = await import('./compile');
	const prefix = bios === undefined ? 'system/' : '';
	const directory = join(root, prefix);
	const { rom, index } = bios === undefined
		? await compileSystem(unit, directory, progress, observeLinked)
		: await compileCart(unit, directory, target, await readFile(bios.rom), progress, observeLinked);
	const compiled: Compiled = { rom: { file: prefix + rom.file, digest: rom.digest },
		index: { file: `${romCompanion(prefix + rom.file)}/index.bin`, digest: createHash('sha256').update(index).digest('hex') } };
	await mkdir(dirname(join(root, compiled.index.file)), { recursive: true });
	await writeFile(join(root, compiled.index.file), index);
	const artifact = describe({ key, target, recipe: unit.recipe, inputs: unit.inputs.identity, systemId: bios?.id }, compiled, attachments);
	await writeAttachments(root, artifact, attachments);
	return artifact;
}
