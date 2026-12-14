import { emitGxRecords } from './gx_link';
import { hashAssetId, compareAssetTokens, type AssetToken } from '../../../machine/ts/rompack/tokens';
import { audioStreamIndices, type ImgMeta, type TextureMeta, type AudioMeta, type RomAsset } from './assets';
import type { RomImageDomain } from '../../../machine/ts/rompack/image';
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
	audio?: AudioMeta;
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

function assetIsPublicRomPayload(asset: RomAsset): asset is RomAsset & { start: number; end: number } {
	return asset.start !== undefined
		&& asset.type !== 'lua'
		&& asset.type !== 'code'
		&& asset.type !== 'romlabel';
}

export function collectRomAssetSymbols(
	assetList: ReadonlyArray<RomAsset>,
	defaultPayloadId: RomImageDomain,
): RomAssetSymbol[] {
	const symbols: RomAssetSymbol[] = [];
	const names = new Map<string, string>();
	for (let index = 0; index < assetList.length; index += 1) {
		const asset = assetList[index];
		if (!asset.imgmeta && !assetIsPublicRomPayload(asset)) {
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

export function buildRomAssetSymbolModuleSourceFromSymbols(symbols: ReadonlyArray<RomAssetSymbol>): string {
	const lines = ['module<const>', 'local assets<const> = {'];
	// A source relink sees TOC order, not scan order. Keep the same indices
	// as AEM cooking; event merge precedence follows the physical TOC.
	let imageGeometryBytes = 0, shapeGeometryBytes = 0;
	const audio = new Map<string, RomAssetSymbol>();
	const maps: Array<AssetToken & { name: string }> = [];
	for (const symbol of symbols) {
		const name = symbol.name;
		if (symbol.geometryBytes !== undefined) {
			if (symbol.image) imageGeometryBytes = Math.max(imageGeometryBytes, symbol.geometryBytes);
			else shapeGeometryBytes = Math.max(shapeGeometryBytes, symbol.geometryBytes);
		}
		lines.push(`	${name}_addr = ${symbol.address},`, `	${name}_len = ${symbol.byteLength},`);
		if (symbol.assetType === 'aem') maps.push({ ...hashAssetId(symbol.assetId), name });
		if (symbol.assetType === 'audio') audio.set(symbol.assetId, symbol);
	}
	lines.push(`	image_geometry_bytes = ${imageGeometryBytes},`, `	shape_geometry_bytes = ${shapeGeometryBytes},`, '}');
	emitGxRecords(symbols, lines);
	// References go through the exported table so the same link expression
	// patches both ordinary operands and words in these spans.
	if (maps.length) {
		const addresses = maps.sort(compareAssetTokens).map(m => `assets.${m.name}_addr`);
		lines.push(`rodata event_maps: word[] = { ${addresses.join(', ')} }`);
		if (audio.size) {
			const slots = { sfx: 0, music: 1, ui: 3 };
			lines.push('rodata streams: word[] = {');
			for (const id of audioStreamIndices(audio.keys()).keys()) {
				const symbol = audio.get(id)!;
				const meta = symbol.audio!;
				lines.push(`	assets.${symbol.name}_addr, assets.${symbol.name}_len, ${meta.priority}, ${slots[meta.audiotype]},`);
			}
			lines.push('}');
		}
	}
	lines.push(`assets.event_map_count = ${maps.length}`,
		`assets.event_maps = ${maps.length ? 'event_maps' : '0'}`,
		`assets.audio_streams = ${maps.length && audio.size ? 'streams' : '0'}`, 'return assets');
	return lines.join('\n');
}

export function buildRomAssetAddressLinkValuesFromSymbols(
	symbols: ReadonlyArray<RomAssetSymbol>,
): ReadonlyMap<string, number> {
	const values = new Map<string, number>();
	for (let index = 0; index < symbols.length; index += 1) {
		const symbol = symbols[index];
		values.set(`${symbol.name}_addr`, symbol.address);
	}
	return values;
}

/** Before image layout, payload addresses in either domain may belong to the relocatable tail. */
export function buildPossibleRomAssetAddressLinkExports(symbols: ReadonlyArray<RomAssetSymbol>): ReadonlySet<string> {
	const exports = new Set<string>();
	for (const symbol of symbols) exports.add(`${symbol.name}_addr`);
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
	return {
		source: buildRomAssetSymbolModuleSourceFromSymbols(symbols),
		linkValues: buildRomAssetAddressLinkValuesFromSymbols(relocatedSymbols),
	};
}

/*
	ROM asset-symbol module (the `bmsx/assets` const module ABI)

	- This is a generated build/link product, not a hand-written cartlib module. Every
		symbol is a per-asset ROM address/length resolved at pack/link time.
	- The generated module exports addresses and lengths by name. Ordered
		collections are raw linked spans, not runtime tables.
	- The compiler therefore treats `bmsx/assets` as a const module: the
		return table is a compile-time export descriptor, never a runtime table. Stable
		values and all payload lengths are folded normally; addresses in the current
		image's tail are relocated after executable layout in either ROM domain. The
		module emits no proto, global slots, `require` call or runtime table construction.
*/
export function buildRomAssetSymbolModuleSource(assetList: ReadonlyArray<RomAsset>): string {
	const symbols = collectRomAssetSymbols(assetList, 'cart');
	return buildRomAssetSymbolModuleSourceFromSymbols(symbols);
}
