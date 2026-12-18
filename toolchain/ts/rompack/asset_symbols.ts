import { emitGxRecords } from './gx_link';
import { emitRomDocuments, type RomDocument } from './rom_data';
import { type ImgMeta, type TextureMeta, type PackedAudioMeta, type RomAsset } from './assets';
import type { RomImageDomain } from '../../../machine/ts/rompack/image';
import type { LinkedDataSymbol } from './blua32_linker';
import { CART_ROM_BASE, SYSTEM_ROM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';

export type RomAssetSymbol = {
	name: string;
	assetId: string;
	assetType: string;
	payloadId: RomImageDomain;
	offset: number;
	address: number;
	byteLength: number;
	geometryBytes?: number;
	audio?: PackedAudioMeta;
	score?: RomAsset['scoremeta'];
	document?: RomDocument;
	image?: ImgMeta;
	imageName?: string;
	texture?: TextureMeta;
};

export type RomAssetSymbolModule = {
	source: string;
	linkValues: ReadonlyMap<string, number>;
};

const romBaseByPayloadId: Record<RomImageDomain, number> = {
	system: SYSTEM_ROM_BASE,
	cart: CART_ROM_BASE,
};

function sanitizeAssetSymbolSegment(value: string): string {
	let out = '';
	for (let index = 0; index < value.length; index += 1) {
		const code = value.charCodeAt(index);
		const isDigit = code >= 48 && code <= 57;
		const isUpper = code >= 65 && code <= 90;
		const isLower = code >= 97 && code <= 122;
		out += isDigit || isUpper || isLower ? value[index] : '_';
	}
	if (out.length === 0) {
		return '_';
	}
	const first = out.charCodeAt(0);
	return first >= 48 && first <= 57 ? `_${out}` : out;
}

export function romAssetSymbolName(type: string, id: string): string {
	return `${sanitizeAssetSymbolSegment(type)}_${sanitizeAssetSymbolSegment(id)}`;
}

/** An asset its converter emits as a linked data object: the asset module names it, the linker places it. */
export function assetIsLinked(asset: RomAsset): boolean {
	return asset.type === 'audio';
}

/** The data object symbol of a linked asset's payload. */
export function romAssetPayloadSymbolName(type: string, id: string): string {
	return `${romAssetSymbolName(type, id)}.payload`;
}

/** Index entries of linked assets, given the payload extents where the link placed them. */
export function placeLinkedRomAssets(entries: RomAsset[], dataSymbols: ReadonlyMap<string, LinkedDataSymbol>, romBase: number): void {
	for (let index = 0; index < entries.length; index += 1) {
		const entry = entries[index];
		if (!assetIsLinked(entry)) continue;
		const payload = dataSymbols.get(romAssetPayloadSymbolName(entry.type, entry.resid))!;
		const start = payload.address - romBase;
		entries[index] = { ...entry, start, end: start + payload.byteCount };
	}
}

function assetIsPublicRomPayload(asset: RomAsset): asset is RomAsset & { start: number; end: number } {
	return asset.start !== undefined
		&& asset.type !== 'lua'
		&& asset.type !== 'code';
}

export function collectRomAssetSymbols(
	assetList: ReadonlyArray<RomAsset>,
	defaultPayloadId: RomImageDomain,
): RomAssetSymbol[] {
	const symbols: RomAssetSymbol[] = [];
	const names = new Map<string, string>();
	for (let index = 0; index < assetList.length; index += 1) {
		const asset = assetList[index];
		if (assetIsLinked(asset) || (!asset.document && !asset.imgmeta && !assetIsPublicRomPayload(asset))) {
			continue;
		}
		const payloadId = asset.payload_id === undefined ? defaultPayloadId : asset.payload_id;
		const base = romAssetSymbolName(asset.type, asset.resid);
		// An image's payload is its collision data. The image address itself
		// belongs to a different section, assigned by the BLua linker.
		const name = asset.imgmeta ? 'collision_' + base : base;
		const previous = names.get(name);
		if (previous !== undefined) throw new Error(`ROM assets '${previous}' and '${asset.resid}' both export '${name}'.`);
		names.set(name, asset.resid);
		const start = asset.imgmeta ? asset.collision_bin_start : asset.start!;
		const end = asset.imgmeta ? asset.collision_bin_end! : asset.end!;
		symbols.push({
			name,
			geometryBytes: asset.geometryBytes,
			audio: asset.audiometa,
			score: asset.scoremeta,
			document: asset.document,
			image: asset.imgmeta,
			imageName: asset.imgmeta ? base : undefined,
			texture: asset.texturemeta,
			assetId: asset.resid,
			assetType: asset.type,
			payloadId,
			offset: start === undefined ? 0 : start,
			address: start === undefined ? 0 : romBaseByPayloadId[payloadId] + start,
			byteLength: start === undefined ? 0 : end - start,
		});
	}
	return symbols;
}

/** Each linked asset's export name, by kind and id. */
function linkedRomAssetNames(assetList: ReadonlyArray<RomAsset>): Map<string, string> {
	const names = new Map<string, string>();
	for (const asset of assetList) if (assetIsLinked(asset)) names.set(`${asset.type}:${asset.resid}`, romAssetSymbolName(asset.type, asset.resid));
	return names;
}

/** Each linked asset's export, its address bound by the link. */
function linkedRomAssetValues(linked: ReadonlyMap<string, string>, values: Map<string, number>): Map<string, number> {
	for (const name of linked.values()) values.set(name, 0);
	return values;
}

/** `linked` names the linked assets by kind and id: a document refers to one by its link value. */
export function buildRomAssetSymbolModuleSourceFromSymbols(symbols: ReadonlyArray<RomAssetSymbol>, linked: ReadonlyMap<string, string>): string {
	const lines = ['module<const>', 'local assets<const> = {'];
	let imageGeometryBytes = 0, shapeGeometryBytes = 0;
	for (const symbol of symbols) {
		if (symbol.document) continue;
		const name = symbol.name;
		if (symbol.geometryBytes !== undefined) {
			if (symbol.image) imageGeometryBytes = Math.max(imageGeometryBytes, symbol.geometryBytes);
			else shapeGeometryBytes = Math.max(shapeGeometryBytes, symbol.geometryBytes);
		}
		lines.push(`	${name}_addr = ${symbol.address},`, `	${name}_len = ${symbol.byteLength},`);
	}
	lines.push(`	image_geometry_bytes = ${imageGeometryBytes},`, `	shape_geometry_bytes = ${shapeGeometryBytes},`, '}');
	emitGxRecords(symbols, lines);
	emitRomDocuments(symbols, linked, lines);
	lines.push('return assets');
	return lines.join('\n');
}

export function buildRomAssetAddressLinkValuesFromSymbols(
	symbols: ReadonlyArray<RomAssetSymbol>,
): ReadonlyMap<string, number> {
	const values = new Map<string, number>();
	for (let index = 0; index < symbols.length; index += 1) {
		const symbol = symbols[index];
		if (!symbol.document) values.set(`${symbol.name}_addr`, symbol.address);
	}
	return values;
}

/** Before image layout, payload addresses in either domain may belong to the relocatable tail; linked assets always do. */
export function buildPossibleRomAssetAddressLinkExports(assetList: ReadonlyArray<RomAsset>, symbols: ReadonlyArray<RomAssetSymbol>): ReadonlySet<string> {
	const exports = new Set<string>();
	for (const symbol of symbols) if (!symbol.document) exports.add(`${symbol.name}_addr`);
	for (const asset of assetList) if (assetIsLinked(asset)) exports.add(romAssetSymbolName(asset.type, asset.resid));
	return exports;
}

export function buildRelocatableRomAssetSymbolModule(
	assetList: ReadonlyArray<RomAsset>,
	payloadId: RomImageDomain,
	imageOffset: number,
): RomAssetSymbolModule {
	const symbols = collectRomAssetSymbols(assetList, payloadId);
	const relocatedSymbols: RomAssetSymbol[] = [];
	for (let index = 0; index < symbols.length; index += 1) {
		const symbol = symbols[index];
		if (symbol.payloadId === payloadId
			&& symbol.offset >= imageOffset) {
			relocatedSymbols.push(symbol);
		}
	}
	const linked = linkedRomAssetNames(assetList);
	return {
		source: buildRomAssetSymbolModuleSourceFromSymbols(symbols, linked),
		linkValues: linkedRomAssetValues(linked, new Map(buildRomAssetAddressLinkValuesFromSymbols(relocatedSymbols))),
	};
}

/** The export descriptor is compile-time only. Escaping tables and typed
 * storage live in the BLua image; linked assets are bound by the link.
 * No module initializer runs in the guest. */
export function buildRomAssetSymbolModule(assetList: ReadonlyArray<RomAsset>, payloadId: RomImageDomain): RomAssetSymbolModule {
	const linked = linkedRomAssetNames(assetList);
	return { source: buildRomAssetSymbolModuleSourceFromSymbols(collectRomAssetSymbols(assetList, payloadId), linked), linkValues: linkedRomAssetValues(linked, new Map()) };
}

/** Every payload address of these assets, by export name: what converter relocations resolve against. */
export function buildRomAssetAddressLinkValues(assetList: ReadonlyArray<RomAsset>, payloadId: RomImageDomain): ReadonlyMap<string, number> {
	return buildRomAssetAddressLinkValuesFromSymbols(collectRomAssetSymbols(assetList, payloadId));
}
