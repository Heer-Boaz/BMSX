import { cp, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { build } from 'esbuild';
import { buildBrowserStudioPackage } from './browser_build';
import { STUDIO_NATIVE } from './process_scope_build';
import { packRelease, stageRelease } from './release_package';

export async function packStudioRelease(debug: boolean): Promise<string> {
	const name = 'bmsx-studio';
	const stage = await stageRelease(name);
	const { optionalDependencies } = JSON.parse(await readFile('studio/package.json', 'utf8'));
	await cp('studio/README.md', join(stage, 'README.md'));
	// The distributed IDE starts directly in Studio even when its bundle is minified.
	const dist = join(stage, 'dist');
	const { page } = await buildBrowserStudioPackage({ directory: dist, debug, debugBoot: true, force: true });
	const server = 'node/server';
	const directory = join(stage, server);
	// A local JS-only build needs no C++ toolchain. CI supplies both native targets.
	if (existsSync(STUDIO_NATIVE)) await cp(STUDIO_NATIVE, join(directory, 'bin'), { recursive: true });
	for (const file of ['https.mjs', 'setup_https.mjs']) {
		await cp(join('studio/server', file), join(directory, file));
	}
	// Worker URLs are relative to import.meta.url, including in lazy chunks.
	await build({
		entryPoints: {
			'server/serve-dist': 'studio/server/serve-dist.mjs',
			'server/studio-claude': 'studio/server/studio-claude.mjs',
			'server/studio-codex': 'studio/server/studio-codex.mjs',
			'server/studio-mcp-headers': 'studio/server/studio-mcp-headers.mjs',
			'server/headless_worker': 'studio/node/studio/headless_worker.ts',
			program_check_worker: 'studio/node/program_check_worker.ts',
		},
		outdir: join(stage, 'node'), chunkNames: 'server/[name]-[hash]', outExtension: { '.js': '.mjs' },
		platform: 'node', target: 'node22', format: 'esm', bundle: true, splitting: true, minify: !debug,
		external: Object.keys(optionalDependencies),
		conditions: ['bmsx-bundle', 'module'], loader: { '.rgba': 'binary' },
		define: {
			'import.meta.studio': JSON.stringify({ page, dist: relative(directory, dist) }),
		},
		banner: { js: "import { createRequire as bmsxCreateRequire } from 'node:module'; const require = bmsxCreateRequire(import.meta.url);" },
	});
	await cp('studio/node/graph_layout_worker.cjs', join(stage, 'node/graph_layout_worker.cjs'));
	return packRelease(stage, {
		name, type: 'commonjs', engines: { node: '>=22.13' }, optionalDependencies,
		// ELK publishes one worker that also exports its Node endpoint via CommonJS.
		imports: { '#elk-worker': './dist/graph-layout.worker.js' },
		bin: {
			[name]: `./${server}/serve-dist.mjs`,
			'bmsx-studio-claude': `./${server}/studio-claude.mjs`,
			'bmsx-studio-codex': `./${server}/studio-codex.mjs`,
			'bmsx-studio-mcp-headers': `./${server}/studio-mcp-headers.mjs`,
		},
	});
}
