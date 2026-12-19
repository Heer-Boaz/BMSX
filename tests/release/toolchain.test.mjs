import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

// A cart project outside the repository builds with the installed toolchain release alone: no
// BMSX checkout, no BMSX sources, no Git. `npm test -- release` packs the release first.
const repository = resolve(import.meta.dirname, '../..');
const tarball = join(repository, 'dist/release/bmsx-toolchain-0.0.0.tgz');

function run(command, args, cwd) {
	const result = spawnSync(command, args, { cwd, encoding: 'utf8' });
	assert.equal(result.status, 0, `${command} ${args.join(' ')}\n${result.stdout}\n${result.stderr}`);
}

test('a cart outside the repository builds with the installed toolchain exactly as the repository builds it', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-toolchain-release-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const project = join(root, 'cpu_manual');
	await cp(join(repository, 'carts/cpu_manual'), project, { recursive: true });
	await writeFile(join(project, 'package.json'), JSON.stringify({ name: 'cpu_manual', private: true }));
	run('npm', ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', tarball], project);
	run('npx', ['bmsx-rompacker', '--mode', 'bios'], project);
	run('npx', ['bmsx-rompacker', '--mode', 'rompack', '-romname', 'cpu_manual', '--manifest', 'res/manifest/manifest.rommanifest'], project);
	run(process.execPath, ['--import', 'tsx', 'scripts/rompacker/rompacker.ts', '--mode', 'rompack', '-romname', 'cpu_manual',
		'--project', 'carts/cpu_manual', '--manifest', 'carts/cpu_manual/res/manifest/manifest.rommanifest',
		'--system-rom', 'dist/system/bmsx-bios.rom', '--output-dir', join(root, 'repository')], repository);
	assert.deepEqual(await readFile(join(project, 'dist/cpu_manual.rom')), await readFile(join(root, 'repository/cpu_manual.rom')));
});
