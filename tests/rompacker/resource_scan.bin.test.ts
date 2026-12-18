import { indexLuaLibraryFiles } from '../../scripts/rompacker/lua_inputs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { prepareRomInputs } from '../../scripts/rompacker/build_inputs';
import { collectCartSourceFiles } from '../../scripts/rompacker/cart_source_files';
import {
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
		assert.deepEqual(score.scoremeta, { ...bank, notes: 3, fade: 2 });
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
