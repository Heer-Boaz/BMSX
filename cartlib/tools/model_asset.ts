import { decodeBinary, encodeBinary, typedArrayFromBytes } from '../../machine/ts/common/serializer/binencoder';
import { alignRomOffset } from '../../toolchain/ts/rompack/rom_prefix_layout';
import type { GLTFIndexArray, GLTFMesh, GLTFModel, GLTFPrimitive } from './gltf';
import type { ModelAsset, ModelMesh, ModelPrimitive, ModelTextures } from './model';
import {
	MODEL_ASSET_HEADER, MODEL_ASSET_HEADER_BYTE_LENGTH,
	MODEL_MESH, MODEL_MESH_BYTE_LENGTH,
	MODEL_PRIMITIVE, MODEL_PRIMITIVE_BYTE_LENGTH,
	MODEL_SCENE, MODEL_SCENE_BYTE_LENGTH, MODEL_PART, MODEL_PART_BYTE_LENGTH, MODEL_MATERIAL, MODEL_MATERIAL_BYTE_LENGTH,
	MODEL_TEXTURE, MODEL_TEXTURE_BYTE_LENGTH,
} from './model_asset_layout';
import { prepareModelStaticScenes } from './model_static_scene';

type Packed<T> = T extends ArrayBufferView
	? Uint8Array
	: T extends object ? { [K in keyof T]: Packed<T[K]> } : T;
type PrimitivePayload = Packed<Omit<GLTFPrimitive, 'positions' | 'indices'>>;
type MeshPayload = Packed<Omit<GLTFMesh, 'primitives'>> & { primitives: PrimitivePayload[] };
type ModelPayload = Packed<Omit<GLTFModel, 'imageBuffers' | 'meshes'>> & {
	meshes: MeshPayload[];
	imageOffsets?: { start: number; end: number }[];
};

const INDEX_ARRAY_CONSTRUCTORS: Readonly<Record<number, Uint8ArrayConstructor | Uint16ArrayConstructor | Uint32ArrayConstructor>> = {
	5121: Uint8Array,
	5123: Uint16Array,
	5125: Uint32Array,
};

const NO_TEXTURES: ModelTextures = [];

export function packModelAsset(model: GLTFModel, textures: ModelTextures = NO_TEXTURES): { buffer: Uint8Array; model_texture_buffer?: Uint8Array } {
	const staticScene = prepareModelStaticScenes(model, textures);
	let primitiveCount = 0;
	let geometryByteLength = 0;
	const streamOffsets = new Map<ArrayBufferView, number>();
	const pageTexcoords = new Map<GLTFPrimitive, Uint16Array>();
	const uvStreams = new Map<Float32Array, Map<number, Uint16Array>>();
	for (const mesh of model.meshes) for (const primitive of mesh.primitives) {
		const material = primitive.materialIndex === undefined ? undefined : model.materials[primitive.materialIndex];
		if (material?.baseColorTexture === undefined) continue;
		const imageIndex = model.textures[material.baseColorTexture].source, image = textures[imageIndex];
		const uvSet = material.baseColorTexCoord ?? 0;
		const uv = uvSet === 0 ? primitive.texcoords : uvSet === 1 ? primitive.texcoords1 : undefined;
		if (image === undefined || uv === undefined) continue; // Rich-only capability; the static scene does not admit it.
		let images = uvStreams.get(uv);
		if (images === undefined) { images = new Map(); uvStreams.set(uv, images); }
		let words = images.get(imageIndex);
		if (words === undefined) {
			words = new Uint16Array(uv.length / 2);
			for (let index = 0; index < words.length; index++) {
				const u = Math.trunc(uv[index * 2] * (image.width - 1)), v = Math.trunc(uv[index * 2 + 1] * (image.height - 1));
				words[index] = (u & 255) | ((v & 255) << 8);
			}
			images.set(imageIndex, words); streamOffsets.set(words, geometryByteLength);
			geometryByteLength += alignRomOffset(words.byteLength);
		}
		pageTexcoords.set(primitive, words);
	}
	const meshes = model.meshes.map(mesh => ({
		...mesh,
		primitives: mesh.primitives.map(({ positions, indices, ...primitive }) => {
			primitiveCount += 1;
			if (streamOffsets.get(positions) === undefined) {
				streamOffsets.set(positions, geometryByteLength);
				geometryByteLength += alignRomOffset(positions.byteLength);
			}
			if (indices !== undefined && streamOffsets.get(indices) === undefined) {
				streamOffsets.set(indices, geometryByteLength);
				geometryByteLength += alignRomOffset(indices.byteLength);
			}
			return primitive;
		}),
	}));
	let imageByteLength = 0;
	const imageOffsets = model.imageBuffers?.map(image => {
		const start = imageByteLength;
		imageByteLength += image.byteLength;
		return { start, end: imageByteLength };
	});
	const imageBytes = imageOffsets === undefined ? undefined : new Uint8Array(imageByteLength);
	if (model.imageBuffers !== undefined) {
		for (let i = 0; i < model.imageBuffers.length; i++) {
			imageBytes.set(model.imageBuffers[i], imageOffsets[i].start);
		}
	}
	for (const image of textures) {
		if (image === undefined) continue;
		streamOffsets.set(image.stream, geometryByteLength); geometryByteLength += alignRomOffset(image.stream.byteLength);
	}
	const rich = encodeBinary({ ...model, meshes, imageBuffers: undefined, imageOffsets });
	const meshDirectoryOffset = MODEL_ASSET_HEADER_BYTE_LENGTH;
	const primitiveDirectoryOffset = meshDirectoryOffset + model.meshes.length * MODEL_MESH_BYTE_LENGTH;
	const sceneDirectoryOffset = primitiveDirectoryOffset + primitiveCount * MODEL_PRIMITIVE_BYTE_LENGTH;
	const partDirectoryOffset = sceneDirectoryOffset + staticScene.scenes.length * MODEL_SCENE_BYTE_LENGTH;
	const materialDirectoryOffset = partDirectoryOffset + staticScene.parts.length * MODEL_PART_BYTE_LENGTH;
	const textureDirectoryOffset = materialDirectoryOffset + staticScene.materials.length * MODEL_MATERIAL_BYTE_LENGTH;
	const geometryOffset = textureDirectoryOffset + textures.length * MODEL_TEXTURE_BYTE_LENGTH;
	const richOffset = geometryOffset + geometryByteLength;
	const buffer = new Uint8Array(richOffset + rich.byteLength);
	const view = new DataView(buffer.buffer);
	view.setUint32(MODEL_ASSET_HEADER.richOffset, richOffset, true);
	view.setUint32(MODEL_ASSET_HEADER.richLength, rich.byteLength, true);
	view.setUint32(MODEL_ASSET_HEADER.meshDirectoryOffset, meshDirectoryOffset, true);
	view.setUint32(MODEL_ASSET_HEADER.meshCount, model.meshes.length, true);
	view.setUint32(MODEL_ASSET_HEADER.primitiveDirectoryOffset, primitiveDirectoryOffset, true);
	view.setUint32(MODEL_ASSET_HEADER.primitiveCount, primitiveCount, true);
	view.setUint32(MODEL_ASSET_HEADER.sceneDirectoryOffset, sceneDirectoryOffset, true);
	view.setUint32(MODEL_ASSET_HEADER.sceneCount, staticScene.scenes.length, true);
	view.setUint32(MODEL_ASSET_HEADER.partDirectoryOffset, partDirectoryOffset, true);
	view.setUint32(MODEL_ASSET_HEADER.partCount, staticScene.parts.length, true);
	view.setUint32(MODEL_ASSET_HEADER.materialDirectoryOffset, materialDirectoryOffset, true);
	view.setUint32(MODEL_ASSET_HEADER.materialCount, staticScene.materials.length, true);
	view.setUint32(MODEL_ASSET_HEADER.defaultScene, model.scene ?? 0xffffffff, true);
	view.setUint32(MODEL_ASSET_HEADER.textureDirectoryOffset, textureDirectoryOffset, true);
	view.setUint32(MODEL_ASSET_HEADER.textureCount, textures.length, true);
	for (let index = 0; index < textures.length; index++) {
		const image = textures[index], offset = textureDirectoryOffset + index * MODEL_TEXTURE_BYTE_LENGTH;
		if (image === undefined) continue;
		view.setUint32(offset + MODEL_TEXTURE.streamDelta, geometryOffset + streamOffsets.get(image.stream) - offset, true);
		view.setUint32(offset + MODEL_TEXTURE.streamWordCount, image.stream.byteLength / 4, true);
		view.setUint32(offset + MODEL_TEXTURE.width, image.width, true); view.setUint32(offset + MODEL_TEXTURE.height, image.height, true);
	}
	for (let index = 0; index < staticScene.scenes.length; index++) {
		const scene = staticScene.scenes[index], offset = sceneDirectoryOffset + index * MODEL_SCENE_BYTE_LENGTH;
		view.setUint32(offset + MODEL_SCENE.firstPart, scene.firstPart, true);
		view.setUint32(offset + MODEL_SCENE.partCount, scene.partCount, true);
		view.setUint32(offset + MODEL_SCENE.features, scene.features, true);
	}
	for (let index = 0; index < staticScene.parts.length; index++) {
		const part = staticScene.parts[index], offset = partDirectoryOffset + index * MODEL_PART_BYTE_LENGTH;
		view.setUint32(offset + MODEL_PART.node, part.node, true);
		view.setUint32(offset + MODEL_PART.mesh, part.mesh, true);
		const a = part.affine;
		const coefficients = [a.xx,a.xy,a.xz,a.yx,a.yy,a.yz,a.zx,a.zy,a.zz,a.ox,a.oy,a.oz];
		for (let field = 0; field < coefficients.length; field++) view.setFloat64(offset + MODEL_PART.affine + field * 8, coefficients[field], true);
	}
	for (let index = 0; index < staticScene.materials.length; index++) {
		const material = staticScene.materials[index], offset = materialDirectoryOffset + index * MODEL_MATERIAL_BYTE_LENGTH;
		view.setUint32(offset + MODEL_MATERIAL.command, material.command, true);
		view.setUint32(offset + MODEL_MATERIAL.doubleSided, material.doubleSided ? 1 : 0, true);
		view.setUint32(offset + MODEL_MATERIAL.textureIndex, material.textureIndex ?? 0xffffffff, true);
	}
	let primitiveIndex = 0;
	for (let meshIndex = 0; meshIndex < model.meshes.length; meshIndex++) {
		const mesh = model.meshes[meshIndex];
		const meshOffset = meshDirectoryOffset + meshIndex * MODEL_MESH_BYTE_LENGTH;
		view.setUint32(meshOffset + MODEL_MESH.firstPrimitive, primitiveIndex, true);
		view.setUint32(meshOffset + MODEL_MESH.primitiveCount, mesh.primitives.length, true);
		for (const primitive of mesh.primitives) {
			const primitiveOffset = primitiveDirectoryOffset + primitiveIndex * MODEL_PRIMITIVE_BYTE_LENGTH;
			view.setUint32(primitiveOffset + MODEL_PRIMITIVE.positionsOffset, geometryOffset + streamOffsets.get(primitive.positions)!, true);
			view.setUint32(primitiveOffset + MODEL_PRIMITIVE.positionScalarCount, primitive.positions.length, true);
			view.setUint32(primitiveOffset + MODEL_PRIMITIVE.indicesOffset,
				primitive.indices === undefined ? 0 : geometryOffset + streamOffsets.get(primitive.indices)!, true);
			view.setUint32(primitiveOffset + MODEL_PRIMITIVE.indexCount, primitive.indices?.length ?? 0, true);
			view.setUint32(primitiveOffset + MODEL_PRIMITIVE.indexComponentType, primitive.indexComponentType ?? 0, true);
			view.setUint32(primitiveOffset + MODEL_PRIMITIVE.materialIndex, primitive.materialIndex ?? 0xffffffff, true);
			const uv = pageTexcoords.get(primitive);
			view.setUint32(primitiveOffset + MODEL_PRIMITIVE.texcoordsOffset, uv === undefined ? 0 : geometryOffset + streamOffsets.get(uv), true);
			primitiveIndex += 1;
		}
	}
	for (const [stream, offset] of streamOffsets) {
		buffer.set(new Uint8Array(stream.buffer, stream.byteOffset, stream.byteLength), geometryOffset + offset);
	}
	buffer.set(rich, richOffset);
	return {
		buffer,
		model_texture_buffer: imageBytes,
	};
}

/** Decode compiled directories once per mounted generation, never by recompiling
 * rich import metadata. Geometry views are shared with the inspection source. */
export function loadModelFromBuffer(assetId: string, buffer: Uint8Array, imageBytes?: Uint8Array): ModelAsset {
	const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
	const richOffset = view.getUint32(MODEL_ASSET_HEADER.richOffset, true);
	const richLength = view.getUint32(MODEL_ASSET_HEADER.richLength, true);
	const meshDirectoryOffset = view.getUint32(MODEL_ASSET_HEADER.meshDirectoryOffset, true);
	const primitiveDirectoryOffset = view.getUint32(MODEL_ASSET_HEADER.primitiveDirectoryOffset, true);
	const textureDirectoryOffset = view.getUint32(MODEL_ASSET_HEADER.textureDirectoryOffset, true);
	const sceneDirectoryOffset = view.getUint32(MODEL_ASSET_HEADER.sceneDirectoryOffset, true);
	const partDirectoryOffset = view.getUint32(MODEL_ASSET_HEADER.partDirectoryOffset, true);
	const materialDirectoryOffset = view.getUint32(MODEL_ASSET_HEADER.materialDirectoryOffset, true);
	const defaultScene = view.getUint32(MODEL_ASSET_HEADER.defaultScene, true);
	const packed = decodeBinary(buffer.subarray(richOffset, richOffset + richLength), { zeroCopyBin: true }) as ModelPayload;
	// Intern complete spans once per generation. Present empty streams may share
	// an offset with a following stream, and index widths remain distinct.
	const positionsBySpan = new Map<string, Float32Array>(), indicesBySpan = new Map<string, GLTFIndexArray>(), uvBySpan = new Map<string, Uint16Array>();
	const primitives = Array.from({ length: view.getUint32(MODEL_ASSET_HEADER.primitiveCount, true) }, (_, index): ModelPrimitive => {
		const offset = primitiveDirectoryOffset + index * MODEL_PRIMITIVE_BYTE_LENGTH;
		const positionsOffset = view.getUint32(offset + MODEL_PRIMITIVE.positionsOffset, true);
		const positionScalarCount = view.getUint32(offset + MODEL_PRIMITIVE.positionScalarCount, true);
		const indicesOffset = view.getUint32(offset + MODEL_PRIMITIVE.indicesOffset, true);
		const indexCount = view.getUint32(offset + MODEL_PRIMITIVE.indexCount, true);
		const uvOffset = view.getUint32(offset + MODEL_PRIMITIVE.texcoordsOffset, true);
		const indexComponentType = view.getUint32(offset + MODEL_PRIMITIVE.indexComponentType, true) as 0 | 5121 | 5123 | 5125;
		const materialIndex = view.getUint32(offset + MODEL_PRIMITIVE.materialIndex, true);
		const IndexArray = INDEX_ARRAY_CONSTRUCTORS[indexComponentType];
		const positionsKey = `${positionsOffset}:${positionScalarCount}`, indicesKey = `${indicesOffset}:${indexCount}:${indexComponentType}`, uvKey = `${uvOffset}:${positionScalarCount}`;
		let positions = positionsBySpan.get(positionsKey);
		if (positions === undefined) {
			positions = typedArrayFromBytes(buffer.subarray(positionsOffset, positionsOffset + positionScalarCount * 4), Float32Array);
			positionsBySpan.set(positionsKey, positions);
		}
		let indices = indicesBySpan.get(indicesKey);
		if (indicesOffset !== 0 && indices === undefined) {
			indices = typedArrayFromBytes<GLTFIndexArray>(buffer.subarray(indicesOffset, indicesOffset + indexCount * IndexArray.BYTES_PER_ELEMENT), IndexArray);
			indicesBySpan.set(indicesKey, indices);
		}
		let pageTexcoords = uvBySpan.get(uvKey);
		if (uvOffset !== 0 && pageTexcoords === undefined) {
			pageTexcoords = typedArrayFromBytes(buffer.subarray(uvOffset, uvOffset + positionScalarCount / 3 * 2), Uint16Array);
			uvBySpan.set(uvKey, pageTexcoords);
		}
		return { positions, indices, pageTexcoords, indexComponentType: indexComponentType === 0 ? undefined : indexComponentType,
			materialIndex: materialIndex === 0xffffffff ? undefined : materialIndex };
	});
	const meshes = Array.from({ length: view.getUint32(MODEL_ASSET_HEADER.meshCount, true) }, (_, index): ModelMesh => {
		const offset = meshDirectoryOffset + index * MODEL_MESH_BYTE_LENGTH;
		const first = view.getUint32(offset + MODEL_MESH.firstPrimitive, true), count = view.getUint32(offset + MODEL_MESH.primitiveCount, true);
		return { primitives: primitives.slice(first, first + count) };
	});
	return {
		name: assetId, meshes, defaultScene: defaultScene === 0xffffffff ? undefined : defaultScene,
		scenes: Array.from({ length: view.getUint32(MODEL_ASSET_HEADER.sceneCount, true) }, (_, index) => {
			const offset = sceneDirectoryOffset + index * MODEL_SCENE_BYTE_LENGTH;
			return { firstPart: view.getUint32(offset + MODEL_SCENE.firstPart, true), partCount: view.getUint32(offset + MODEL_SCENE.partCount, true),
				features: view.getUint32(offset + MODEL_SCENE.features, true) };
		}),
		parts: Array.from({ length: view.getUint32(MODEL_ASSET_HEADER.partCount, true) }, (_, index) => {
			const offset = partDirectoryOffset + index * MODEL_PART_BYTE_LENGTH, a = offset + MODEL_PART.affine;
			return { node: view.getUint32(offset + MODEL_PART.node, true), mesh: view.getUint32(offset + MODEL_PART.mesh, true), affine: {
				xx: view.getFloat64(a, true), xy: view.getFloat64(a + 8, true), xz: view.getFloat64(a + 16, true),
				yx: view.getFloat64(a + 24, true), yy: view.getFloat64(a + 32, true), yz: view.getFloat64(a + 40, true),
				zx: view.getFloat64(a + 48, true), zy: view.getFloat64(a + 56, true), zz: view.getFloat64(a + 64, true),
				ox: view.getFloat64(a + 72, true), oy: view.getFloat64(a + 80, true), oz: view.getFloat64(a + 88, true),
			} };
		}),
		materials: Array.from({ length: view.getUint32(MODEL_ASSET_HEADER.materialCount, true) }, (_, index) => {
			const offset = materialDirectoryOffset + index * MODEL_MATERIAL_BYTE_LENGTH;
			const textureIndex = view.getUint32(offset + MODEL_MATERIAL.textureIndex, true);
			return { command: view.getUint32(offset + MODEL_MATERIAL.command, true), doubleSided: view.getUint32(offset + MODEL_MATERIAL.doubleSided, true) !== 0,
				textureIndex: textureIndex === 0xffffffff ? undefined : textureIndex };
		}),
		textures: Array.from({ length: view.getUint32(MODEL_ASSET_HEADER.textureCount, true) }, (_, index) => {
			const offset = textureDirectoryOffset + index * MODEL_TEXTURE_BYTE_LENGTH;
			const start = offset + view.getUint32(offset + MODEL_TEXTURE.streamDelta, true), count = view.getUint32(offset + MODEL_TEXTURE.streamWordCount, true);
			if (count === 0) return undefined; // Image slot is not used by a native base-color material.
			const width = view.getUint32(offset + MODEL_TEXTURE.width, true), height = view.getUint32(offset + MODEL_TEXTURE.height, true);
			return { width, height, decodedWords: (width * height + 1) >>> 1,
				stream: buffer.subarray(start, start + count * 4) };
		}),
		source: decodeModelSource(assetId, packed, meshes, imageBytes),
	};
}

function decodeModelSource(assetId: string, packed: ModelPayload, meshes: readonly ModelMesh[], imageBytes: Uint8Array | undefined): GLTFModel {
	return {
		name: assetId, materials: packed.materials, textures: packed.textures, samplers: packed.samplers,
		imageURIs: packed.imageURIs, scenes: packed.scenes, scene: packed.scene,
		meshes: packed.meshes.map((mesh, meshIndex) => ({
			...mesh,
			primitives: mesh.primitives.map((primitive, index) => {
				const native = meshes[meshIndex].primitives[index];
				return {
					...primitive, positions: native.positions, indices: native.indices,
					texcoords: primitive.texcoords && typedArrayFromBytes(primitive.texcoords, Float32Array),
					texcoords1: primitive.texcoords1 && typedArrayFromBytes(primitive.texcoords1, Float32Array),
					normals: primitive.normals && typedArrayFromBytes(primitive.normals, Float32Array),
					tangents: primitive.tangents && typedArrayFromBytes(primitive.tangents, Float32Array),
					morphPositions: primitive.morphPositions?.map(values => typedArrayFromBytes(values, Float32Array)),
					morphNormals: primitive.morphNormals?.map(values => typedArrayFromBytes(values, Float32Array)),
					morphTangents: primitive.morphTangents?.map(values => typedArrayFromBytes(values, Float32Array)),
					jointIndices: primitive.jointIndices && typedArrayFromBytes(primitive.jointIndices, Uint16Array),
					jointWeights: primitive.jointWeights && typedArrayFromBytes(primitive.jointWeights, Float32Array),
					colors: primitive.colors && typedArrayFromBytes(primitive.colors, Float32Array),
				};
			}),
		})),
		animations: packed.animations?.map(animation => ({
			...animation,
			samplers: animation.samplers.map(sampler => ({
				...sampler, input: typedArrayFromBytes(sampler.input, Float32Array), output: typedArrayFromBytes(sampler.output, Float32Array),
			})),
		})),
		nodes: packed.nodes?.map(node => ({ ...node, matrix: node.matrix && typedArrayFromBytes(node.matrix, Float64Array) })),
		skins: packed.skins?.map(skin => ({
			...skin, inverseBindMatrices: skin.inverseBindMatrices?.map(matrix => typedArrayFromBytes(matrix, Float32Array)),
		})),
		imageBuffers: packed.imageOffsets?.map(range => imageBytes.subarray(range.start, range.end)),
	};
}
