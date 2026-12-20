import { cp } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';
import { build } from 'esbuild';
import { PROCESS_SCOPE_SUPPORTED, PROCESS_SCOPE_TARGET } from 'studio/node/codex/process_scope/product';
import { buildBrowserStudioPackage } from './browser_build';
import { buildProcessScope } from './process_scope_build';
import { packRelease, stageRelease } from './release_package';

export async function packStudioRelease(debug: boolean): Promise<string> {
	const name = 'bmsx-studio';
	const stage = await stageRelease(name);
	await cp('studio/README.md', join(stage, 'README.md'));
	// The distributed IDE opens debug media even when the IDE itself is a production bundle.
	const dist = join(stage, 'dist');
	const { page } = await buildBrowserStudioPackage({ directory: dist, debug, debugCart: true, force: true });
	const server = 'node/server';
	const directory = join(stage, server);
	for (const file of ['https.mjs', 'setup_https.mjs', 'studio-codex.mjs', 'studio-mcp-headers.mjs']) {
		await cp(join('studio/server', file), join(directory, file));
	}
	// Worker URLs and the native helper are relative to import.meta.url, including in lazy chunks.
	await build({
		entryPoints: {
			'server/serve-dist': 'studio/server/serve-dist.mjs',
			'server/headless_worker': 'studio/node/studio/headless_worker.ts',
			program_check_worker: 'studio/node/program_check_worker.ts',
		},
		outdir: join(stage, 'node'), chunkNames: 'server/[name]-[hash]', outExtension: { '.js': '.mjs' },
		platform: 'node', target: 'node22', format: 'esm', bundle: true, splitting: true, minify: !debug,
		conditions: ['bmsx-bundle', 'module'], loader: { '.rgba': 'binary' },
		define: {
			'import.meta.studio': JSON.stringify({ page, dist: relative(directory, dist) }),
			BMSX_STUDIO_SCOPE_TARGET: JSON.stringify(PROCESS_SCOPE_SUPPORTED ? PROCESS_SCOPE_TARGET : null),
		},
		banner: { js: "import { createRequire as bmsxCreateRequire } from 'node:module'; const require = bmsxCreateRequire(import.meta.url);" },
	});
	await cp('studio/node/graph_layout_worker.cjs', join(stage, 'node/graph_layout_worker.cjs'));
	if (PROCESS_SCOPE_SUPPORTED) {
		const binary = await buildProcessScope({ debug: false, force: false });
		await cp(binary, join(directory, basename(binary)));
	}
	return packRelease(stage, {
		name, type: 'commonjs', engines: { node: '>=22.13' },
		// ELK publishes one worker that also exports its Node endpoint via CommonJS.
		imports: { '#elk-worker': './dist/graph-layout.worker.js' },
		bin: { [name]: `./${server}/serve-dist.mjs`, 'bmsx-studio-codex': `./${server}/studio-codex.mjs` },
	});
}
