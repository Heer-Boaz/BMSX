import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { encodeBinary } from 'bmsx-common/serializer/binencoder';
import type { ProgramDataObject } from '../../toolchain/ts/lua/compiler/program_object';
import { compileCart, runProgram } from '../helpers/machine_program';
import { afterTest } from '../helpers/test_cleanup';

const PROBE = 0x12345678;
const MANIFEST = 'shortname: probe\ntitle: Object probe\nbuttons: []\nhardware:\n    - type: rom\n';
// A dependency's own build: it links the objects its package holds, and publishes a note beside the ROM.
const DEPENDENCY_BUILD = `#!/usr/bin/env node
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
const [project, output] = process.argv.slice(2);
rmSync(output, { recursive: true, force: true });
cpSync(new URL('objects', import.meta.url), output + '/link', { recursive: true });
mkdirSync(output + '/attach');
writeFileSync(output + '/attach/note.txt', import.meta.dirname);
`;

/** A package a cart can depend on: its own build, its objects and its Lua. */
async function writeDependency(folder: string, name: string, value: number, object: Uint8Array): Promise<void> {
	await mkdir(join(folder, 'objects'), { recursive: true });
	await writeFile(join(folder, 'package.json'), JSON.stringify({ name, type: 'module', bmsx: { build: './build.js' } }));
	await writeFile(join(folder, 'build.js'), DEPENDENCY_BUILD);
	await chmod(join(folder, 'build.js'), 0o755);
	await writeFile(join(folder, 'objects', 'probe.o'), object);
	await writeFile(join(folder, 'value.lua'), `module<const>\nreturn { value = ${value} }\n`);
}

test('a cart builds from its Lua and what its dependencies make, again only when its inputs change', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-rom-build-'));
	afterTest(t, () => rm(root, { recursive: true, force: true }));
	const project = join(root, 'project'), library = join(project, 'node_modules', 'library'), output = join(root, 'dist');
	await mkdir(join(project, 'res', 'manifest'), { recursive: true });
	// A BIOS build: its ROM and its companion folder.
	const bios = compileCart('module<entry>\nreturn 0', 0).rom;
	await writeFile(join(root, 'bios.rom'), bios); await mkdir(join(root, 'bios.d'));
	await writeFile(join(root, 'bios.d', 'index.bin'), 'bios index');
	await writeFile(join(project, 'res', 'manifest', 'manifest.rommanifest'), MANIFEST);
	await writeFile(join(project, 'package.json'), JSON.stringify({ dependencies: { library: '*' } }));
	await writeFile(join(project, 'entry.lua'), "module<entry>\nlocal data<const> = require('data')\nreturn mem32le[data.probe]\n");
	await writeFile(join(project, 'data.lua'), 'module<const>\nlocal probe<extern>\nreturn { probe = probe }\n');
	const bytes = new Uint8Array(4);
	new DataView(bytes.buffer).setUint32(0, PROBE, true);
	const probe: ProgramDataObject = {
		rodata: { bytes, symbols: [{ name: 'probe', offset: 0, byteCount: 4, alignment: 4 }] },
		data: { bytes: new Uint8Array(0), symbols: [] },
		storageRelocs: [],
	};
	await writeDependency(library, 'library', 1, encodeBinary(probe));
	const build = (...args: string[]) => {
		const result = spawnSync(process.execPath, [
			'--import', 'tsx', 'scripts/rompacker/rompacker.ts', project, '--system-rom', join(root, 'bios.rom'), '--output-dir', output, ...args,
		], { encoding: 'utf8' });
		return { ...result, text: result.stdout + result.stderr };
	};
	const built = (...args: string[]) => {
		const result = build(...args);
		assert.equal(result.status, 0, result.text);
		return result.text;
	};

	assert.match(built(), /Build written/);
	const cart = await readFile(join(output, 'probe.rom'));
	assert.deepEqual(runProgram({ rom: bios, cart }).outcome, { values: [PROBE] });
	assert.match(built(), /Up to date/);
	// A missing BIOS index is copied again, without linking.
	await rm(join(output, 'system', 'bios.d', 'index.bin'));
	assert.doesNotMatch(built(), /Compile cartridge Lua/);
	assert.equal(await readFile(join(output, 'system', 'bios.d', 'index.bin'), 'utf8'), 'bios index');
	await writeFile(join(project, 'entry.lua'), "module<entry>\nlocal data<const> = require('data')\nreturn mem32le[data.probe] + 1\n");
	assert.match(built(), /Build written/);
	const edited = await readFile(join(output, 'probe.rom'));
	assert.deepEqual(runProgram({ rom: bios, cart: edited }).outcome, { values: [PROBE + 1] });
	// Another project's cartridge of the same name in the same folder is no longer this build.
	const other = join(root, 'other');
	await mkdir(join(other, 'res', 'manifest'), { recursive: true });
	await writeFile(join(other, 'res', 'manifest', 'manifest.rommanifest'), MANIFEST);
	await writeFile(join(other, 'entry.lua'), 'module<entry>\nreturn 7\n');
	const replaced = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/rompacker/rompacker.ts', other,
		'--system-rom', join(root, 'bios.rom'), '--output-dir', output], { encoding: 'utf8' });
	assert.equal(replaced.status, 0, replaced.stdout + replaced.stderr);
	assert.match(built(), /Build written/);
	assert.deepEqual(await readFile(join(output, 'probe.rom')), edited);

	// A failed build leaves the previous one.
	await rm(join(library, 'objects', 'probe.o'));
	const unresolved = build();
	assert.notEqual(unresolved.status, 0);
	assert.match(unresolved.text, /^data\.lua:2:7: Nothing in the link defines extern 'probe'\. \[link-value\]$/m);
	assert.deepEqual(await readFile(join(output, 'probe.rom')), edited);
});

test('an override takes both the Lua and the build of a dependency from its folder, for that build alone', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-rom-override-'));
	afterTest(t, () => rm(root, { recursive: true, force: true }));
	const project = join(root, 'project'), installed = join(project, 'node_modules', 'library'), local = join(root, 'local'), output = join(root, 'dist');
	const bios = compileCart('module<entry>\nreturn 0', 0).rom;
	await writeFile(join(root, 'bios.rom'), bios); await mkdir(join(root, 'bios.d'));
	await writeFile(join(root, 'bios.d', 'index.bin'), 'bios index');
	await mkdir(join(project, 'res', 'manifest'), { recursive: true });
	await writeFile(join(project, 'res', 'manifest', 'manifest.rommanifest'), MANIFEST);
	const manifest = JSON.stringify({ dependencies: { library: '*' } });
	await writeFile(join(project, 'package.json'), manifest);
	await writeFile(join(project, 'entry.lua'), "module<entry>\nlocal library<const> = require('library/value')\nreturn library.value\n");
	const object: ProgramDataObject = { rodata: { bytes: new Uint8Array(4), symbols: [{ name: 'probe', offset: 0, byteCount: 4, alignment: 4 }] },
		data: { bytes: new Uint8Array(0), symbols: [] }, storageRelocs: [] };
	await writeDependency(installed, 'library', 1, encodeBinary(object));
	await writeDependency(local, 'library', 2, encodeBinary(object));
	const build = (...args: string[]) => {
		const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/rompacker/rompacker.ts', project,
			'--system-rom', join(root, 'bios.rom'), '--output-dir', output, ...args], { encoding: 'utf8' });
		return { status: result.status, text: result.stdout + result.stderr };
	};
	const built = async (...args: string[]) => {
		const { status, text } = build(...args);
		assert.equal(status, 0, text);
		return { text, values: runProgram({ rom: bios, cart: await readFile(join(output, 'probe.rom')) }).outcome,
			note: await readFile(join(output, 'probe.d', 'note.txt'), 'utf8') };
	};

	const normal = await built();
	assert.deepEqual([normal.values, normal.note], [{ values: [1] }, installed]);
	assert.doesNotMatch(normal.text, /Override/);
	const overridden = await built('--override', `library=${local}`);
	assert.deepEqual([overridden.values, overridden.note], [{ values: [2] }, local]);
	assert.ok(overridden.text.includes(`library from ${local}`), overridden.text);
	// It is said of an unchanged build too.
	assert.match((await built('--override', `library=${local}`)).text, /Override[^]*Up to date/);
	const restored = await built();
	assert.deepEqual([restored.values, restored.note], [{ values: [1] }, installed]);
	assert.equal(await readFile(join(project, 'package.json'), 'utf8'), manifest);

	assert.match(build('--override', `other=${local}`).text, /Cannot override other: it is no dependency/);
	assert.match(build('--override', `library=${root}`).text, /Cannot override library: there is no/);
	assert.match(build('--override', 'library').text, /Expected --override <dependency>=<folder>/);
	await writeFile(join(local, 'package.json'), JSON.stringify({ name: 'other' }));
	assert.match(build('--override', `library=${local}`).text, /Cannot override library: .* is the package other/);
	await writeDependency(join(project, 'node_modules', 'second'), 'second', 3, encodeBinary(object));
	await writeFile(join(project, 'package.json'), JSON.stringify({ dependencies: { library: '*', second: '*' } }));
	assert.match(build().text, /Both library and second bring a build/);
	await writeFile(join(project, 'package.json'), manifest);
	// The build a dependency brings stops the cart's when it fails, as a step of the cart's build: the dependency is not what failed.
	await writeFile(join(installed, 'build.js'), '#!/usr/bin/env node\nprocess.exit(1);\n');
	const failed = build();
	assert.notEqual(failed.status, 0);
	assert.match(failed.text, /The cart's build stopped in the step that library brings/);
});

test('a project without a ROM manifest is a BIOS, which a cart can link against', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-rom-bios-'));
	afterTest(t, () => rm(root, { recursive: true, force: true }));
	const run = (...args: string[]) => {
		const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/rompacker/rompacker.ts', ...args], { encoding: 'utf8' });
		return { status: result.status, text: result.stdout + result.stderr };
	};
	const built = (...args: string[]) => { const { status, text } = run(...args); assert.equal(status, 0, text); };
	// A BIOS from another folder, with one change of its own.
	const project = join(root, 'my-bios'), bios = join(root, 'bios', 'system', 'bmsx-bios.rom');
	await cp('machine/bios', project, { recursive: true });
	built(project, '--output-dir', join(root, 'bios'));
	const original = await readFile(bios);
	const main = await readFile(join(project, 'main.lua'), 'utf8');
	await writeFile(join(project, 'main.lua'), main.replace('BMSX SYSTEM ROM', 'ANOTHER SYSTEM ROM'));
	built(project, '--output-dir', join(root, 'bios'));
	const changed = await readFile(bios);
	assert.notDeepEqual(changed, original);
	assert.ok(changed.includes('ANOTHER SYSTEM ROM'));

	const cart = join(root, 'cart'), output = join(root, 'dist');
	await mkdir(join(cart, 'res', 'manifest'), { recursive: true });
	await writeFile(join(cart, 'res', 'manifest', 'manifest.rommanifest'), MANIFEST);
	await writeFile(join(cart, 'entry.lua'), 'module<entry>\nreturn 1\n');
	built(cart, '--system-rom', bios, '--output-dir', output);
	assert.deepEqual(await readFile(join(output, 'system', 'bmsx-bios.rom')), changed);

	assert.match(run(project, '--system-rom', bios).text, /are for a cart, not a BIOS/);
	await rm(join(cart, 'res'), { recursive: true });
	assert.match(run(cart).text, /is no cart, which has a .* and no BIOS/);
});
