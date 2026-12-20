import { cp } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'esbuild';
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
