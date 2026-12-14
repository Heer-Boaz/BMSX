import { randomUUID } from 'node:crypto';
import { cp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { reportBuildDiagnostics } from '../lib/build_reporter';
import { RomArtifactStore } from '../rompacker/artifacts';
import { prepareMediaBuild } from '../rompacker/build';
import { packageBrowserGame } from './browser_package';

/** The local HTTPS origin and Azure publish the same library and game pages.
 * Only Azure exports the ROMs to a separate GitHub Pages origin. */
export async function buildBrowserSite(site: string, pages?: string) {
	const store = new RomArtifactStore();
	const files: string[] = [], urls: string[] = [];
	await cp('deploy/azure', site, { recursive: true, dereference: true, force: false, errorOnExist: true });
	let built = false;
	for (const target of ['2025', 'nemesis_s']) {
		const stage = store.staging(randomUUID());
		try {
			await store.withSharedAccess(async () => {
				// The builder resolves the BIOS first and keys this cart on that exact system ID.
				const result = await prepareMediaBuild({ domain: 'cart', target, debug: false, optLevel: 3,
					force: false, inputAccess: { kind: 'filesystem' } }, store, stage, reportBuildDiagnostics);
				await store.publishBuild(stage, result);
				built ||= !result.reused;
				const { artifact } = result;
				console.log(`${target}: ${result.reused ? 'cached' : 'built'} ${artifact.id}, BIOS ${artifact.systemId}`);
				const mediaPath = `bmsx-media/${artifact.id}/`;
				const game = await packageBrowserGame(store, artifact, {
					host: 'dist', output: join(site, target), variant: 'player-with-ios',
					media: pages ? { directory: join(pages, mediaPath), base: new URL(mediaPath, 'https://heer-boaz.github.io/') } : undefined,
				});
				files.push(...game.files);
				urls.push(...game.urls);
			});
		} finally { await rm(stage, { recursive: true, force: true }); }
	}
	if (pages && built) await store.prune();
	return { files, urls };
}
