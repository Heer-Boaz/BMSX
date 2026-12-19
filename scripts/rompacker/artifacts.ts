import { createHash, randomUUID } from 'node:crypto';
import { chmod, copyFile, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { romBuildFiles, romCompanion, type RomArtifact, type RomBuildRecipe } from '../../toolchain/ts/rompack/build_manifest';
import { withArtifactStoreLock } from './artifact_lock';

export const DEFAULT_BUILD_STORE = '.bmsx/builds';
/** A prepared build; a cart's names the ROM of the BIOS it links against, which its export carries. */
export type PreparedRomArtifact = { artifact: RomArtifact; reused: boolean; system?: string };
export function romBuildKey(value: unknown): string { return createHash('sha256').update(JSON.stringify(value)).digest('hex'); }
function cacheSlot(target: string, recipe: RomBuildRecipe): string {
	return romBuildKey([target, recipe.domain, recipe.projectRoot, recipe.debug, recipe.optLevel]);
}

/** Immutable bundles commit by directory rename. Mutable exports are never the publication catalog. */
export class RomArtifactStore {
	public constructor(public readonly root = DEFAULT_BUILD_STORE) {}
	public directory(id: string): string { return join(this.root, 'artifacts', id); }
	public staging(id: string): string { return join(this.root, 'staging', id); }
	public withSharedAccess<T>(operation: () => Promise<T>): Promise<T> { return withArtifactStoreLock(this.root, 'shared', operation); }

	public async currentArtifacts(): Promise<RomArtifact[]> {
		const artifacts: RomArtifact[] = [];
		for (const entry of await this.directoryEntries(join(this.root, 'current'))) {
			const id = await readFile(join(this.root, 'current', entry.name), 'utf8');
			artifacts.push(await this.read(id));
		}
		return artifacts;
	}

	public async read(id: string): Promise<RomArtifact> {
		return JSON.parse(await readFile(join(this.directory(id), 'artifact.json'), 'utf8'));
	}

	public async find(target: string, recipe: RomBuildRecipe, key: string): Promise<RomArtifact | undefined> {
		let id: string;
		try { id = await readFile(join(this.root, 'current', cacheSlot(target, recipe)), 'utf8'); }
		catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
		const artifact = await this.read(id);
		return artifact.key === key ? artifact : undefined;
	}

	public async publishBuild(stage: string, result: PreparedRomArtifact): Promise<void> {
		if (!result.reused) await this.publish(stage, result.artifact);
	}

	public async publish(stage: string, artifact: RomArtifact): Promise<void> {
		await mkdir(join(this.root, 'artifacts'), { recursive: true });
		for (const output of romBuildFiles(artifact)) await chmod(join(stage, output.file), 0o444 & ~process.umask());
		await writeFile(join(stage, 'artifact.json'), JSON.stringify(artifact));
		await chmod(join(stage, 'artifact.json'), 0o444 & ~process.umask());
		try { await rename(stage, this.directory(artifact.id)); }
		catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'ENOTEMPTY' && (error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
			await rm(stage, { recursive: true }); // Concurrent publication of the identical content-addressed bundle.
		}
		await this.publishReference(join(this.root, 'current', cacheSlot(artifact.target, artifact.recipe)), artifact.id);
	}

	/** Export a build: its ROM at `outputDirectory/<rom>` and its companion folder, which the export
	 * replaces whole, so no file of an earlier build stays beside the ROM. */
	public export(artifact: RomArtifact, outputDirectory: string): Promise<void> {
		return exportRom(join(this.directory(artifact.id), artifact.rom.file), join(outputDirectory, artifact.rom.file));
	}

	public async recordExport(artifact: RomArtifact, outputDirectory: string): Promise<void> {
		await this.publishReference(join(this.root, 'exports', romBuildKey(resolve(outputDirectory, artifact.rom.file))), artifact.id);
	}


	public async readExport(path: string, missing: string): Promise<RomArtifact> {
		return this.read(await this.exportId(path, missing));
	}

	/** The build exported at `path` and its ROM as the store holds it. */
	public async readExportRom(path: string, missing: string): Promise<{ id: string; rom: string }> {
		const artifact = await this.readExport(path, missing);
		return { id: artifact.id, rom: join(this.directory(artifact.id), artifact.rom.file) };
	}

	/** Only current compiler outputs and their linked BIOSes are cache entries.
	 * Export lookups never extend their lifetime. Readers hold the shared lock. */
	public prune(): Promise<Set<string>> {
		return withArtifactStoreLock(this.root, 'exclusive', async () => {
			const current = new Set<string>();
			for (const artifact of await this.currentArtifacts()) {
				current.add(artifact.id);
				if (artifact.systemId) current.add(artifact.systemId);
			}
			for (const entry of await this.directoryEntries(join(this.root, 'exports'))) {
				const path = join(this.root, 'exports', entry.name);
				if (!current.has(await readFile(path, 'utf8'))) await rm(path);
			}
			await mkdir(join(this.root, 'staging'), { recursive: true });
			for (const entry of await this.directoryEntries(join(this.root, 'artifacts'))) {
				if (!current.has(entry.name)) await rename(this.directory(entry.name), this.staging(randomUUID()));
			}
			await rm(join(this.root, 'staging'), { recursive: true, force: true });
			return current;
		});
	}

	private async exportId(path: string, missing: string): Promise<string> {
		try { return await readFile(join(this.root, 'exports', romBuildKey(resolve(path))), 'utf8'); }
		catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
			throw new Error(missing);
		}
	}

	private async publishReference(path: string, artifact: string): Promise<void> {
		const temporary = this.staging(randomUUID());
		await mkdir(dirname(path), { recursive: true }); await mkdir(dirname(temporary), { recursive: true });
		await writeFile(temporary, artifact);
		await rename(temporary, path);
	}

	private async directoryEntries(path: string) {
		try { return await readdir(path, { withFileTypes: true }); }
		catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error; }
	}
}

/** Copy the ROM at `source` to `destination` and its companion folder to the destination's, replacing
 * what was there. Exports are mutable files, never aliases of immutable store content. */
export async function exportRom(source: string, destination: string): Promise<void> {
	const files = [source, ...await companionFiles(romCompanion(source))];
	const companion = romCompanion(destination);
	await rm(companion, { recursive: true, force: true });
	for (const file of files) {
		const target = file === source ? destination : join(companion, relative(romCompanion(source), file));
		await mkdir(dirname(target), { recursive: true });
		const temporary = `${target}.${randomUUID()}.tmp`;
		try {
			await copyFile(file, temporary);
			await chmod(temporary, 0o666 & ~process.umask());
			await rename(temporary, target);
		} finally { await rm(temporary, { force: true }); }
	}
}

async function companionFiles(directory: string): Promise<string[]> {
	return (await readdir(directory, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name));
}
