import { cp } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, join, sep } from 'node:path';
import { build, type Metafile } from 'esbuild';
import { assertPlayerBundleBoundary } from '../analysis/product_bundle_boundary';
import { browserOptions, buildBrowserPlayerPackage, buildInputTrace } from './browser_build';
import { NODE_PLAYER_ENTRY_PATH } from './node_build';
import { packRelease, stageRelease } from './release_package';

// Follow emitted imports, not source directories: a shared chunk can itself import another.
function playerFiles(outputs: Metafile['outputs'], entry: string, browser: boolean) {
	const files = new Set([entry]);
	for (const file of files) {
		const output = outputs[file];
		assertPlayerBundleBoundary(file, output.inputs);
		for (const dependency of output.imports) {
			if (!dependency.external) files.add(dependency.path);
			else if (browser) throw new Error(`Browser player imports ${dependency.path} in ${file}`);
		}
	}
	files.delete(entry);
	return files;
}

/** The players, profiler and guest tests share one machine. Only the test runner needs the compiler. */
export async function packPlayerRelease(): Promise<string> {
	const name = 'bmsx-player';
	const packages = createRequire(import.meta.url);
	const stage = (await stageRelease(name)).split(sep).join('/');
	const dist = join(stage, 'dist');
	const options = browserOptions(false, false);
	const { metafile } = await build({
		...options,
		define: { ...options.define, BMSX_BOOTROM_TARGET: '"headless"' },
		entryPoints: {
			'dist/engine': 'hosts/browser/player.ts',
			'bmsx-headless': NODE_PLAYER_ENTRY_PATH,
			'bmsx-test': packages.resolve('studio/node/tooling/test_entry'),
			'bmsx-profile': packages.resolve('studio/node/tooling/profile_entry'),
		},
		outdir: stage, chunkNames: 'dist/player-[hash]', format: 'esm', splitting: true,
		platform: 'node', conditions: ['bmsx-bundle', 'module'], external: ['pngjs'],
	});
	const browser = playerFiles(metafile.outputs, `${stage}/dist/engine.js`, true);
	playerFiles(metafile.outputs, `${stage}/bmsx-headless.js`, false);
	await buildInputTrace(dist, false);
	await buildBrowserPlayerPackage({ directory: dist, debug: false, module: true });
	await cp('deploy/site', join(stage, 'deploy/site'), { recursive: true });
	await build({
		entryPoints: ['scripts/products/local_site.ts', 'scripts/products/browser_site.ts'],
		outdir: join(stage, 'scripts/products'), bundle: true, splitting: true, platform: 'node', format: 'esm', target: 'node22',
		define: { 'import.meta.playerChunks': JSON.stringify(Array.from(browser, file => basename(file))) },
	});
	return packRelease(stage, {
		name, type: 'module', exports: {
			'.': './scripts/products/browser_site.js',
			'./package.json': './package.json',
			'./bmsx-profile': './bmsx-profile.js',
		},
		bin: {
			'bmsx-web': './scripts/products/local_site.js',
			'bmsx-headless': './bmsx-headless.js',
			'bmsx-test': './bmsx-test.js',
			'bmsx-profile': './bmsx-profile.js',
		},
		dependencies: { pngjs: '^7.0.0' }, engines: { node: '>=22.5' },
	});
}
