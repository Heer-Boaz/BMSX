import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadGLTFModel } from '../tools/gltfloader';
import { captureAssetInputs } from '../tools/inputs';
import { afterTest } from '../../tests/helpers/test_cleanup';

test('GLTF buffers and images outside the resource root are captured before conversion', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-build-gltf-'));
	afterTest(t, () => rm(root, { recursive: true, force: true }));
	const resources = join(root, 'res');
	await mkdir(resources);
	const mesh = join(resources, 'mesh.gltf');
	const buffer = join(root, 'geometry.bin'), image = join(root, 'texture.png');
	const vertices = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
	await writeFile(buffer, Buffer.from(vertices.buffer));
	await writeFile(image, Buffer.from([5, 6, 7, 8]));
	await writeFile(mesh, JSON.stringify({ asset: { version: '2.0' }, buffers: [{ uri: '../geometry.bin', byteLength: vertices.byteLength }],
		bufferViews: [{ buffer: 0, byteLength: vertices.byteLength }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
		meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], images: [{ uri: '../texture.png' }] }));
	const inputs = await captureAssetInputs(resources, { kind: 'filesystem' });
	assert.ok(inputs.modelBufferFiles.has(buffer));
	assert.equal(inputs.files.size, 3);
	await writeFile(buffer, Buffer.from([9, 10, 11, 12]));
	await writeFile(image, Buffer.from([13, 14, 15, 16]));
	const model = await loadGLTFModel(inputs.models.get(mesh)!, 'mesh');
	assert.deepEqual(new Uint8Array(model.imageBuffers[0]), new Uint8Array([5, 6, 7, 8]));
	assert.deepEqual(model.meshes[0].primitives[0].positions, vertices);
	assert.notEqual((await captureAssetInputs(resources, { kind: 'filesystem' })).identity, inputs.identity);
});
