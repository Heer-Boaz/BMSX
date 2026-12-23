import { parse, relative, sep } from 'node:path';
import { load as parseYaml } from 'js-yaml';
import { encodeBinary } from 'bmsx-sdk/common/serializer/binencoder';
import type { Polygon, RectBounds } from 'bmsx-sdk/common/rect';
import { GX_GPU_TRANSFER_MAX_HEIGHT, GX_GPU_TRANSFER_MAX_WIDTH } from 'bmsx-sdk/spec/gx/gp0';
import { reportBuildDiagnostics, type BuildReporter } from 'bmsx-sdk/scripts/lib/build_reporter';
import { encodeAudioAsset } from './adpcm';
import { assetIdFromSourceName, structuredTextAssetFromPath, type AudioMeta, type ImgMeta, type RomAsset, type TextureMeta } from './assets';
import { createPalette8Atlas, createTextureAtlas } from './atlasbuilder';
import { packAudioScore } from './audio_score';
import { BoundingBoxExtractor } from './boundingbox_extractor';
import { compileCollisionMap } from './collision_map_compiler';
import { convexCollisionPiece, encodeCollisionShapeVariants, type CollisionShapeVariant } from './collision_shape_codec';
import { loadGLTFModel } from './gltfloader';
import { encodeDirect16GxTexture, encodePalette4GxTexture, gxTextureFitsPalette4 } from './gx_texture_codec';
import { encodeImgDecStream } from './imgdec_codec';
import { decodeIndexedPng, decodeRgbaPng } from './png';
import type { AssetInputs } from './inputs';
import { packModelAsset } from './model_asset';
import { prepareModelTextures } from './model_textures';
import type { ImageResource, Resource, TextureAtlasResource, resourcetype } from './resource_types';
import { parseRomDocument } from './rom_data';
import { GX_TEXTURE_PAGE_PIXELS } from './texture_atlas_contract';

/** One annotation an asset name can carry: how it is written, and what its captured values set. */
interface Annotation<Meta> {
	usage: string;
	pattern: RegExp;
	read(...values: string[]): Partial<Meta>;
}

/** Splits an asset name at each `@` into the name itself and the metadata its annotations set. */
function readAnnotations<Meta>(assetName: string, filepath: string, known: readonly Annotation<Meta>[], defaults: Meta): Meta & { sanitizedName: string } {
	const [sanitizedName, ...annotations] = assetName.split('@');
	const meta = { ...defaults, sanitizedName };
	for (const text of annotations) {
		const annotation = known.find(({ pattern }) => pattern.test(text));
		if (!annotation) throw new Error(`Unknown annotation '@${text}' in the name of '${filepath}'. Known here: ${known.map(({ usage }) => usage).join(', ')}.`);
		Object.assign(meta, annotation.read(...annotation.pattern.exec(text)!.slice(1)));
	}
	return meta;
}

const seconds = (value: string) => parseFloat(value.replace(',', '.'));

const AUDIO_ANNOTATIONS: readonly Annotation<AudioMeta>[] = [
	{ usage: '@m', pattern: /^m$/, read: () => ({ audiotype: 'music' }) },
	{ usage: '@p=<priority>', pattern: /^p=(\d+)$/, read: priority => ({ priority: parseInt(priority) }) },
	{ usage: '@l=<start>', pattern: /^l=(\d+(?:[.,]\d+)?)$/, read: start => ({ loop: seconds(start) }) },
	{ usage: '@l=<start>,<end>', pattern: /^l=(\d+(?:[.,]\d+)?),(\d+(?:[.,]\d+)?)$/, read: (start, end) => ({ loop: seconds(start), loopEnd: seconds(end) }) },
];

export function parseAudioMeta(assetName: string, filepath: string): { sanitizedName: string, audiometa: AudioMeta } {
	const { sanitizedName, ...audiometa } = readAnnotations(assetName, filepath, AUDIO_ANNOTATIONS, { audiotype: 'sfx', priority: 0 });
	return { sanitizedName, audiometa };
}

/** `@atlas=none`: the pixels only shape collision; neither they nor an image record enter the ROM. */
const NO_ATLAS = 'none';

type ImageAnnotations = Pick<ImageResource, 'collisionType' | 'palette8' | 'pivot'> & { targetAtlasName: string | undefined };

// File annotations describe independent choices: collision, residency, index ownership and origin.
const IMAGE_ANNOTATIONS: readonly Annotation<ImageAnnotations>[] = [
	{ usage: '@atlas=<name>', pattern: /^atlas=([a-z0-9_-]+)$/, read: targetAtlasName => ({ targetAtlasName }) },
	{ usage: '@palette8', pattern: /^palette8$/, read: () => ({ palette8: true }) },
	{ usage: '@cc', pattern: /^cc$/, read: () => ({ collisionType: 'concave' }) },
	{ usage: '@cx', pattern: /^cx$/, read: () => ({ collisionType: 'convex' }) },
	{ usage: '@pivot=bottom', pattern: /^pivot=bottom$/, read: () => ({ pivot: 'bottom' }) },
	{ usage: '@pivot=center', pattern: /^pivot=center$/, read: () => ({ pivot: 'center' }) },
];

export function parseImageMeta(assetName: string, filepath: string) {
	return readAnnotations(assetName, filepath, IMAGE_ANNOTATIONS, { collisionType: 'aabb', targetAtlasName: undefined, palette8: false, pivot: undefined });
}

function flipPolygons(polys: Polygon[], flipH: boolean, flipV: boolean, imgW: number, imgH: number): Polygon[] {
	const flipped: Polygon[] = new Array(polys.length);
	for (let polyIndex = 0; polyIndex < polys.length; polyIndex += 1) {
		const poly = polys[polyIndex];
		const out = new Array<number>(poly.length);
		for (let i = 0; i < poly.length; i += 2) {
			const x = poly[i];
			const y = poly[i + 1];
			out[i] = flipH ? imgW - 1 - x : x;
			out[i + 1] = flipV ? imgH - 1 - y : y;
		}
		flipped[polyIndex] = out;
	}
	return flipped;
}

function flipBoundingBoxHorizontally(box: RectBounds, width: number): RectBounds {
	return {
		left: width - 1 - box.right,
		right: width - 1 - box.left,
		top: box.top,
		bottom: box.bottom,
	};
}

function flipBoundingBoxVertically(box: RectBounds, height: number): RectBounds {
	return {
		left: box.left,
		right: box.right,
		top: height - 1 - box.bottom,
		bottom: height - 1 - box.top,
	};
}

function generateFlippedBoundingBox(extractedBoundingBox: RectBounds, imgW: number, imgH: number) {
	const originalBoundingBox = extractedBoundingBox;
	const horizontalFlipped = flipBoundingBoxHorizontally(originalBoundingBox, imgW);
	const verticalFlipped = flipBoundingBoxVertically(originalBoundingBox, imgH);
	const bothFlipped = flipBoundingBoxHorizontally(flipBoundingBoxVertically(originalBoundingBox, imgH), imgW);
	return {
		original: originalBoundingBox,
		fliph: horizontalFlipped,
		flipv: verticalFlipped,
		fliphv: bothFlipped,
	};
}

/** The image point that sits on its owner's origin: the top left unless `@pivot=` names the middle of the
 * bottom edge or the center. An image keeps it when it is mirrored: its box stays in place and only its pixels turn. */
function imagePivot(res: ImageResource): { x: number, y: number } {
	const { width, height } = res.img!;
	if (res.pivot === undefined) return { x: 0, y: 0 };
	return { x: width >> 1, y: res.pivot === 'bottom' ? height : height >> 1 };
}

function aroundPivot(bounds: RectBounds, polygons: Polygon[] | undefined, pivot: { x: number, y: number }): CollisionShapeVariant {
	return {
		bounds: {
			left: bounds.left - pivot.x, top: bounds.top - pivot.y,
			right: bounds.right - pivot.x, bottom: bounds.bottom - pivot.y,
		},
		pieces: polygons?.map(polygon => convexCollisionPiece(
			polygon.map((coordinate, axis) => coordinate - (axis % 2 === 0 ? pivot.x : pivot.y)))),
	};
}

function buildImageCollisionData(res: ImageResource): Buffer {
	const img = res.img;
	if (!img) {
		throw new Error(`Image resource "${res.name}" is missing its decoded image data.`);
	}
	const imgBoundingBox = BoundingBoxExtractor.extractBoundingBox(img);
	let originalPolygons: Polygon[] = undefined;
	switch (res.collisionType) {
		case 'concave':
			originalPolygons = BoundingBoxExtractor.extractDetailedConvexPieces(img);
			break;
		case 'convex':
			originalPolygons = [BoundingBoxExtractor.extractConvexHull(img)].filter(poly => (poly?.length ?? 0) >= 6);
			break;
		case 'aabb':
			break;
	}
	const boundingbox = generateFlippedBoundingBox(imgBoundingBox, img.width, img.height);
	const hitpolygons = originalPolygons
		? {
			original: originalPolygons,
			fliph: flipPolygons(originalPolygons, true, false, img.width, img.height),
			flipv: flipPolygons(originalPolygons, false, true, img.width, img.height),
			fliphv: flipPolygons(originalPolygons, true, true, img.width, img.height),
		}
		: undefined;
	const pivot = imagePivot(res);
	return Buffer.from(encodeCollisionShapeVariants({
		original: aroundPivot(boundingbox.original, hitpolygons?.original, pivot),
		fliph: aroundPivot(boundingbox.fliph, hitpolygons?.fliph, pivot),
		flipv: aroundPivot(boundingbox.flipv, hitpolygons?.flipv, pivot),
		fliphv: aroundPivot(boundingbox.fliphv, hitpolygons?.fliphv, pivot),
	}));
}

function buildImgMeta(res: ImageResource): ImgMeta {
	const img = res.img;
	if (!img) {
		throw new Error(`Image resource "${res.name}" is missing its decoded image data.`);
	}
	const imgmeta: ImgMeta = {
		width: img.width,
		height: img.height,
		texture_u: res.textureU!,
		texture_v: res.textureV!,
		gx_atlas_id: res.targetAtlasName,
	};
	if (res.gxPageTiles) {
		imgmeta.gx_page_tiles = res.gxPageTiles;
	}
	if (res.palette8) imgmeta.gx_clut_row = res.clutRow;
	if (res.pivot) imgmeta.pivot = imagePivot(res);
	return imgmeta;
}

/**
 * Returns an object containing the name, extension, and type of a resource file based on its filepath.
 * @param filepath The path of the resource file.
 * @returns An object containing the name, extension, and type of the resource file.
 */
export function getResMetaByFilename(filepath: string): { name: string, ext: string, type: resourcetype, collisionType?: 'concave' | 'convex' | 'aabb', datatype?: 'json' | 'yaml' | 'bin' } {
	const parsed = parse(filepath);
	const ext = parsed.ext.toLowerCase();
	const structured = structuredTextAssetFromPath(parsed.base);
	if (structured !== undefined) return { name: structured.resid, ext, type: structured.type, datatype: structured.format };
	const name = assetIdFromSourceName(parsed.name);
	let type: resourcetype;
	let collisionType: 'concave' | 'convex' | 'aabb' = undefined;
	let datatype: 'json' | 'yaml' | 'bin' = undefined;

	switch (ext) {
		case '.score':
		case '.wav':
		case '.aac':
		case '.m4u':
		case '.ogg':
		case '.adpcm':
		case '.adp':
			type = 'audio';
			break;
		case '.atlas': // `.atlas`-files don't exist. We use this to add the texture atlas to the resource list
			type = 'atlas';
			break;
		case '.png':
			type = 'image';
			break;
		case '.obj':
			throw new Error(`Unsupported model format: "${filepath}". Export the model as glTF or GLB.`);
		case '.gltf':
		case '.glb':
			type = 'model';
			break;
		case '.bin':
			type = 'bin';
			break;
	}
	return { name, ext, type, collisionType, datatype };
}

/** The resources of a cart's captured resource files, with the metadata their names carry. */
export async function getResMetaList(
	inputs: AssetInputs,
	projectRoot: string,
	report: BuildReporter = reportBuildDiagnostics,
): Promise<Resource[]> {
	// A model's buffers are part of the model, not resources of their own.
	const resourceFiles = inputs.resourceFiles.filter(file => parse(file).ext.toLowerCase() !== '.bin' || !inputs.modelBufferFiles.has(file));
	resourceFiles.sort((a, b) => a.localeCompare(b));

	const result: Array<Resource> = [];
	const targetAtlasNames = new Set<string>();
	const imageNameRegistry = new Map<string, { filepath?: string }>();

	let imgid = 1;
	let sndid = 1;
	let dataid = 1;
	let modelid = 1;
	let binid = 1;
	for (let i = 0; i < resourceFiles.length; i++) {
		const filepath = resourceFiles[i];
		const meta = getResMetaByFilename(filepath);
		if (meta.datatype === 'json') {
			report({ type: 'diagnostic', level: 'info', message: `JSON data file detected: "${filepath}"; consider YAML (.yaml or .yml) for better readability.` });
		}

		const type = meta.type;
		let name = meta.name;
		const ext = meta.ext;
		const sourcePath = relative(projectRoot, filepath).split(sep).join('/');
		switch (type) {
			case 'image':
				const imgMeta = parseImageMeta(name, filepath);
				name = imgMeta.sanitizedName; // Remove metadata from the name
				const existingImage = imageNameRegistry.get(name);
				if (existingImage && existingImage.filepath) {
					const existingParsed = parse(existingImage.filepath);
					const currentParsed = parse(filepath);
					const sameDirectory = existingParsed.dir === currentParsed.dir;
					const sameBaseLower = existingParsed.name.toLowerCase() === currentParsed.name.toLowerCase();
					const casingDiffers = existingParsed.name !== currentParsed.name;
					if (sameDirectory && sameBaseLower && casingDiffers) {
						report({ type: 'diagnostic', level: 'warning', message: `[RomPacker] Skipping case-variant image "${filepath}" (using "${existingImage.filepath}" as "${name}").` });
						break;
					}
					throw new Error(`[RomPacker] Duplicate image resource "${name}" defined by "${existingImage.filepath}" and "${filepath}".`);
				}
				if (imgMeta.targetAtlasName === undefined) {
					throw new Error(`Cart image '${filepath}' must declare its atlas with @atlas=<name>, or @atlas=none for a collision shape only.`);
				}
				const targetAtlasName = imgMeta.targetAtlasName;
				if (targetAtlasName !== NO_ATLAS) targetAtlasNames.add(targetAtlasName);
				result.push({
					filepath,
					name,
					ext,
					type,
					id: imgid,
					collisionType: imgMeta.collisionType,
					palette8: imgMeta.palette8,
					pivot: imgMeta.pivot,
					targetAtlasName,
					sourcePath,
				});
				imageNameRegistry.set(name, { filepath });
				++imgid;
				break;
			case 'audio':
				const parsedMeta = parseAudioMeta(name, filepath);
				name = parsedMeta.sanitizedName; // Remove metadata from the name
				result.push({ filepath, name, ext, type, id: sndid, audiometa: parsedMeta.audiometa, sourcePath });
				++sndid;
				break;
			case 'data':
				result.push({ filepath, name, ext, type, id: dataid, datatype: meta.datatype, sourcePath });
				++dataid;
				break;
			case 'collision_map':
				result.push({ filepath, name, ext, type, datatype: 'yaml', sourcePath });
				break;
			case 'model':
				result.push({ filepath, name, ext, type, id: modelid, sourcePath, document: inputs.models.get(filepath)! });
				++modelid;
				break;
			case 'bin':
				result.push({ filepath, name, ext, type, id: binid, sourcePath });
				++binid;
				break;
			case 'atlas':
				// Generated texture atlas resources are added below.
				break;
		}
	}

	for (const name of Array.from(targetAtlasNames).sort((left, right) => left.localeCompare(right))) {
		result.push({
			name,
			ext: '.atlas',
			type: 'atlas',
			id: imgid++,
		});
	}

	result.sort((left, right) => {
		if (left.type !== right.type) return left.type.localeCompare(right.type);
		return left.name.localeCompare(right.name);
	});

	for (const resource of result) {
		if (resource.filepath !== undefined) resource.buffer = inputs.files.get(resource.filepath)!;
	}

	const checkDuplicateNames = (type: string) => {
		const filtered = result.filter(r => r.type === type && typeof r.name === 'string');
		const nameMap = new Map<string, string[]>();
		for (const r of filtered) {
			// Only consider exact matches for names
			const key = r.name;
			if (!nameMap.has(key)) nameMap.set(key, []);
			nameMap.get(key)!.push(r.filepath);
		}
		const dups = Array.from(nameMap.entries()).filter(([_name, paths]) => paths.length > 1);
		if (dups.length > 0) {
			const msg = dups.map(([name, paths]) => `Name "${name}" used by: ${paths.join(', ')}`).join('\n');
			throw new Error(`Duplicate ${type} resource names found!\n${msg}`);
		}
	};

	checkDuplicateNames('data');
	checkDuplicateNames('collision_map');
	checkDuplicateNames('image');
	checkDuplicateNames('audio');
	checkDuplicateNames('model');
	checkDuplicateNames('bin');

	return result;
}

/** The resources with their captured bytes decoded. */
export async function getResourcesList(resMetaList: Resource[]): Promise<Resource[]> {
	let resources: Array<Resource> = [];

	// Decoding consumes the captured bytes; no file is reopened here.
	const resourcePromises = resMetaList.map(async (meta): Promise<Resource> => {
		const buffer = meta.buffer;
		switch (meta.type) {
			case 'image': {
				if (!buffer) {
					throw new Error(`Image resource "${meta.name}" is missing its binary payload.`);
				}
				const img = meta.palette8 ? decodeIndexedPng(buffer, meta.filepath) : decodeRgbaPng(buffer);
				return {
					...meta,
					buffer,
					img,
				};
			}
			case 'audio':
			case 'data':
			case 'model':
			case 'atlas':
			case 'bin':
			case 'collision_map':
				return {
					...meta,
					buffer,
				};
		}
	});

	resources = await Promise.all(resourcePromises);

	return resources;
}

/**
 * Processes an array of resources to produce asset metadata and allocate buffer ranges.
 *
 * This function processes each loaded resource, extracting relevant metadata and buffer data,
 * and constructs a RomAsset for each. Producer-only atlas records are omitted;
 * each named cart atlas becomes an explicit texture resource and image records refer to it by id.
 * The resulting RomAsset array is used for ROM packing and serialization.
 *
 * @param resources - The array of resources to process.
 * @returns The generated ROM asset records.
 */

export async function generateRomAssets(
	resources: Resource[],
	/** A cart with a program reads its documents as Lua values; without one there is no image to hold them. */
	executable: boolean,
	report?: BuildReporter,
) {
	const romAssets: RomAsset[] = [];
	for (let index = 0; index < resources.length; index++) {
		const res = resources[index];
		const type = res.type;
		const sourcePath = res.sourcePath;
		let resid = res.name;
		let buffer = res.buffer;
		report?.({ type: 'item', message: `asset ${res.type}:${resid}`, current: index + 1, total: resources.length });

			switch (type) {
			case 'image': {
				if (res.targetAtlasName === NO_ATLAS) {
					romAssets.push({ resid, type: 'collision_shape', buffer: buildImageCollisionData(res), source_path: sourcePath });
					break;
				}
				const imgmeta = buildImgMeta(res);
				const baseAsset: RomAsset = {
					resid,
					type,
					imgmeta,
					source_path: sourcePath,
				};
				baseAsset.collision_bin_buffer = buildImageCollisionData(res);
				romAssets.push(baseAsset);
			}
				break;
			case 'audio': {
				if (res.ext === '.score') {
					const score = packAudioScore(JSON.parse(buffer.toString('utf8')));
					romAssets.push({ resid, type, ...score, source_path: sourcePath });
					break;
				}
				const { buffer: planes, audiometa } = await encodeAudioAsset(buffer, res.audiometa);
				romAssets.push({ resid, type, audiometa, buffer: planes, source_path: sourcePath });
				break;
			}
			case 'data': {
				if (res.datatype === 'bin') {
					romAssets.push({ resid, type, buffer, source_path: sourcePath });
					break;
				}
				const text = res.buffer.toString('utf8');
				const document = parseRomDocument(sourcePath, text);
				// Without a program there is no BLua image to own static values.
				romAssets.push({ resid, type, source_path: sourcePath, sourcemeta: { text },
					document: executable ? document : undefined,
					buffer: executable ? undefined : encodeBinary(document.value) });
				break;
			}
			case 'bin':
				// Raw binary asset: emit owner-defined packed bytes as-is for typed struct-array reads.
				romAssets.push({ resid, type, buffer, source_path: sourcePath });
				break;
			case 'collision_map': {
				const layers = compileCollisionMap(parseYaml(buffer.toString('utf8')), sourcePath);
				for (let layerIndex = 0; layerIndex < layers.length; layerIndex += 1) {
					const layer = layers[layerIndex];
					romAssets.push({
						resid: `${resid}.${layer.name}`,
						type: 'collision_shape',
						buffer: layer.buffer,
						source_path: sourcePath,
					});
				}
				break;
			}
			case 'model': {
				const parsed = loadGLTFModel(res.document, resid);
				const textures = prepareModelTextures(parsed);
				const packed = packModelAsset(parsed, textures);
				romAssets.push({ resid, type, ...packed, source_path: sourcePath });
			}
				break;
			case 'atlas': {
				const texture = res.gxTexture!;
				const texturemeta: TextureMeta = {
					mode: texture.mode,
					word_width: texture.wordWidth,
					height: texture.height,
					texture_word_count: texture.textureWordCount,
					clut_word_count: texture.clutWordCount,
				};
				romAssets.push({
					resid: res.name,
					type: 'texture',
					buffer: encodeImgDecStream(texture.words),
					texturemeta,
				});
			}
				break;
		}
	}

	return romAssets;
}

/** Builds producer-only atlases and destination-free GX texture payloads. */
export async function createTextureAtlases(
	resources: Resource[],
	report?: BuildReporter,
): Promise<void> {
	const atlases: TextureAtlasResource[] = [];
	const imagesByAtlas = new Map<string, ImageResource[]>();
	let imageCount = 0;
	for (let resourceIndex = 0; resourceIndex < resources.length; resourceIndex += 1) {
		const resource = resources[resourceIndex];
		if (resource.type === 'atlas') {
			atlases.push(resource);
		} else if (resource.type === 'image' && resource.targetAtlasName !== NO_ATLAS) {
			let atlasImages = imagesByAtlas.get(resource.targetAtlasName);
			if (atlasImages == null) {
				atlasImages = [];
				imagesByAtlas.set(resource.targetAtlasName, atlasImages);
			}
			atlasImages.push(resource);
			imageCount += 1;
		}
	}
	if (imageCount === 0) {
		return;
	}
	for (let atlasIndex = 0; atlasIndex < atlases.length; atlasIndex += 1) {
		const atlas = atlases[atlasIndex];
		const atlasImages = imagesByAtlas.get(atlas.name)!;
		let pageLocal = true;
		for (let imageIndex = 0; imageIndex < atlasImages.length; imageIndex += 1) {
			const image = atlasImages[imageIndex];
			if (image.img!.width > GX_TEXTURE_PAGE_PIXELS || image.img!.height > GX_TEXTURE_PAGE_PIXELS) {
				pageLocal = false;
				break;
			}
		}
		report?.({ type: 'item', message: `texture atlas ${atlas.name} (${atlasImages.length} images)`, current: atlasIndex + 1, total: atlases.length });
		if (atlasImages[0].palette8) {
			atlas.gxTexture = createPalette8Atlas(atlasImages, {
				maxPixelWidth: GX_GPU_TRANSFER_MAX_WIDTH << 1,
				maxHeight: GX_GPU_TRANSFER_MAX_HEIGHT,
				pageLocal,
			});
			continue;
		}
		let image = createTextureAtlas(atlasImages, {
			maxPixelWidth: GX_GPU_TRANSFER_MAX_WIDTH << 2,
			maxHeight: GX_GPU_TRANSFER_MAX_HEIGHT,
			pageLocal,
		});
		while (true) {
			if (gxTextureFitsPalette4(image.pixels)) {
				atlas.gxTexture = encodePalette4GxTexture(image.width, image.height, image.pixels);
				break;
			}
			if (image.width <= GX_GPU_TRANSFER_MAX_WIDTH) {
				atlas.gxTexture = encodeDirect16GxTexture(image.width, image.height, image.pixels);
				break;
			}
			image = createTextureAtlas(atlasImages, {
				maxPixelWidth: GX_GPU_TRANSFER_MAX_WIDTH,
				maxHeight: GX_GPU_TRANSFER_MAX_HEIGHT,
				pageLocal,
			});
		}
	}
}
