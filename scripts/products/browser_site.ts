import { randomUUID } from 'node:crypto';
import { constants, existsSync } from 'node:fs';
import { cp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, join, relative, resolve } from 'node:path';
import { escapeUTF8 } from 'entities';
import { reportBuildDiagnostics } from '../lib/build_reporter';
import { romBuildKey, RomArtifactStore } from '../rompacker/artifacts';
import { prepareCartBuild } from 'cartlib/tools/build';
import { PLAYER_MANIFEST } from './player_page';
import { packageBrowserGame } from './browser_package';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';

const RELEASE_BIOS = join('dist', 'system', `${SYSTEM_ROM_NAME}.rom`);

/** The local HTTPS origin and Azure publish the same library and game pages.
 * Only Azure exports the ROMs to a separate GitHub Pages origin. Each game is
 * a cart project folder; the library shows the cover its build publishes. */
export async function buildBrowserSite(site: string, projects: readonly string[], azure?: { pages: string; previous: string }) {
	const targets = projects.map(project => basename(resolve(project)));
	const pages = azure?.pages;
	const titles = new Map<string, string>();
	const store = new RomArtifactStore();
	const files: string[] = [], urls: string[] = [];
	await cp('deploy/azure', site, { recursive: true, dereference: true, force: false, errorOnExist: true });
	if (azure) {
		// Preserve the complete released player, including the original BIOS and ROM URLs.
		for (const entry of await readdir(azure.previous, { withFileTypes: true })) {
			if (!entry.isDirectory() || targets.includes(entry.name)) continue;
			const source = join(azure.previous, entry.name);
			await cp(source, join(site, entry.name), { recursive: true, mode: constants.COPYFILE_FICLONE });
			const manifest = JSON.parse(await readFile(join(source, PLAYER_MANIFEST), 'utf8'));
			titles.set(entry.name, manifest.name);
		}
	}
	let built = false;
	for (const project of projects) {
		const projectRoot = relative(process.cwd(), resolve(project)) || '.', target = basename(resolve(project));
		const stage = store.staging(randomUUID());
		try {
			await store.withSharedAccess(async () => {
				const result = await prepareCartBuild({ target, projectRoot, debug: false, optLevel: 3, systemRom: RELEASE_BIOS,
					force: false, inputAccess: { kind: 'filesystem' } }, store, stage, reportBuildDiagnostics);
				await store.publishBuild(stage, result);
				built ||= !result.reused;
				const { artifact } = result;
				console.log(`${target}: ${result.reused ? 'cached' : 'built'} ${artifact.id}, BIOS ${artifact.systemId}`);
				// Media are published once per pair of ROMs, whatever else the build publishes.
				const system = await store.read(artifact.systemId!);
				const mediaPath = `bmsx-media/${romBuildKey([system, artifact].map(build => build.outputs.find(output => output.file.endsWith('.rom'))!.digest))}/`;
				const game = await packageBrowserGame(store, artifact, {
					host: 'dist', output: join(site, target), variant: 'player-with-ios',
					media: pages ? { directory: join(pages, mediaPath), base: new URL(mediaPath, 'https://heer-boaz.github.io/') } : undefined,
				});
				if (artifact.outputs.some(output => output.file === 'artwork/cover.png')) {
					await writeFile(join(site, target, 'cover.png'), await readFile(join(store.directory(artifact.id), 'artwork/cover.png')));
				}
				titles.set(target, game.title);
				files.push(...game.files);
				urls.push(...game.urls);
			});
		} finally { await rm(stage, { recursive: true, force: true }); }
	}
	if (pages && built) await store.prune();
	const index = join(site, 'index.html');
	const template = await readFile(index, 'utf8');
	const entries = [...titles.keys()].sort().map(target => {
		const cover = `${target}/${existsSync(join(site, target, 'cover.png')) ? 'cover' : 'icon-512'}.png`;
		return `<li><a href="${target}/"><img src="${cover}" alt=""><span class="label">${escapeUTF8(titles.get(target)!)}</span></a></li>`;
	});
	await writeFile(index, template.replace('{{BMSX_GAMES}}', () => entries.join('\n\t\t\t\t')));
	return { files, urls };
}
