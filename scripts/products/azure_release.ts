import { randomUUID } from 'node:crypto';
import { cp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { reportBuildDiagnostics } from '../lib/build_reporter';
import { RomArtifactStore } from '../rompacker/artifacts';
import { prepareMediaBuild } from '../rompacker/build';
import { packageBrowserGame } from './browser_package';
import { pushPagesMedia } from './pages_media';

async function main() {
	const site = resolve(process.argv[2]), pages = resolve(process.argv[3]);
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
					media: { directory: join(pages, mediaPath), base: new URL(mediaPath, 'https://heer-boaz.github.io/') },
				});
				files.push(...game.files);
				urls.push(...game.urls);
			});
		} finally { await rm(stage, { recursive: true, force: true }); }
	}
	if (built) await store.prune();
	console.log('GitHub Pages:', await pushPagesMedia(pages, files, 'Publish BMSX cartridge and BIOS media'));

	// A successful push does not mean Pages has served the new paths yet.
	const deadline = Date.now() + 300_000;
	await Promise.all(urls.map(async url => {
		for (;;) {
			const response = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(15000) });
			if (response.ok) return;
			if (response.status !== 404 || Date.now() >= deadline) throw new Error(`${url}: HTTP ${response.status}`);
			await delay(5000);
		}
	}));
	console.log('Azure site ready:', site);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
