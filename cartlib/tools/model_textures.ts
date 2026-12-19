import type { GLTFModel } from './gltf';
import type { ModelTextures } from './model';
import { encodeDirect16GxTexture } from './gx_texture_codec';
import { encodeImgDecStream } from './imgdec_codec';
import { decodeRgbaPng } from './png';

/** Model images use the same native texture codec/upload path as atlas images.
 * Opaque materials ignore source alpha; black remains an opaque Direct16 word. */
export function prepareModelTextures(model: GLTFModel): ModelTextures {
	if (model.imageBuffers === undefined) return [];
	const usedImages = new Set<number>();
	if (model.materials !== undefined) for (const material of model.materials) if (material.baseColorTexture !== undefined)
		usedImages.add(model.textures[material.baseColorTexture].source);
	return model.imageBuffers.map((bytes, index) => {
		if (!usedImages.has(index)) return undefined;
		// OPAQUE glTF materials use the RGB under zero alpha.
		const { width, height, pixels } = decodeRgbaPng(Buffer.from(bytes));
		for (let index = 3; index < pixels.length; index += 4) pixels[index] = 255;
		const texture = encodeDirect16GxTexture(width, height, pixels);
		return { width, height, decodedWords: texture.words.byteLength >>> 2,
			stream: new Uint8Array(encodeImgDecStream(texture.words)) };
	});
}
