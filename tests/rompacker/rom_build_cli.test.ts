import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { encodeBinary } from 'bmsx-common/serializer/binencoder';
import type { ProgramDataObject } from '../../toolchain/ts/lua/compiler/program_object';
import { compileCart, runProgram } from '../helpers/machine_program';
import { afterTest } from '../helpers/test_cleanup';

const PROBE = 0x12345678;

test('the rompacker links a cartridge from Lua sources and object files', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-rom-build-'));
	afterTest(t, () => rm(root, { recursive: true, force: true }));
	const project = join(root, 'project'), objects = join(root, 'objects'), output = join(root, 'dist');
	await mkdir(project); await mkdir(objects);
	// A BIOS build: its ROM and its companion folder.
	const bios = compileCart('module<entry>\nreturn 0', 0).rom;
	await writeFile(join(root, 'bios.rom'), bios); await mkdir(join(root, 'bios.d'));
	await writeFile(join(root, 'cart.rommanifest'), 'shortname: probe\ntitle: Object probe\nhardware:\n    - type: rom\n');
	await writeFile(join(project, 'entry.lua'), "module<entry>\nlocal data<const> = require('data')\nreturn mem32le[data.probe]\n");
	await writeFile(join(project, 'data.lua'), 'module<const>\nlocal probe<extern>\nreturn { probe = probe }\n');
	const bytes = new Uint8Array(4);
	new DataView(bytes.buffer).setUint32(0, PROBE, true);
	const probe: ProgramDataObject = {
		rodata: { bytes, symbols: [{ name: 'probe', offset: 0, byteCount: 4, alignment: 4 }] },
		data: { bytes: new Uint8Array(0), symbols: [] },
		storageRelocs: [],
	};
	await writeFile(join(objects, 'probe.o'), encodeBinary(probe));
	const build = () => spawnSync(process.execPath, [
		'--import', 'tsx', 'scripts/rompacker/rompacker.ts', '--project', project, '--link-dir', objects,
		'--manifest', join(root, 'cart.rommanifest'), '--system-rom', join(root, 'bios.rom'), '--output-dir', output,
	], { encoding: 'utf8' });

	const linked = build();
	assert.equal(linked.status, 0, linked.stdout + linked.stderr);
	const cart = await readFile(join(output, 'probe.rom'));
	assert.deepEqual(runProgram({ rom: bios, cart }).outcome, { values: [PROBE] });

	// A failed build leaves the previous one.
	await rm(join(objects, 'probe.o'));
	const unresolved = build();
	assert.notEqual(unresolved.status, 0);
	assert.match(unresolved.stdout + unresolved.stderr, /^data\.lua:2:7: Nothing in the link defines extern 'probe'\. \[link-value\]$/m);
	assert.deepEqual(await readFile(join(output, 'probe.rom')), cart);
	assert.deepEqual((await readdir(output)).sort(), ['probe.d', 'probe.rom', 'system']);
});
