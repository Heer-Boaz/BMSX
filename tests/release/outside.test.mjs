import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { access, constants, cp, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { test } from 'node:test';
import { buildWithStudio } from './studio.mjs';

// Carts outside the repository build and play with their own sources and the installed releases
// alone: no BMSX checkout, no cartlib sources, no Git. Each must equal the repository's build and
// play. `npm test -- release` packs the releases first.
const repository = resolve(import.meta.dirname, '../..');
const toolchain = join(repository, 'dist/release/bmsx-sdk-0.0.0.tgz');
const studio = join(repository, 'dist/release/bmsx-studio-0.0.0.tgz');
const player = join(repository, 'dist/release/bmsx-player-0.0.0.tgz');
const TOOLS = { 'bmsx-sdk': `file:${toolchain}`, 'bmsx-player': `file:${player}` };
// What a cart's checkout does not hold: installed packages and build output.
const NOT_CHECKED_IN = new Set(['node_modules', '.bmsx', 'dist']);
// The carts take no input: the timeline only captures a frame after they started.
const CAPTURE = JSON.stringify([{ frame: 30, capture: true }]);

test('a development link can execute the rebuilt tools without another npm install', async () => {
	// npm fixes permissions on install or link. Existing links use the files exactly as built.
	for (const name of [...Object.keys(TOOLS), 'bmsx-studio']) {
		const stage = join(repository, 'dist/release', name);
		const { bin } = JSON.parse(await readFile(join(stage, 'package.json'), 'utf8'));
		for (const file of Object.values(bin)) await access(join(stage, file), constants.X_OK);
	}
});

function run(command, args, cwd) {
	const result = spawnSync(command, args, { cwd, encoding: 'utf8' });
	assert.equal(result.status, 0, `${command} ${args.join(' ')}\n${result.stdout}\n${result.stderr}`);
	return result.stdout;
}

async function captures(directory) {
	const files = (await readdir(directory)).sort();
	return Promise.all(files.map(async file => [file, await readFile(join(directory, file))]));
}

/** Copy a cart's checkout out of the repository, install the releases, build and play it there and in the
 * repository; returns what both runs printed. */
async function playOutside(t, cart, manifest, build, repositoryBuild) {
	const root = await mkdtemp(join(tmpdir(), `bmsx-${cart}-release-`));
	t.after(() => rm(root, { recursive: true, force: true }));
	const project = join(root, cart), timeline = join(root, 'capture.json');
	await cp(join(repository, 'carts', cart), project, { recursive: true, filter: source => !NOT_CHECKED_IN.has(basename(source)) });
	await writeFile(join(project, 'package.json'), JSON.stringify({ name: cart, private: true, ...manifest }));
	await writeFile(timeline, CAPTURE);
	run('npm', ['install', '--offline', '--no-audit', '--no-fund'], project);
	run('npx', build, project);
	const played = run('npx', ['bmsx-headless', '--system-rom', 'dist/system/bmsx-bios.rom', '--rom', `dist/${cart}.rom`,
		'--input-timeline', timeline, '--capture-dir', join(root, 'captures/outside')], project);
	run(process.execPath, [...repositoryBuild, '--output-dir', join(root, 'repository')], repository);
	const replayed = run(process.execPath, ['dist/host_headless.js', '--system-rom', 'dist/system/bmsx-bios.rom', '--rom', join(root, `repository/${cart}.rom`),
		'--input-timeline', timeline, '--capture-dir', join(root, 'captures/repository')], repository);

	assert.deepEqual(await readFile(join(project, `dist/${cart}.rom`)), await readFile(join(root, `repository/${cart}.rom`)));
	const frames = await captures(join(root, 'captures/outside'));
	assert.notEqual(frames.length, 0);
	assert.deepEqual(frames, await captures(join(root, 'captures/repository')));
	run('npx', ['bmsx-web', `dist/${cart}.rom`], project);
	const site = join(project, 'dist/site');
	assert.ok((await readFile(join(site, 'index.html'), 'utf8')).includes(`href="${cart}/"`));
	for (const file of [`${cart}.rom`, 'system/bmsx-bios.rom']) {
		assert.deepEqual(await readFile(join(site, cart, file)), await readFile(join(project, 'dist', file)));
	}
	const published = join(site, cart);
	const kit = join(project, 'node_modules/bmsx-player/dist');
	const page = await readFile(join(published, 'index.html'), 'utf8');
	assert.match(page, /<script type="module" src="engine.js"/);
	const engine = await readFile(join(published, 'engine.js'), 'utf8');
	assert.equal(engine, await readFile(join(kit, 'engine.js'), 'utf8'));
	const chunks = Array.from(engine.matchAll(/"\.\/(player-[\w-]+\.js)"/g), match => match[1]);
	assert.ok(chunks.length);
	for (const chunk of chunks) {
		assert.deepEqual(await readFile(join(published, chunk)), await readFile(join(kit, chunk)));
	}
	if (cart === 'cartlib_test') {
		await t.test('installed Studio serves the cart and builds and starts it through MCP', () => buildWithStudio(project, cart));
		// Renaming the suite after the last build must not require another ROM or index.
		await rename(join(project, 'tests/eventmatcher_assert.lua'), join(project, 'tests/renamed_assert.lua'));
		const result = run('npx', ['bmsx-test', cart, '--test', 'tests/renamed_assert.lua', '--case', 'matching_and_composition'], project);
		assert.match(result, /matching_and_composition: passed/);
	}
	return [played, replayed];
}

test('a cart outside the repository builds with the installed toolchain and plays on the installed headless host as in the repository', async t => {
	const printed = output => output.split('\n').filter(line => line.startsWith('CPU:'));
	const [played, replayed] = await playOutside(t, 'cpu_manual', { devDependencies: TOOLS },
		['bmsx-rompacker', '--manifest', 'res/manifest/manifest.rommanifest'],
		['--import', 'tsx', 'scripts/rompacker/rompacker.ts', '--project', 'carts/cpu_manual',
			'--manifest', 'carts/cpu_manual/res/manifest/manifest.rommanifest', '--system-rom', 'dist/system/bmsx-bios.rom']);
	assert.notEqual(printed(played).length, 0);
	assert.deepEqual(printed(played), printed(replayed));
});

// cartlib's development and release outside the repository: its own Git checkout and the installed BMSX
// release, nothing else. The cartlib release it packs builds a cart outside the repository that plays as
// the repository's build does. It moves to cartlib with cartlib's own repository.
test('cartlib releases from its own checkout with the installed BMSX release alone, and its release builds a cart that plays as in the repository', async t => {
	const root = await mkdtemp(join(tmpdir(), 'cartlib-checkout-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	for (const file of run('git', ['ls-files', 'cartlib'], repository).split('\n').filter(Boolean)) await cp(join(repository, file), join(root, file));
	const checkout = join(root, 'cartlib');
	run('git', ['init', '--quiet'], checkout);
	const manifest = JSON.parse(await readFile(join(checkout, 'package.json'), 'utf8'));
	manifest.dependencies['bmsx-sdk'] = `file:${toolchain}`;
	await writeFile(join(checkout, 'package.json'), JSON.stringify(manifest));
	for (const command of [['install', '--offline', '--no-audit', '--no-fund'], ['run', 'typecheck'], ['test'], ['run', 'release']]) run('npm', command, checkout);
	await playOutside(t, 'cartlib_test', { dependencies: { cartlib: `file:${join(checkout, 'dist/cartlib-0.0.0.tgz')}` },
		scripts: { build: 'cartlib-build' }, devDependencies: { ...TOOLS, 'bmsx-studio': `file:${studio}` } },
		['cartlib-build'], ['--import', 'tsx', 'cartlib/tools/build_cli.ts', 'carts/cartlib_test']);
});
