import { spawnSync } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

import { build } from 'esbuild';

import { converterIdentity } from './tools/converter_identity';

/** cartlib as a cart project installs it: the Lua library, and the asset converter, which
 * `bmsx-build` runs before it links a cart, and ROM inspector as programs built with what they use of
 * BMSX. It holds no tool source.
 * `npm run release -w cartlib` packs it as dist/cartlib-0.0.0.tgz. */
const PACKAGE = 'cartlib';
const cartlib = import.meta.dirname;
const releaseDirectory = join(cartlib, 'dist');
const IDENTITY = join(cartlib, 'tools/converter_identity.ts');
const RELEASED_IDENTITY = join(cartlib, 'tools/released_converter_identity.ts');
const CONVERTER = 'bin/convert';
const PROGRAMS = { [CONVERTER]: join(cartlib, 'tools/convert_cli.ts'), 'bin/rominspector': join(cartlib, 'tools/rominspector/rominspector.ts') };
// What the release does not carry as Lua: its tools, their tests, and its own build.
const NOT_LIBRARY = new Set(['tools', 'tests', 'dist', 'node_modules', '.bmsx', '.gitignore', 'package.json', 'release.ts']);

// The package is staged outside cartlib, whose folders are all read as its Lua.
const stage = await mkdtemp(join(tmpdir(), 'cartlib-release-'));
try {
	for (const name of await readdir(cartlib)) {
		if (!NOT_LIBRARY.has(name)) await cp(join(cartlib, name), join(stage, name), { recursive: true });
	}
	await build({
		entryPoints: PROGRAMS,
		outdir: stage,
		bundle: true,
		splitting: true,
		chunkNames: 'bin/chunks/[name]-[hash]',
		platform: 'node',
		format: 'esm',
		target: 'node22',
		// Bundled CommonJS dependencies still call require.
		banner: { js: "#!/usr/bin/env node\nimport { createRequire as cartlibCreateRequire } from 'node:module';\nconst require = cartlibCreateRequire(import.meta.url);" },
		define: { CONVERTER_IDENTITY: JSON.stringify(converterIdentity()) },
		plugins: [{
			name: 'released-identity',
			setup(context) {
				context.onLoad({ filter: /converter_identity\.ts$/ }, async args => args.path === IDENTITY
					? { contents: await readFile(RELEASED_IDENTITY, 'utf8'), loader: 'ts', resolveDir: dirname(RELEASED_IDENTITY) }
					: undefined);
				// The released programs run on Node, which the banner names: the checkout's run through tsx.
				const programs = new Set(Object.values(PROGRAMS));
				context.onLoad({ filter: /[\\/](convert_cli|rominspector)\.ts$/ }, async args => programs.has(args.path)
					? { contents: (await readFile(args.path, 'utf8')).replace(/^#!.*/, ''), loader: 'ts' }
					: undefined);
			},
		}],
		logLevel: 'warning',
	});
	// npm makes only the programs in `bin` executable.
	await chmod(join(stage, `${CONVERTER}.js`), 0o755);
	await writeFile(join(stage, 'package.json'), `${JSON.stringify({
		name: PACKAGE,
		version: '0.0.0',
		type: 'module',
		exports: { './package.json': './package.json' },
		bmsx: { build: `./${CONVERTER}.js` },
		bin: { 'cartlib-rominspector': './bin/rominspector.js' },
		engines: { node: '>=22.5' },
	}, null, '\t')}\n`);
	await mkdir(releaseDirectory, { recursive: true });
	const packed = spawnSync('npm', ['pack', '--json', '--pack-destination', releaseDirectory], { cwd: stage, encoding: 'utf8' });
	if (packed.status !== 0) throw new Error(packed.stderr);
	process.stdout.write(`${relative(process.cwd(), join(releaseDirectory, (JSON.parse(packed.stdout) as Record<string, { filename: string }>)[PACKAGE].filename))}\n`);
} finally {
	await rm(stage, { recursive: true, force: true });
}
