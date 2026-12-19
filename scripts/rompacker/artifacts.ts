import { createHash, randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { romBuildFiles, type RomArtifact } from '../../toolchain/ts/rompack/build_manifest';
import { withArtifactStoreLock } from './artifact_lock';

export const DEFAULT_BUILD_STORE = '.bmsx/builds';

/** Studio's builds: immutable bundles that commit by directory rename. */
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
		// The current build of a target and recipe.
		const { target, recipe } = artifact;
		const slot = createHash('sha256').update(JSON.stringify([target, recipe.domain, recipe.projectRoot, recipe.debug, recipe.optLevel])).digest('hex');
		await this.publishReference(join(this.root, 'current', slot), artifact.id);
	}

	/** Only current builds stay. Readers hold the shared lock. */
	public prune(): Promise<Set<string>> {
		return withArtifactStoreLock(this.root, 'exclusive', async () => {
			const current = new Set<string>();
			for (const artifact of await this.currentArtifacts()) current.add(artifact.id);
			await mkdir(join(this.root, 'staging'), { recursive: true });
			for (const entry of await this.directoryEntries(join(this.root, 'artifacts'))) {
				if (!current.has(entry.name)) await rename(this.directory(entry.name), this.staging(randomUUID()));
			}
			await rm(join(this.root, 'staging'), { recursive: true, force: true });
			return current;
		});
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
