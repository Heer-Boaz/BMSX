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

// cartlib's tooling tests: every file, or the files named, bundled and run
// side by side from cartlib's folder, as `npm test` runs them in a checkout.
const cartlib = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const named = args.filter(arg => arg.endsWith('.ts')).map(file => resolve(file));
const tests = named.length !== 0 ? named : readdirSync(import.meta.dirname).filter(name => name.endsWith('.test.ts')).map(name => join(import.meta.dirname, name));

mkdirSync(join(cartlib, '.bmsx'), { recursive: true });
const compiled = mkdtempSync(join(cartlib, '.bmsx', 'test-'));
let status = 1;
try {
	await build({
		entryPoints: tests, outbase: cartlib, outdir: compiled, bundle: true, platform: 'node', target: 'node22',
		plugins: [installedExternal], conditions: ['bmsx-bundle'], format: 'esm', splitting: true, outExtension: { '.js': '.mjs' },
		loader: { '.rgba': 'binary', '.glsl': 'text', '.wgsl': 'text' }, tsconfig: join(import.meta.dirname, 'tsconfig.json'),
		sourcemap: 'linked', sourcesContent: false,
	});
	const bundles = tests.map(test => join(compiled, test.slice(cartlib.length + 1).replace(/\.ts$/, '.mjs')));
	status = spawnSync(process.execPath, ['--enable-source-maps', '--test', '--test-concurrency=16',
		...args.filter(arg => !arg.endsWith('.ts')), ...bundles], { cwd: cartlib, stdio: 'inherit' }).status ?? 1;
} finally {
	rmSync(compiled, { recursive: true, force: true });
}
process.exit(status);
