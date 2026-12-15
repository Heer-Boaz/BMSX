import { indexLuaLibraryFiles } from '../../scripts/rompacker/lua_inputs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { collectRomAssetSymbols } from '../../toolchain/ts/rompack/asset_symbols';
import { layoutRomAssetPayloads } from '../../toolchain/ts/rompack/asset_layout';
import {
	CART_ROM_HEADER_SIZE,
	CART_ROM_MAGIC,
	CART_ROM_WORD_ALIGNMENT,
} from '../../machine/ts/spec/bmsx/rom_package';
import { type RomAsset } from '../../toolchain/ts/rompack/assets';
import { loadRomAssetList } from '../../toolchain/ts/rompack/loader';
import { prepareRomInputs } from '../../scripts/rompacker/build_inputs';
import { collectCartSourceFiles } from '../../scripts/rompacker/cart_source_files';
import {
	buildRomBlua32Tail,
	finalizeRompack,
	generateRomAssets,
	getResMetaList,
	getResourcesList,
} from '../../scripts/rompacker/rombuilder';

const ROOT = join(process.cwd(), 'tmp', 'rompacker-bin-scan-test');

test('resource scan treats glTF buffer URIs as model-owned and keeps other .bin files as raw assets', async () => {
	await rm(ROOT, { recursive: true, force: true });
	try {
		await mkdir(join(ROOT, 'data'), { recursive: true });
		await mkdir(join(ROOT, 'models'), { recursive: true });
		await mkdir(join(ROOT, 'raw'), { recursive: true });
		await writeFile(join(ROOT, 'data', 'tiles.bin'), Buffer.from([1, 2, 3, 4]));
		await writeFile(join(ROOT, 'raw', 'scripted.bin'), Buffer.from([9, 10, 11, 12]));
		await writeFile(join(ROOT, 'models', 'mesh.bin'), Buffer.from([5, 6, 7, 8]));
		await writeFile(join(ROOT, 'models', 'mesh.gltf'), JSON.stringify({ asset: { version: '2.0' }, buffers: [{ uri: 'mesh.bin', byteLength: 4 }] }));

		const resources = await getResMetaList(await prepareRomInputs([ROOT], [], { kind: 'filesystem' }), {
			domain: 'cart',
		});
		const binResources = resources.filter(resource => resource.type === 'bin');

		assert.deepEqual(binResources.map(resource => resource.name).sort(), ['scripted', 'tiles']);
	} finally {
		await rm(ROOT, { recursive: true, force: true });
	}
});

test('scores enter the audio catalog with a sorted ROM stream and shared bank references', async () => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-score-'));
	try {
		const bank = { waves: 'wave', instruments: 'kit', hz: 29761, priority: 2, release: 2205, loop: [8400, 1, 2] };
		const notes = [[50, 0, 40, 100, 0x4000], [0, 0, 0, 200, 0x40004000], [50, 0, 20, 300, 0x40000000]];
		await writeFile(join(root, 'bar.score'), JSON.stringify({ ...bank, notes, fade: [[1, 4096], [8, 0]] }));
		await writeFile(join(root, 'kit.bin'), Buffer.alloc(36));
		await writeFile(join(root, 'wave.bin'), Buffer.alloc(8));
		const metadata = await getResMetaList(await prepareRomInputs([root], [], { kind: 'filesystem' }), { domain: 'cart' });
		const assets = await generateRomAssets(await getResourcesList(metadata));
		const score = assets.find(asset => asset.resid === 'bar')!;
		assert.equal(score.type, 'audio');
		const data = score.buffer!;
		const words = new DataView(data.buffer, data.byteOffset, data.byteLength);
		assert.deepEqual(Array.from({ length: words.byteLength / 4 }, (_, i) => words.getUint32(i * 4, true)),
			[...notes[1], ...notes[0], ...notes[2], 1, 4096, 8, 0]);
		const symbols = collectRomAssetSymbols(layoutRomAssetPayloads(assets, true).entries, 'cart');
		assert.deepEqual(symbols.find(symbol => symbol.assetId === 'bar')!.score, { ...bank, notes: 3, fade: 2 });
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

test('Lua assets retain separate module-local and workspace source paths', async () => {
	await rm(ROOT, { recursive: true, force: true });
	try {
		await mkdir(ROOT, { recursive: true });
		await writeFile(join(ROOT, 'entry.lua'), 'module<entry>\nreturn true');
		const metadata = await getResMetaList(await prepareRomInputs([ROOT], [], { kind: 'filesystem' }), {
			domain: 'cart',
			virtualRoot: ROOT,
		});
		const assets = await generateRomAssets(await getResourcesList(metadata));
		const lua = assets.find(asset => asset.type === 'lua')!;

		assert.equal(lua.source_path, 'entry.lua');
		assert.equal(lua.normalized_source_path, 'tmp/rompacker-bin-scan-test/entry.lua');
	} finally {
		await rm(ROOT, { recursive: true, force: true });
	}
});

test('source-only scenario roots retain library source without base compilation', async () => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-source-only-scenario-'));
	try {
		const resourcesRoot = join(root, 'res');
		const libraryRoot = join(root, 'cartlib');
		const scenarioPath = join(root, 'tests', 'scenario_assert.lua');
		await mkdir(resourcesRoot, { recursive: true });
		await mkdir(libraryRoot, { recursive: true });
		await mkdir(join(root, 'tests'), { recursive: true });
		await writeFile(join(resourcesRoot, 'entry.lua'), 'module<entry>\nreturn true');
		await writeFile(join(libraryRoot, 'trace.lua'), "return require('cartlib/trace_storage')");
		await writeFile(join(libraryRoot, 'trace_storage.lua'), 'return {}');
		await writeFile(join(libraryRoot, 'unused.lua'), 'return {}');
		await writeFile(scenarioPath, "return require('cartlib/trace')");

		const libraryFiles = collectCartSourceFiles([libraryRoot]);
		const inputs = await prepareRomInputs([resourcesRoot], [join(resourcesRoot, 'entry.lua')], { kind: 'filesystem' },
			{ modules: indexLuaLibraryFiles(libraryFiles, root), scenarios: [scenarioPath], testRoots: [] });
		assert.ok(!inputs.files.has(join(libraryRoot, 'unused.lua')));
		const metadata = await getResMetaList(inputs, {
			domain: 'cart',
			virtualRoot: root,
		});
		const luaResources = metadata
			.filter(resource => resource.type === 'lua')
			.map(resource => ({
				path: resource.sourcePath,
				programModule: resource.programModule,
			}));

		assert.deepEqual(luaResources, [
			{ path: 'cartlib/trace.lua', programModule: false },
			{ path: 'cartlib/trace_storage.lua', programModule: false },
			{ path: 'res/entry.lua', programModule: true },
		]);
		const assets = await generateRomAssets(await getResourcesList(metadata));
		const luaAssets = assets.filter(asset => asset.type === 'lua');
		assert.equal(luaAssets[0].program_module, false);
		assert.equal(luaAssets[1].program_module, false);
		assert.equal(luaAssets[2].program_module, true);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

test('ROM asset symbols expose concrete memory addresses without runtime lookup', () => {
	const assets: RomAsset[] = [
		{ type: 'lua', resid: 'cart', program_module: true, buffer: Buffer.from('--') },
		{ type: 'data', resid: 'stage-1', buffer: Buffer.from([1, 2, 3]) },
	];
	const entries = layoutRomAssetPayloads(assets, true).entries;
	entries.push({ type: 'bin', resid: 'raw.bin', start: 0x200, end: 0x208, payload_id: 'cart' });
	const symbols = collectRomAssetSymbols(entries, 'cart');

	assert.deepEqual(symbols.map(symbol => [symbol.name, symbol.address, symbol.byteLength]), [
		['data_stage_1', CART_ROM_BASE + CART_ROM_HEADER_SIZE, 3],
		['bin_raw_bin', CART_ROM_BASE + 0x200, 8],
	]);

	entries.push({ type: 'data', resid: 'stage_1', start: 0x210, end: 0x218 });
	assert.throws(() => collectRomAssetSymbols(entries, 'cart'), /stage-1.*stage_1/);
});

test('ROM asset layout produces the build entries consumed by symbols', () => {
	const assets: RomAsset[] = [
		{ type: 'lua', resid: 'cart', program_module: true, buffer: Buffer.from('--') },
		{ type: 'data', resid: 'stage-1', buffer: Buffer.from([1, 2, 3]) },
	];
	const layout = layoutRomAssetPayloads(assets, true);
	assert.deepEqual(layout.ranges.map(range => [range.start, range.end]), [
		[CART_ROM_HEADER_SIZE, CART_ROM_HEADER_SIZE + 3],
	]);
	assert.deepEqual(layout.entries, [
		{ type: 'lua', resid: 'cart', program_module: true, buffer: assets[0].buffer },
		{ type: 'data', resid: 'stage-1', start: CART_ROM_HEADER_SIZE, end: CART_ROM_HEADER_SIZE + 3 },
	]);
	assert.deepEqual(collectRomAssetSymbols(layout.entries, 'cart').map(symbol => symbol.address), [
		CART_ROM_BASE + CART_ROM_HEADER_SIZE,
	]);
});

test('ROM writer materializes word-aligned payload ranges', async () => {
	const outputDirectory = join(ROOT, 'output');
	await rm(ROOT, { recursive: true, force: true });
	try {
		const assets: RomAsset[] = [
			{ type: 'data', resid: 'odd', buffer: Buffer.from([0x11]) },
			{ type: 'model', resid: 'model', model_texture_buffer: Buffer.from([0x22, 0x33]) },
			{ type: 'image', resid: 'sprite', collision_bin_buffer: Buffer.from([0x44, 0x55, 0x66, 0x77]) },
		];
		const entrySource = 'module<entry>\nreturn 0';
		const blua32 = buildRomBlua32Tail([...assets, {
			type: 'lua',
			resid: 'entry',
			buffer: Buffer.from(entrySource),
			program_module: true,
			source_path: 'entry.lua',
		}], {
			generatedLuaModules: [],
			includeDiagnostics: false,
			includeSymbols: false,
			optLevel: 3,
			includeSources: false,
			domain: 'system',
			ramByteCount: 0x00400000,
			publicModules: [],
		});
		const ranges = blua32.publicAssets.ranges;
		const { index: indexBytes } = await finalizeRompack('aligned', {
			debug: false,
			blua32,
			outputDirectory,
		});
		const rom = await readFile(join(outputDirectory, 'aligned.rom'));
		const index = await loadRomAssetList(rom, 'cart', indexBytes);
		const model = index.entries.find(entry => entry.resid === 'model')!;
		const sprite = index.entries.find(entry => entry.resid === 'sprite')!;
		assert.equal(model.model_texture_start, ranges[1].start);
		assert.equal(model.model_texture_end, ranges[1].end);
		assert.equal(sprite.collision_bin_start, ranges[2].start);
		assert.equal(sprite.collision_bin_end, ranges[2].end);
		assert.equal(rom.readUInt32LE(0), CART_ROM_MAGIC);
		for (let index = 0; index < ranges.length; index += 1) {
			const range = ranges[index];
			assert.equal(range.start & (CART_ROM_WORD_ALIGNMENT - 1), 0);
			assert.deepEqual(rom.subarray(range.start, range.end), range.buffer);
			if (index > 0) {
				assert.deepEqual(rom.subarray(ranges[index - 1].end, range.start), Buffer.alloc(range.start - ranges[index - 1].end));
			}
		}
	} finally {
		await rm(ROOT, { recursive: true, force: true });
	}
});
