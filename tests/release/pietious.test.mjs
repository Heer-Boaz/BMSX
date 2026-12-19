import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { test } from 'node:test';

// A game outside the repository builds and plays with its own sources and the installed releases
// alone: the BMSX toolchain, cartlib and the headless host. No BMSX checkout, no cartlib sources, no
// Git. `npm test -- release` packs the releases first.
const repository = resolve(import.meta.dirname, '../..');
const toolchain = join(repository, 'dist/release/bmsx-0.0.0.tgz');
const headless = join(repository, 'dist/release/bmsx-headless-0.0.0.tgz');
const cartlib = join(repository, 'cartlib/dist/cartlib-0.0.0.tgz');
// What a cart's checkout does not hold: installed packages and build output.
const NOT_CHECKED_IN = new Set(['node_modules', '.bmsx', 'dist']);
const DEMO = 'tests/pietious_demo.json';

function run(command, args, cwd) {
	const result = spawnSync(command, args, { cwd, encoding: 'utf8' });
	assert.equal(result.status, 0, `${command} ${args.join(' ')}\n${result.stdout}\n${result.stderr}`);
}

async function captures(directory) {
	const files = (await readdir(directory)).sort();
	return Promise.all(files.map(async file => [file, await readFile(join(directory, file))]));
}

test('a game outside the repository builds and plays with the installed releases exactly as in the repository', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-pietious-release-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const project = join(root, 'pietious');
	await cp(join(repository, 'carts/pietious'), project, { recursive: true, filter: source => !NOT_CHECKED_IN.has(basename(source)) });
	// The cart takes cartlib, which links into its ROM, as a dependency, and the toolchain and the
	// host as tools. Its own dev scripts' tools do not build it, and the offline install cannot fetch them.
	const manifest = JSON.parse(await readFile(join(project, 'package.json'), 'utf8'));
	manifest.dependencies.cartlib = `file:${cartlib}`;
	manifest.devDependencies = { bmsx: `file:${toolchain}`, 'bmsx-headless': `file:${headless}` };
	await writeFile(join(project, 'package.json'), JSON.stringify(manifest));
	run('npm', ['install', '--offline', '--no-audit', '--no-fund'], project);
	run('npx', ['cartlib-build'], project);
	run('npx', ['bmsx-headless', '--system-rom', 'node_modules/bmsx/bios/release/system/bmsx-bios.rom', '--rom', 'dist/pietious.rom',
		'--input-timeline', DEMO, '--capture-dir', join(root, 'captures/outside')], project);

	run(process.execPath, ['--import', 'tsx', 'cartlib/tools/build_cli.ts', 'carts/pietious', '--output-dir', join(root, 'repository')], repository);
	run(process.execPath, ['dist/host_headless.js', '--system-rom', 'dist/system/bmsx-bios.rom', '--rom', join(root, 'repository/pietious.rom'),
		'--input-timeline', join('carts/pietious', DEMO), '--capture-dir', join(root, 'captures/repository')], repository);

	assert.deepEqual(await readFile(join(project, 'dist/pietious.rom')), await readFile(join(root, 'repository/pietious.rom')));
	const played = await captures(join(root, 'captures/outside'));
	assert.notEqual(played.length, 0);
	assert.deepEqual(played, await captures(join(root, 'captures/repository')));
});
