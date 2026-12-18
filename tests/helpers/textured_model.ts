import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadGLTFModel, prepareGLTFDocument } from '../../cartlib/tools/gltfloader';
import { prepareModelTextures } from '../../cartlib/tools/model_textures';
import { loadModelFromBuffer, packModelAsset } from '../../cartlib/tools/model_asset';

/** One explicit cart asset exercises external image/UV bindings and both consumers. */
export async function createTexturedModelFixture() {
	const path = resolve('carts/studio_test/res/studio_test_textured.gltf');
	const document = prepareGLTFDocument(readFileSync(path), path, readFileSync);
	const imported = loadGLTFModel(document, 'studio_test_textured');
	const textures = await prepareModelTextures(imported);
	const packed = packModelAsset(imported, textures);
	const model = loadModelFromBuffer(imported.name, packed.buffer, packed.model_texture_buffer);
	return { document, imported, textures, packed, model };
}
