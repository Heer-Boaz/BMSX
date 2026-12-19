import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { RomArtifactStore } from '../../scripts/rompacker/artifacts';
import { afterTest } from '../helpers/test_cleanup';

import { parseCartHeader, type CartRomHeader } from 'bmsx-spec/rompack/format';
import {
	assertCartridgePackageFitsHardware,
	parseCartridgePackage,
} from 'bmsx-spec/rompack/image';
import type { CartManifest } from 'bmsx-spec/rompack/manifest';
import { CART_ROM_BASE, CART_ROM_SIZE } from 'bmsx-spec/bmsx/memory_map';
import { CART_PACKAGE_MAX_BYTE_COUNT, CART_ROM_HEADER_SIZE } from 'bmsx-spec/bmsx/rom_package';
import { writeCartRomHeader } from '../../toolchain/ts/rompack/header_encode';
import { decodeRomBuildIndex } from '../../toolchain/ts/rompack/rom_index';
import type { ProgramDataObject } from '../../toolchain/ts/lua/compiler/program_object';
import { readBlua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import { BIOS_PUBLIC_MODULES } from '../../toolchain/ts/rompack/system';
import { TEST_BIOS_IMPORTS } from '../helpers/blua32';
import { layoutRomPrefix } from '../../toolchain/ts/rompack/rom_prefix_layout';
import { linkLuaRom, luaSource, writeLuaRom } from '../helpers/lua_rom';
import { finalizeRompack } from '../../scripts/rompacker/rombuilder';

const ROOT = join(process.cwd(), 'tmp', 'data-only-cartridge-test');
const EXECUTABLE_ROOT = join(process.cwd(), 'tmp', 'executable-without-rom-test');
const MANIFEST: CartManifest = {
	title: 'Data cartridge',
	hardware: [
		{ type: 'ram', bytes: 256 },
		{ type: 'mailbox' },
	],
};
const EMPTY_HEADER: CartRomHeader = {
	headerSize: CART_ROM_HEADER_SIZE,
	manifestOffset: 0,
	manifestLength: 0,
	dataOffset: 0,
	dataLength: 0,
	blua32ImageOffset: 0,
	blua32ImageByteCount: 0,
	blua32StartupFunctionAddress: 0,
	blua32IrqFunctionAddress: 0,
	blua32ExceptionFunctionAddress: 0,
	blua32DiagnosticDirectoryOffset: 0,
};


/** A cart build links against a BIOS build exported from the same store. */
function buildBios(root: string, store: string, debug: boolean): string {
	const output = join(root, 'bios');
	const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/rompacker/bios.ts',
		...(debug ? ['--debug'] : []), '--output-dir', output, '--store-dir', store], { encoding: 'utf8' });
	assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
	return join(output, 'system', debug ? 'bmsx-bios.debug.rom' : 'bmsx-bios.rom');
}
test('cartridge package bounds and executable metadata follow declared hardware', () => {
	assert.doesNotThrow(() => assertCartridgePackageFitsHardware(
		CART_ROM_SIZE + 1,
		EMPTY_HEADER,
		MANIFEST.hardware,
	));
	assert.throws(() => assertCartridgePackageFitsHardware(
		CART_ROM_SIZE + 1,
		EMPTY_HEADER,
		[{ type: 'rom' }],
	));
	assert.throws(() => assertCartridgePackageFitsHardware(
		CART_PACKAGE_MAX_BYTE_COUNT + 1,
		EMPTY_HEADER,
		MANIFEST.hardware,
	), /format limit/);
	assert.throws(() => assertCartridgePackageFitsHardware(
		CART_ROM_HEADER_SIZE,
		{ ...EMPTY_HEADER, blua32ImageOffset: CART_ROM_HEADER_SIZE },
		MANIFEST.hardware,
	), /requires an installed ROM device/);
});

test('the CLI links a debug cartridge named bmsx-bios to a separate BIOS ROM', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-external-source-cart-'));
	afterTest(t, () => rm(root, { recursive: true, force: true }));
	const projectRoot = join(root, 'project'), manifest = join(root, 'cart.rommanifest');
	const outputRoot = join(root, 'output');
	await mkdir(projectRoot);
	await writeFile(manifest, 'title: External source probe\nhardware:\n    - type: rom\n');
	await writeFile(join(projectRoot, 'entry.lua'), 'module<entry>\nreturn 1\n');
	const result = spawnSync(process.execPath, [
		'--import', 'tsx', 'scripts/rompacker/rompacker.ts', '--debug',
		'-romname', 'bmsx-bios', '--project', projectRoot, '--manifest', manifest, '--system-rom', buildBios(root, join(root, 'store'), true),
		'--output-dir', outputRoot, '--store-dir', join(root, 'store'),
	], { encoding: 'utf8' });
	assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
	const filename = 'bmsx-bios.debug.rom';
	// The export: the cartridge, its index in its companion folder and the BIOS it links against.
	assert.deepEqual((await readdir(outputRoot)).sort(), ['bmsx-bios.debug', filename, 'system']);
	assert.deepEqual((await readdir(join(outputRoot, 'system'))).sort(), ['bmsx-bios.debug', filename]);
	const cart = parseCartridgePackage(await readFile(join(outputRoot, filename)));
	assert.ok(cart.header.blua32ImageByteCount > 0);
	const store = new RomArtifactStore(join(root, 'store'));
	const artifact = (await store.currentArtifacts()).find(item => item.recipe.domain === 'cart')!;
	assert.deepEqual((await readdir(store.directory(artifact.id))).sort(), ['artifact.json', 'bmsx-bios.debug', filename]);
	const systemRom = await readFile(join(store.directory(artifact.systemId!), 'system', filename));
	const imports = readBlua32BiosImports(systemRom);
	for (const path of BIOS_PUBLIC_MODULES) assert.notEqual(imports.system.module(path), undefined, path);
	assert.deepEqual(await store.prune(), new Set([artifact.id, artifact.systemId]));
});

test('a hardware cartridge with nothing to link has no image', async () => {
	await rm(ROOT, { recursive: true, force: true });
	try {
		await finalizeRompack('hardware-only', { projectRootPath: 'hardware-only', libraries: [], debug: true, part: null, prefix: layoutRomPrefix(MANIFEST),
			outputDirectory: ROOT, dataSymbols: [], symbols: undefined, sources: [], objects: [] });
		const rom = await readFile(join(ROOT, 'hardware-only.debug.rom'));
		const header = parseCartHeader(rom);
		assert.equal(header.blua32ImageOffset, 0);
		assert.equal(header.blua32ImageByteCount, 0);
		assert.equal(header.blua32StartupFunctionAddress, 0);
		assert.equal(header.blua32DiagnosticDirectoryOffset, 0);
		assert.deepEqual(parseCartridgePackage(rom).manifest, MANIFEST);
		const contradictory = Uint8Array.from(rom);
		writeCartRomHeader(contradictory, { ...header, blua32ImageOffset: CART_ROM_HEADER_SIZE });
		assert.throws(() => parseCartridgePackage(contradictory), /requires an installed ROM device/);
	} finally {
		await rm(ROOT, { recursive: true, force: true });
	}
});

test('a cartridge of data alone links its data objects into an image with nothing to start', async () => {
	await rm(ROOT, { recursive: true, force: true });
	try {
		const data = Uint8Array.from([0x11, 0x22, 0x33]);
		const object: ProgramDataObject = { rodata: { bytes: data, symbols: [{ name: 'payload', offset: 0, byteCount: data.byteLength, alignment: 4 }] },
			data: { bytes: new Uint8Array(0), symbols: [] }, storageRelocs: [] };
		const build = (manifest: CartManifest) => linkLuaRom([], {
			generatedLuaModules: [], debug: true, optLevel: 3, dataObjects: [object],
			prefix: layoutRomPrefix(manifest), ramByteCount: 0x00400000, domain: 'cart', biosImports: TEST_BIOS_IMPORTS,
		});
		const withRom: CartManifest = { ...MANIFEST, hardware: [{ type: 'rom' }, ...MANIFEST.hardware] };
		const { index: indexBytes } = await writeLuaRom('data-only', build(withRom), { debug: true,
			prefix: layoutRomPrefix(withRom), outputDirectory: ROOT });
		const rom = await readFile(join(ROOT, 'data-only.debug.rom'));
		const header = parseCartHeader(rom);
		assert.notEqual(header.blua32ImageOffset, 0);
		assert.equal(header.blua32StartupFunctionAddress, 0);
		assert.equal(header.blua32IrqFunctionAddress, 0);
		assert.equal(header.blua32ExceptionFunctionAddress, 0);
		assert.equal(header.blua32DiagnosticDirectoryOffset, 0);
		const payload = (await decodeRomBuildIndex(rom, indexBytes)).dataSymbols.find(symbol => symbol.name === 'payload')!;
		const start = payload.address - CART_ROM_BASE;
		assert.deepEqual(rom.subarray(start, start + payload.byteCount), Buffer.from(data));
		await assert.rejects(writeLuaRom('data-without-rom', build(MANIFEST), { debug: true,
			prefix: layoutRomPrefix(MANIFEST), outputDirectory: ROOT }), /requires an installed ROM device/);
	} finally {
		await rm(ROOT, { recursive: true, force: true });
	}
});

test('package producer rejects BLua32 program metadata without a ROM device', async () => {
	await rm(EXECUTABLE_ROOT, { recursive: true, force: true });
	try {
		const prefix = layoutRomPrefix(MANIFEST);
		const built = linkLuaRom([luaSource('entry.lua', 'module<entry>\nreturn 1')], {
			generatedLuaModules: [],
			dataObjects: [],
			debug: false,
			optLevel: 3,
			prefix,
			ramByteCount: 0x00400000,
			domain: 'cart',
			biosImports: TEST_BIOS_IMPORTS,
		});
		await assert.rejects(
			writeLuaRom('executable-without-rom', built, { debug: false, prefix, outputDirectory: EXECUTABLE_ROOT }),
			/requires an installed ROM device/,
		);
	} finally {
		await rm(EXECUTABLE_ROOT, { recursive: true, force: true });
	}
});

test('a cart with Lua source still requires a module entry', () => {
	assert.throws(
		() => linkLuaRom([luaSource('module.lua', 'return 1')], {
			generatedLuaModules: [],
			dataObjects: [],
			debug: false,
			optLevel: 3,
			prefix: layoutRomPrefix(MANIFEST),
			ramByteCount: 0x00400000,
			domain: 'cart',
			biosImports: TEST_BIOS_IMPORTS,
		}),
		/module<entry>/,
	);
});
