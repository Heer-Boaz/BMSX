import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { encodeBinary } from 'bmsx-common/serializer/binencoder';
import type { ProgramDataObject } from '../../toolchain/ts/lua/compiler/program_object';
import { compileCart, runProgram } from '../helpers/machine_program';
import { afterTest } from '../helpers/test_cleanup';

const PROBE = 0x12345678;

test('the build CLI links a cartridge from Lua sources and object files', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-rom-build-'));
	afterTest(t, () => rm(root, { recursive: true, force: true }));
	const bios = compileCart('module<entry>\nreturn 0', 0).rom;
	await writeFile(join(root, 'bios.rom'), bios);
	await writeFile(join(root, 'cart.rommanifest'), 'shortname: probe\ntitle: Object probe\nhardware:\n    - type: rom\n');
	await writeFile(join(root, 'entry.lua'), "module<entry>\nlocal data<const> = require('data')\nreturn mem32le[data.probe]\n");
	await writeFile(join(root, 'data.lua'), 'module<const>\nlocal probe<extern>\nreturn { probe = probe }\n');
	const bytes = new Uint8Array(4);
	new DataView(bytes.buffer).setUint32(0, PROBE, true);
	const probe: ProgramDataObject = {
		rodata: { bytes, symbols: [{ name: 'probe', offset: 0, byteCount: 4, alignment: 4 }] },
		data: { bytes: new Uint8Array(0), symbols: [] },
		storageRelocs: [],
	};
	await writeFile(join(root, 'probe.o'), encodeBinary(probe));
	const build = (...objects: string[]) => spawnSync(process.execPath, [
		'--import', 'tsx', 'scripts/rombuild/rombuild.ts', '-o', join(root, 'cart.rom'),
		'--manifest', join(root, 'cart.rommanifest'), '--system-rom', join(root, 'bios.rom'), '--root', root,
		join(root, 'entry.lua'), join(root, 'data.lua'), ...objects,
	], { encoding: 'utf8' });

	const linked = build(join(root, 'probe.o'));
	assert.equal(linked.status, 0, linked.stderr);
	assert.deepEqual(runProgram({ rom: bios, cart: await readFile(join(root, 'cart.rom')) }).outcome, { values: [PROBE] });

	const unresolved = build();
	assert.notEqual(unresolved.status, 0);
	assert.match(unresolved.stderr, /^data\.lua:2:7: Nothing in the link defines extern 'probe'\. \[link-value\]$/m);
});
