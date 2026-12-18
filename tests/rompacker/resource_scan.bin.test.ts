import { indexLuaLibraryFiles } from '../../scripts/rompacker/lua_inputs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { prepareRomInputs } from '../../scripts/rompacker/build_inputs';
import { collectCartSourceFiles } from '../../scripts/rompacker/cart_source_files';
import { generateRomAssets, getResMetaList, getResourcesList } from '../../cartlib/tools/convert';
import { captureAssetInputs } from '../../cartlib/tools/inputs';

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

		const resources = await getResMetaList(await captureAssetInputs(ROOT, { kind: 'filesystem' }), ROOT, () => {});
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
		const metadata = await getResMetaList(await captureAssetInputs(root, { kind: 'filesystem' }), root, () => {});
		const assets = await generateRomAssets(await getResourcesList(metadata), false);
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

test('source-only scenario roots retain library source without base compilation', async () => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-source-only-scenario-'));
	try {
		const projectRoot = join(root, 'project');
		const libraryRoot = join(root, 'cartlib');
		const scenarioPath = join(root, 'tests', 'scenario_assert.lua');
		await mkdir(projectRoot, { recursive: true });
		await mkdir(libraryRoot, { recursive: true });
		await mkdir(join(root, 'tests'), { recursive: true });
		await writeFile(join(projectRoot, 'entry.lua'), 'module<entry>\nreturn true');
		await writeFile(join(libraryRoot, 'trace.lua'), "return require('cartlib/trace_storage')");
		await writeFile(join(libraryRoot, 'trace_storage.lua'), 'return {}');
		await writeFile(join(libraryRoot, 'unused.lua'), 'return {}');
		await writeFile(scenarioPath, "return require('cartlib/trace')");

		const libraryFiles = collectCartSourceFiles([libraryRoot]);
		const inputs = await prepareRomInputs([], [join(projectRoot, 'entry.lua')], { kind: 'filesystem' },
			{ modules: indexLuaLibraryFiles(libraryFiles, root), scenarios: [scenarioPath], testRoots: [] });
		assert.ok(!inputs.files.has(join(libraryRoot, 'unused.lua')));
		assert.deepEqual(inputs.libraries!.program, []);
		assert.deepEqual([...inputs.libraries!.sourceOnly].sort(), [join(libraryRoot, 'trace.lua'), join(libraryRoot, 'trace_storage.lua')]);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
