import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import { build } from 'esbuild';

import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import { RomArtifactStore } from '../rompacker/artifacts';
import { sourceTreeIdentity, TOOLCHAIN_ROOTS } from '../rompacker/build_state';

/** The toolchain as a cart project installs it: the package's bin (the ROM builder and inspector),
 * the modules it exports, and the BIOS builds they link against. It holds no BMSX source. */
const PACKAGE = 'bmsx';
const RELEASE_DIRECTORY = 'dist/release';
const SYSTEM_BUILD = resolve('scripts/rompacker/system_build.ts');
const RELEASED_SYSTEM = resolve('scripts/rompacker/released_system.ts');

function run(args: readonly string[]): void {
	const result = spawnSync(process.execPath, ['--import', 'tsx', ...args], { stdio: 'inherit' });
	if (result.status !== 0) throw new Error(`${args.join(' ')} failed.`);
}

/** Build both BIOS recipes, bundle the tools with the BIOS builds in place of the BIOS sources, and
 * pack the result. Returns the tarball's path. */
export async function buildToolchainRelease(): Promise<string> {
	const store = new RomArtifactStore();
	const stage = join(RELEASE_DIRECTORY, PACKAGE);
	// The package serves each module it exports under the same specifier, bundled.
	const manifest = JSON.parse(await readFile('package.json', 'utf8')) as { exports: Record<string, string>; bin: Record<string, string> };
	const exported = Object.entries(manifest.exports).filter(([, target]) => target.endsWith('.ts')).map(([specifier, target]) => [specifier.slice(2), target] as const);
	const tools = Object.entries(manifest.bin).map(([command, target]) => [command, basename(target, '.ts'), target] as const);
	await rm(stage, { recursive: true, force: true });
	for (const debug of [false, true]) {
		run(['scripts/rompacker/bios.ts', ...debug ? ['--debug'] : []]);
		const artifact = await store.readExport(join('dist', 'system', `${SYSTEM_ROM_NAME}${debug ? '.debug' : ''}.rom`), 'The BIOS build was not exported.');
		const directory = join(stage, 'bios', debug ? 'debug' : 'release');
		for (const file of ['artifact.json', ...artifact.outputs.map(output => output.file)]) {
			await mkdir(dirname(join(directory, file)), { recursive: true });
			await copyFile(join(store.directory(artifact.id), file), join(directory, file));
		}
	}
	await build({
		entryPoints: { ...Object.fromEntries(tools.map(([, name, target]) => [name, target])), ...Object.fromEntries(exported) },
		outdir: stage,
		bundle: true,
		splitting: true,
		chunkNames: 'chunks/[name]-[hash]',
		platform: 'node',
		format: 'esm',
		target: 'node22',
		// Bundled CommonJS dependencies still call require.
		banner: { js: "#!/usr/bin/env node\nimport { createRequire as bmsxCreateRequire } from 'node:module';\nconst require = bmsxCreateRequire(import.meta.url);" },
		define: { BMSX_TOOLCHAIN_IDENTITY: JSON.stringify(sourceTreeIdentity(TOOLCHAIN_ROOTS, { kind: 'filesystem' })) },
		plugins: [{
			name: 'released-system',
			setup(context) {
				context.onLoad({ filter: /system_build\.ts$/ }, async args => args.path === SYSTEM_BUILD
					? { contents: await readFile(RELEASED_SYSTEM, 'utf8'), loader: 'ts', resolveDir: dirname(RELEASED_SYSTEM) }
					: undefined);
			},
		}],
		logLevel: 'warning',
	});
	await writeFile(join(stage, 'package.json'), `${JSON.stringify({
		name: PACKAGE,
		version: '0.0.0',
		type: 'module',
		exports: { './package.json': './package.json', ...Object.fromEntries(exported.map(([path]) => [`./${path}`, `./${path}.js`])) },
		bin: Object.fromEntries(tools.map(([command, name]) => [command, `./${name}.js`])),
		engines: { node: '>=22.5' },
	}, null, '\t')}\n`);
	const packed = spawnSync('npm', ['pack', '--json', '--pack-destination', resolve(RELEASE_DIRECTORY)], { cwd: stage, encoding: 'utf8' });
	if (packed.status !== 0) throw new Error(packed.stderr);
	return join(RELEASE_DIRECTORY, (JSON.parse(packed.stdout) as Record<string, { filename: string }>)[PACKAGE].filename);
}
