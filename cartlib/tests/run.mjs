import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

// cartlib's tooling tests: every file, or the files named, bundled and run
// side by side.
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
		packages: 'external', conditions: ['bmsx-bundle'], format: 'esm', splitting: true, outExtension: { '.js': '.mjs' },
		loader: { '.rgba': 'binary', '.glsl': 'text', '.wgsl': 'text' }, tsconfig: join(import.meta.dirname, 'tsconfig.json'),
		sourcemap: 'linked', sourcesContent: false,
	});
	const bundles = tests.map(test => join(compiled, test.slice(cartlib.length + 1).replace(/\.ts$/, '.mjs')));
	status = spawnSync(process.execPath, ['--enable-source-maps', '--test', '--test-concurrency=16',
		...args.filter(arg => !arg.endsWith('.ts')), ...bundles], { stdio: 'inherit' }).status ?? 1;
} finally {
	rmSync(compiled, { recursive: true, force: true });
}
process.exit(status);
