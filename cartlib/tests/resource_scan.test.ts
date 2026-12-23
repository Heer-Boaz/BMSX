import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { generateRomAssets, getResMetaList, getResourcesList } from '../tools/convert';
import { captureAssetInputs } from '../tools/inputs';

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

for (const [file, annotation] of [
	['eila@atlas=sprites@pivot=botom.png', '@pivot=botom'],
	['eila@atlas=sprites@ccx.png', '@ccx'],
	['hit@p=2@loop=0.wav', '@loop=0'],
] as const) {
	test(`the build names the file and its unknown annotation ${annotation}`, async () => {
		const root = await mkdtemp(join(tmpdir(), 'bmsx-annotation-'));
		try {
			await writeFile(join(root, file), '');
			await assert.rejects(getResMetaList(await captureAssetInputs(root, { kind: 'filesystem' }), root, () => {}), (error: Error) =>
				error.message.includes(`'${annotation}'`) && error.message.includes(join(root, file)));
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
}

test('audio annotations reach the resource and leave its name', async () => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-annotation-'));
	try {
		await writeFile(join(root, 'theme@m@p=3@l=1.5,2,25.wav'), '');
		const [theme] = await getResMetaList(await captureAssetInputs(root, { kind: 'filesystem' }), root, () => {});
		assert(theme.type === 'audio');
		assert.equal(theme.name, 'theme');
		assert.deepEqual(theme.audiometa, { audiotype: 'music', priority: 3, loop: 1.5, loopEnd: 2.25 });
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
