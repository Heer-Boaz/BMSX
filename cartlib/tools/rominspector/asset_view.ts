import { decodeBinary } from 'bmsx-sdk/common/serializer/binencoder';
import { formatByteSize } from 'bmsx-sdk/common/byte_hex_string';
import type { RomEntry } from 'bmsx-sdk/toolchain/ts/rompack/rom_inspection';
import { asciiWaveBraille } from './wave_art';
import { buildPreviewSection, previewFixedLine, type RomEntryPreview, type RomEntryPreviewContext, type RomInspectorLayer } from 'bmsx-sdk/scripts/rominspector/entry_view';
import type { RomInspectorLayerLoader } from 'bmsx-sdk/scripts/rominspector/inspector';
import { decodeRomAssetImage, type RomTextureDecodeCache } from '../asset_image';
import type { RomAsset } from '../assets';
import { decodeCollisionShapeVariant, type CollisionShapeVariant } from '../collision_shape_codec';
import { romAssetEntry } from '../inspection';
import { romBuildEntries } from '../loader';
import { loadModelFromBuffer } from '../model_asset';
import { readRomCompanionFile } from '../exported_build';
import { CART_RESOURCES_FILE, type CartResources } from '../resources';
import { decodeAudioPreviewToPcm } from './audio_preview';

function buildOverlayBuffer(imgW: number, imgH: number, shape: CollisionShapeVariant): Uint8Array {
	const buf = new Uint8Array(imgW * imgH * 4);
	const put = (x: number, y: number) => {
		if (x < 0 || y < 0 || x >= imgW || y >= imgH) return;
		const i = ((y | 0) * imgW + (x | 0)) << 2;
		buf[i] = 255; buf[i + 1] = 255; buf[i + 2] = 0; buf[i + 3] = 255;
	};
	const line = (x0: number, y0: number, x1: number, y1: number) => {
		x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0;
		const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
		const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1; let err = dx + dy;
		for (;;) {
			put(x0, y0);
			if (x0 === x1 && y0 === y1) break;
			const e2 = 2 * err;
			if (e2 >= dy) { err += dy; x0 += sx; }
			if (e2 <= dx) { err += dx; y0 += sy; }
		}
	};
	const bounds = shape.bounds;
	line(bounds.left, bounds.top, bounds.right, bounds.top);
	line(bounds.right, bounds.top, bounds.right, bounds.bottom);
	line(bounds.right, bounds.bottom, bounds.left, bounds.bottom);
	line(bounds.left, bounds.bottom, bounds.left, bounds.top);
	if (shape.pieces !== undefined) for (const piece of shape.pieces) {
		if (piece.kind === 'aabb') {
			const b = piece.bounds;
			line(b.left, b.top, b.right, b.top); line(b.right, b.top, b.right, b.bottom);
			line(b.right, b.bottom, b.left, b.bottom); line(b.left, b.bottom, b.left, b.top);
		} else {
			const p = piece.vertices;
			for (let i = 0; i < p.length; i += 2) {
				const j = (i + 2 === p.length) ? 0 : i + 2;
				line(p[i], p[i + 1], p[j], p[j + 1]);
			}
		}
	}
	return buf;
}


function audioPreview(asset: RomAsset, rombin: Uint8Array, ctx: RomEntryPreviewContext, details: string[]): string {
	if (asset.scoremeta) {
		details.push('Audio type: Score');
		for (const [key, value] of Object.entries(asset.scoremeta)) details.push(`${key}: ${JSON.stringify(value)}`);
		return '[No preview available]';
	}
	const audiometa = asset.audiometa!;
	if (audiometa.audiotype === 'music') {
		details.push('Audio type: Music');
		details.push(audiometa.loop !== undefined && audiometa.loop !== null ? `Loop position: ${audiometa.loop}` : 'Loop: none');
	} else if (audiometa.audiotype === 'sfx') {
		details.push('Audio type: SFX');
	}
	details.push(`Priority: ${audiometa.priority === undefined ? 'Unset!' : audiometa.priority}`);
	const decoded = decodeAudioPreviewToPcm(rombin.subarray(asset.start, asset.end), audiometa);
	details.push(`Sample rate: ${decoded.sampleRate}`, `Channels: ${decoded.channels}`, `Frames: ${decoded.frames}`, `Preview format: ${decoded.format.toUpperCase()}`);
	const pcm = new Uint8Array(decoded.samples.buffer, decoded.samples.byteOffset, decoded.samples.byteLength);
	return asciiWaveBraille(pcm, 16, ctx.modalWidth, ctx.modalHeight, decoded.channels);
}

function modelPreview(asset: RomAsset, rombin: Uint8Array, details: string[]): string {
	const model = loadModelFromBuffer(asset.resid, rombin.subarray(asset.start, asset.end),
		asset.model_texture_start === undefined ? undefined : rombin.subarray(asset.model_texture_start, asset.model_texture_end)).source;
	details.push(`Model size: ${formatByteSize(asset.end - asset.start)}`, `Nodes: ${model.nodes ? model.nodes.length : 0}`,
		`Scenes: ${model.scenes ? model.scenes.length : 0}`, `Skins: ${model.skins ? model.skins.length : 0}`);
	let primitives = 0, vertices = 0, uvs = 0, normals = 0, indices = 0;
	for (const mesh of model.meshes) {
		primitives += mesh.primitives.length;
		for (const primitive of mesh.primitives) {
			vertices += primitive.positions.length / 3;
			uvs += primitive.texcoords ? primitive.texcoords.length / 2 : 0;
			normals += primitive.normals ? primitive.normals.length / 3 : 0;
			indices += primitive.indices ? primitive.indices.length : 0;
		}
	}
	return `Meshes: ${model.meshes.length}\nPrimitives: ${primitives}\nVertices: ${vertices}\nUVs: ${uvs}\nNormals: ${normals}\nIndices: ${indices}\n`
		+ `Animations: ${model.animations ? model.animations.length : 0}\n`;
}

/** Previews cartlib's resources: what each one is, decoded from its ROM bytes. */
export function assetPreview(asset: RomAsset, assets: readonly RomAsset[], textures: RomTextureDecodeCache, ctx: RomEntryPreviewContext): RomEntryPreview {
	const rombin = ctx.rombin, details: string[] = [], previewFixedLines: string[] = [];
	const previewSections: RomEntryPreview['previewSections'] = [];
	let preview = '';
	switch (asset.type) {
		case 'image':
		case 'texture': {
			const image = decodeRomAssetImage(rombin, assets, asset, textures);
			previewSections.push(buildPreviewSection('', image.rgba, image.width, image.height, ctx.previewZoom));
			previewFixedLines.push(previewFixedLine(image.width, image.height, ctx.previewZoom));
			const meta = asset.type === 'image' ? asset.imgmeta! : asset.texturemeta;
			if (asset.type === 'image' && asset.collision_bin_start !== undefined) {
				const shape = decodeCollisionShapeVariant(rombin.subarray(asset.collision_bin_start, asset.collision_bin_end));
				previewSections.push(buildPreviewSection('Collision shapes:', buildOverlayBuffer(asset.imgmeta!.width, asset.imgmeta!.height, shape), asset.imgmeta!.width, asset.imgmeta!.height, ctx.previewZoom));
			}
			for (const [key, value] of Object.entries(meta)) details.push(`${key}: ${JSON.stringify(value)}`);
			break;
		}
		case 'audio': preview = audioPreview(asset, rombin, ctx, details); break;
		case 'model': preview = modelPreview(asset, rombin, details); break;
		case 'data':
			if (asset.document) preview = JSON.stringify(asset.document.value, null, 2);
			else {
				details.push(`Data size: ${formatByteSize(asset.end - asset.start)}`);
				preview = JSON.stringify(decodeBinary(rombin.subarray(asset.start, asset.end)), null, 2);
			}
			break;
		default: preview = '[No preview available]'; break;
	}
	return { details, previewFixedLines, previewSections, preview };
}

/** The resources cartlib's build attached to the ROM, placed by its linker map. */
export const loadAssetLayer: RomInspectorLayerLoader = async (rom, romfile) => {
	const file = await readRomCompanionFile(romfile, CART_RESOURCES_FILE);
	if (file === null || rom.index === null) return null;
	const { resources } = decodeBinary(file) as CartResources;
	const assets = romBuildEntries(rom.rombin, rom.manifest === null ? 'system' : 'cart', [], resources, rom.index.dataSymbols).filter(asset => asset.type !== 'code');
	const byId = new Map<string, RomAsset>(assets.map(asset => [asset.resid, asset]));
	const textures: RomTextureDecodeCache = new Map();
	const layer: RomInspectorLayer = {
		entries: assets.map(romAssetEntry),
		preview: async (entry: RomEntry, ctx: RomEntryPreviewContext) => assetPreview(byId.get(entry.id)!, assets, textures, ctx),
	};
	return layer;
};
