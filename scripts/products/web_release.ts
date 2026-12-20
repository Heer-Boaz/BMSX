import { cp } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'esbuild';
import type { STUDIO_PAGES } from 'studio/browser/studio_page';
import { BROWSER_ICONS } from './browser_icons';
import { PLAYER_INPUT_TRACE_SCRIPT, PLAYER_MANIFEST } from './player_page';
import { packRelease, stageRelease } from './release_package';
import { javascriptProductFilename } from './targets';

/** Ship the built Release player, not a compiler or a particular site's publishing tools. */
export async function packWebRelease(): Promise<string> {
	const name = 'bmsx-web';
	const stage = await stageRelease(name);
	await cp('deploy/site', join(stage, 'deploy/site'), { recursive: true });
	for (const file of ['index.html', javascriptProductFilename('browser-player', false), PLAYER_MANIFEST, ...BROWSER_ICONS,
		'player.template.html', 'player.input-trace.template.html', PLAYER_INPUT_TRACE_SCRIPT]) {
		await cp(join('dist', file), join(stage, 'dist', file));
	}
	await build({
		entryPoints: ['scripts/products/local_site.ts', 'scripts/products/browser_site.ts'],
		outdir: join(stage, 'scripts/products'), bundle: true, splitting: true, platform: 'node', format: 'esm', target: 'node22',
	});
	return packRelease(stage, {
		name, type: 'module', exports: './scripts/products/browser_site.js',
		bin: { [name]: './scripts/products/local_site.js' }, engines: { node: '>=22.5' },
	});
}

/** Standalone Studio uses the browser workspace, not the Node development server. */
export async function packStudioRelease({ debug, page, manifest }: typeof STUDIO_PAGES[number]): Promise<string> {
	const name = 'bmsx-studio';
	const stage = await stageRelease(name);
	for (const file of [page, manifest, javascriptProductFilename('browser-studio', debug), ...BROWSER_ICONS,
		'graph-layout.worker.js', 'program-check.worker.js', 'elkjs.LICENSE.txt', 'studio.THIRD_PARTY_NOTICES.txt']) {
		await cp(join('dist', file), join(stage, 'dist', file));
	}
	return packRelease(stage, { name, bin: {} });
}
