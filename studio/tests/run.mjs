import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

// Workspace packages are sources and get bundled; what resolves into
// node_modules is installed and stays external.
const installedExternal = {
	name: 'installed-external',
	setup(bundle) {
		bundle.onResolve({ filter: /^[^./]/ }, async ({ path, kind, resolveDir, pluginData }) => {
			if (pluginData === installedExternal) return undefined;
			const resolved = await bundle.resolve(path, { kind, resolveDir, pluginData: installedExternal });
			return resolved.path.includes(`${sep}node_modules${sep}`) ? { path, external: true } : resolved;
		});
	},
};

// Studio's tests: every file, or the files named. Each is bundled, so shaders
// load as text and the guest runs at bundled speed; one process per file,
// because the runner keeps finished tests and their closures, so a flow's
// Studio stays alive until its process ends.
const studio = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const files = args.filter(arg => arg.endsWith('.ts'));
const options = args.filter(arg => !arg.endsWith('.ts'));
const tests = files.length === 0 ? readdirSync(join(studio, 'tests')).filter(name => name.endsWith('.test.ts')).map(name => join(studio, 'tests', name)) : files.map(file => resolve(file));

mkdirSync(join(studio, '.bmsx'), { recursive: true });
const compiled = mkdtempSync(join(studio, '.bmsx', 'test-'));
let status = 1;
try {
	await build({
		entryPoints: [...tests, join(studio, 'node/program_check_worker.ts')],
		outbase: studio,
		outdir: compiled,
		bundle: true,
		platform: 'node',
		target: 'node22',
		plugins: [installedExternal],
		conditions: ['bmsx-bundle'],
		format: 'esm',
		splitting: true,
		outExtension: { '.js': '.mjs' },
		loader: { '.rgba': 'binary', '.glsl': 'text', '.wgsl': 'text' },
		tsconfig: join(studio, 'tsconfig.json'),
		sourcemap: 'linked',
		sourcesContent: false,
	});
	const bundles = tests.map(test => join(compiled, 'tests', test.slice(join(studio, 'tests').length + 1).replace(/\.ts$/, '.mjs')));
	const run = spawnSync(process.execPath, ['--enable-source-maps', '--test', '--max-old-space-size=768', '--test-concurrency=8', ...options, ...bundles], {
		stdio: 'inherit',
		env: { ...process.env, BMSX_PROGRAM_CHECK_WORKER: join(compiled, 'node/program_check_worker.mjs') },
	});
	status = run.status ?? 1;
} finally {
	rmSync(compiled, { recursive: true, force: true });
}
process.exit(status);
