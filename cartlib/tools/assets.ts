import type { ScoreMeta } from './audio_score';
import type { Blua32SymbolsImage } from 'bmsx-sdk/toolchain/ts/rompack/blua32_symbols';
import type {
	AssetId,
	AssetEntry,
} from './asset_entry';
import type { RomImageDomain } from 'bmsx-sdk/spec/rompack/image';
import { hashAssetId } from './tokens';
import type { RomDocument } from './rom_data';
import type { ModelAsset } from './model';
import type { CartManifest } from 'bmsx-sdk/spec/rompack/manifest';
import { utf8FatalDecoder } from 'bmsx-sdk/common/serializer/binencoder';
import { toLuaModulePath } from 'bmsx-sdk/toolchain/ts/lua/module_path';
import type { ProgramDataObject } from 'bmsx-sdk/toolchain/ts/lua/compiler/program_object';
import type { LuaSourceFile } from 'bmsx-sdk/toolchain/ts/rompack/blua32_image_builder';
import type { RomLuaLibrary } from 'bmsx-sdk/toolchain/ts/rompack/rom_index';

export type AudioType = 'sfx' | 'music' | 'ui';

/** Source filename stem to the ROM packer's logical asset id. */
export function assetIdFromSourceName(name: string): AssetId {
	return name.replace(/\s+/g, '').toLowerCase();
}

export type StructuredTextAsset = ({ readonly type: 'data' } | { readonly type: 'collision_map' }) & {
	readonly resid: AssetId;
	readonly format: 'yaml' | 'json';
};

/** Authored structured-resource filenames, shared by packing and workspace admission. */
export function structuredTextAssetFromPath(path: string): StructuredTextAsset | undefined {
	const filename = path.slice(path.lastIndexOf('/') + 1);
	const extensionAt = filename.lastIndexOf('.');
	if (extensionAt <= 0) return;
	const extension = filename.slice(extensionAt).toLowerCase();
	let format: StructuredTextAsset['format'];
	switch (extension) {
		case '.json': format = 'json'; break;
		case '.yaml': case '.yml': format = 'yaml'; break;
		default: return;
	}
	const name = assetIdFromSourceName(filename.slice(0, extensionAt));
	if (format === 'yaml' && name.endsWith('.collision')) {
		return { type: 'collision_map', resid: name.slice(0, -'.collision'.length), format };
	}
	return { type: 'data', resid: name.replace(/\..*$/, ''), format };
}

export interface AudioMeta {
	audiotype: AudioType;
	priority: number;
	loop?: number;
	loopEnd?: number;
}

export interface PackedAudioMeta extends AudioMeta {
	sampleRate: number;
	channels: number;
	frames: number;
	planeBytes: number;
	format: 's16' | 'badp';
	loopStartFrame: number;
	loopEndFrame: number;
	loopLeft: number;
	loopRight: number;
}

export interface GxTexturePageTile {
	u: number;
	v: number;
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface ImgMeta {
	width: number;
	height: number;
	texture_u: number;
	texture_v: number;
	gx_atlas_id: AssetId;
	gx_clut_row?: number;
	gx_page_tiles?: GxTexturePageTile[];
	/** The image point that sits on its owner's origin; the top left when absent. */
	pivot?: { x: number, y: number };
}

export interface TextureMeta {
	mode: number;
	word_width: number;
	height: number;
	texture_word_count: number;
	clut_word_count: number;
}

/** Authored text retained for tooling, separate from the cooked asset payload. */
export interface SourceMeta {
	readonly text: string;
}

export type RomAsset = Omit<AssetEntry, 'id_token_lo' | 'id_token_hi' | 'program_module'> & {
	id_token_lo?: number;
	id_token_hi?: number;
	program_module?: boolean;
	buffer?: Uint8Array;
	model_texture_buffer?: Uint8Array;
	collision_bin_buffer?: Uint8Array;
	geometryBytes?: number;
	imgmeta?: ImgMeta;
	texturemeta?: TextureMeta;
	audiometa?: PackedAudioMeta;
	scoremeta?: ScoreMeta;
	sourcemeta?: SourceMeta;
	document?: RomDocument;
	payload_id?: RomImageDomain;
};

/** An entry in the build index, not part of the installed machine image. */
export type PackedRomAsset = AssetEntry & RomAsset;

export type RomLuaAsset = RomAsset & {
	src: string;
	source_path: string;
	normalized_source_path: string;
	update_timestamp: number;
};

export type CartridgeIndex = {
	symbols?: Blua32SymbolsImage;
	entries: RomAsset[];
	/** The cart's assets as cartlib's build described them, before a link placed them. */
	resources: RomAsset[];
	/** The data objects a build linked: a relink takes them with the sources. */
	objects: ProgramDataObject[];
	projectRootPath: string;
	/** The packages the cart's library modules come from. */
	libraries: readonly RomLuaLibrary[];
	cart_manifest: CartManifest | null;
};

export type PackedCartridgeIndex = Omit<CartridgeIndex, 'entries'> & {
	entries: PackedRomAsset[];
};

/** Complete an owned producer directory before publishing the tooling index. */
export function finalizePackedRomAssets(entries: RomAsset[]): asserts entries is PackedRomAsset[] {
	for (const entry of entries) {
		if (entry.id_token_lo === undefined || entry.id_token_hi === undefined) {
			const token = hashAssetId(entry.resid);
			entry.id_token_lo = token.lo;
			entry.id_token_hi = token.hi;
		}
		entry.program_module ??= false;
	}
}

export type RomToolingPackage = {
	img: Record<AssetId, RomAsset>;
	audio: Record<AssetId, RomAsset>;
	model: Record<AssetId, ModelAsset>;
	data: Record<AssetId, unknown>;
	bin: Record<AssetId, RomAsset>;
	collision_shape: Record<AssetId, RomAsset>;
	project_root_path: string;
	cart_manifest: CartManifest | null;
};

/** The program's Lua sources among a ROM's assets. */
export function romLuaSources(assets: ReadonlyArray<RomAsset>): LuaSourceFile[] {
	const sources: LuaSourceFile[] = [];
	for (const asset of assets) {
		if (asset.type !== 'lua' || !asset.program_module) continue;
		sources.push({ path: toLuaModulePath(asset.source_path!), displayPath: asset.source_path!, source: utf8FatalDecoder.decode(asset.buffer!) });
	}
	return sources;
}
