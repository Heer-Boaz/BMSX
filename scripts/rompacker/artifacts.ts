import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { chmod, copyFile, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import type { RomArtifact, RomBuildRecipe } from '../../toolchain/ts/rompack/build_manifest';
import { withArtifactStoreLock } from './artifact_lock';

export const DEFAULT_BUILD_STORE = '.bmsx/builds';
export type PreparedRomArtifact = { artifact: RomArtifact; reused: boolean };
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
		for (const output of artifact.outputs) await chmod(join(stage, output.file), 0o444 & ~process.umask());
		await writeFile(join(stage, 'artifact.json'), JSON.stringify(artifact));
		await chmod(join(stage, 'artifact.json'), 0o444 & ~process.umask());
		try { await rename(stage, this.directory(artifact.id)); }
		catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'ENOTEMPTY' && (error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
			await rm(stage, { recursive: true }); // Concurrent publication of the identical content-addressed bundle.
		}
		await this.publishReference(join(this.root, 'current', cacheSlot(artifact.target, artifact.recipe)), artifact.id);
	}

	/** Export a build as its distribution: every file it publishes but its linker index (for a cart, its
	 * ROM, its attachments and the BIOS it links against), which runs and deploys without this store. */
	public async export(artifact: RomArtifact, outputDirectory: string): Promise<void> {
		for (const output of artifact.outputs) {
			if (basename(output.file) === 'index.bin') continue;
			const destination = join(outputDirectory, output.file);
			try { if (await this.digest(destination) === output.digest) continue; }
			catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
			await mkdir(dirname(destination), { recursive: true });
			const temporary = `${destination}.${randomUUID()}.tmp`;
			try {
				await copyFile(join(this.directory(artifact.id), output.file), temporary);
				await chmod(temporary, 0o666 & ~process.umask()); // Exports are mutable files, never aliases of immutable store content.
				await rename(temporary, destination);
			} finally { await rm(temporary, { force: true }); }
		}
	}

	public async recordExport(artifact: RomArtifact, outputDirectory: string): Promise<void> {
		const rom = artifact.outputs.find(output => output.file.endsWith('.rom'))!;
		await this.publishReference(join(this.root, 'exports', romBuildKey(resolve(outputDirectory, rom.file))), artifact.id);
	}


	public async readExport(path: string, missing: string): Promise<RomArtifact> {
		return this.read(await this.exportId(path, missing));
	}

	/** The build exported at `path` and its ROM as the store holds it. */
	public async readExportRom(path: string, missing: string): Promise<{ id: string; rom: string }> {
		const artifact = await this.readExport(path, missing);
		return { id: artifact.id, rom: join(this.directory(artifact.id), artifact.outputs.find(output => output.file.endsWith('.rom'))!.file) };
	}

	/** A file the build exported at `path` published next to its ROM (`index.bin`, or one the cart's
	 * tools attached); null when it published none by that name. */
	public async readExportFile(path: string, file: string): Promise<Buffer | null> {
		const artifact = await this.readExport(path, `No cached build for ${path}. Rebuild the ROM in this workspace to inspect it.`);
		const output = artifact.outputs.find(output => basename(output.file) === file);
		return output === undefined ? null : readFile(join(this.directory(artifact.id), output.file));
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
	private async digest(path: string): Promise<string> {
		const hash = createHash('sha256');
		for await (const part of createReadStream(path)) hash.update(part);
		return hash.digest('hex');
	}
}
