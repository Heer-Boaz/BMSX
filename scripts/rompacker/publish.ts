import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import type { CliUi } from '../lib/cli_ui';
import type { BuildReporter } from '../lib/build_reporter';
import { exportRom, RomArtifactStore, type PreparedRomArtifact } from './artifacts';

export type RomPublishOptions = { outputDirectory: string; storeDirectory: string; verbose: boolean };

/** Prepare a build in a staging folder, publish it unless the store already holds it, and export
 * its files to the output folder; a cart's with the BIOS it links against under `system/`. */
export async function publishRomBuild(ui: CliUi, options: RomPublishOptions,
	prepare: (store: RomArtifactStore, stage: string, progress: BuildReporter) => Promise<PreparedRomArtifact>): Promise<void> {
	const store = new RomArtifactStore(resolve(options.storeDirectory)), stage = store.staging(randomUUID());
	const progress = ui.createProgress(options.verbose);
	try {
		const reused = await store.withSharedAccess(async () => {
			const result = await prepare(store, stage, progress.report);
			if (!result.reused) {
				progress.report({ type: 'phase', message: 'Publish artifact' });
				await store.publishBuild(stage, result);
			}
			progress.report({ type: 'phase', message: 'Export artifact' });
			await store.export(result.artifact, resolve(options.outputDirectory));
			await store.recordExport(result.artifact, options.outputDirectory);
			if (result.system !== undefined) await exportRom(result.system, join(resolve(options.outputDirectory), 'system', basename(result.system)));
			progress.finish(result.reused ? 'Up to date; exact artifact exported' : 'Build published and exported');
			ui.bullet('Artifact', result.artifact.id);
			return result.reused;
		});
		if (!reused) await store.prune();
	} catch (error) {
		progress.fail();
		throw error;
	} finally { await rm(stage, { recursive: true, force: true }); }
}
