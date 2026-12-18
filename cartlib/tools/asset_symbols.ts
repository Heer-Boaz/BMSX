import { emitRomDocuments } from './rom_data';
import { type RomAsset } from './assets';
import type { LinkedDataSymbol } from '../../toolchain/ts/rompack/blua32_linker';

/** The module cartlib's build writes for a cart's assets, and the path a program requires. */
export const CART_ASSETS_MODULE_PATH = 'cart_assets';
export const CART_ASSETS_SOURCE_PATH = `${CART_ASSETS_MODULE_PATH}.lua`;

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

/** Bytes the build only places: bins, raw data, collision shapes and models. A document is a Lua value instead. */
export function assetIsRawPayload(asset: RomAsset): boolean {
	switch (asset.type) {
		case 'bin': case 'collision_shape': case 'model': return true;
		case 'data': return asset.document === undefined;
		default: return false;
	}
}

/** The data object symbol of a linked asset's payload. */
export function romAssetPayloadSymbolName(type: string, id: string): string {
	return `${romAssetSymbolName(type, id)}.payload`;
}

/** The data object symbol of an image's collision data. */
export function romImageCollisionSymbolName(id: string): string {
	return `${romAssetSymbolName('image', id)}.collision`;
}

/** The data object symbol of a model's source images, kept for tooling. */
export function romModelImagesSymbolName(id: string): string {
	return `${romAssetSymbolName('model', id)}.images`;
}

/** Index entries given the payload extents where the link placed them; the payloads they carried stay in the image.
 * Lua source keeps its text; a document is a Lua value and has no extent. */
export function placeLinkedRomAssets(entries: RomAsset[], linkerMap: readonly LinkedDataSymbol[], romBase: number): void {
	const dataSymbols = new Map<string, LinkedDataSymbol>();
	for (const symbol of linkerMap) dataSymbols.set(symbol.name, symbol);
	const extent = (name: string): { start: number; end: number } | undefined => {
		const symbol = dataSymbols.get(name);
		if (symbol === undefined) return undefined;
		const start = symbol.address - romBase;
		return { start, end: start + symbol.byteCount };
	};
	for (let index = 0; index < entries.length; index += 1) {
		if (entries[index].type === 'lua' || entries[index].document !== undefined) continue;
		const { buffer: _payload, collision_bin_buffer: _collision, model_texture_buffer: _images, ...entry } = entries[index];
		switch (entry.type) {
			case 'image': {
				const collision = extent(romImageCollisionSymbolName(entry.resid));
				entries[index] = collision === undefined ? entry : { ...entry, collision_bin_start: collision.start, collision_bin_end: collision.end };
				break;
			}
			case 'audio': case 'texture':
				entries[index] = { ...entry, ...extent(romAssetPayloadSymbolName(entry.type, entry.resid))! };
				break;
			default: {
				const placed: RomAsset = { ...entry, ...extent(romAssetSymbolName(entry.type, entry.resid))! };
				const images = entry.type === 'model' ? extent(romModelImagesSymbolName(entry.resid)) : undefined;
				if (images !== undefined) {
					placed.model_texture_start = images.start;
					placed.model_texture_end = images.end;
				}
				entries[index] = placed;
			}
		}
	}
}

/** The export descriptor is compile-time only. Escaping tables and typed
 * storage live in the BLua image; every asset but a document is a link value
 * the link binds to its data object symbol. No module initializer runs in the guest. */
/** The module that names a ROM's assets: each linked asset is an extern, the address the link gives its symbol. */
export function buildRomAssetSymbolModule(assetList: ReadonlyArray<RomAsset>): string {
	const externs = ['module<const>'];
	const lines = ['local assets<const> = {'];
	const linked = new Map<string, string>();
	const owners = new Map<string, string>();
	let imageGeometryBytes = 0, shapeGeometryBytes = 0;
	for (const asset of assetList) {
		if (asset.type === 'lua') continue;
		const name = romAssetSymbolName(asset.type, asset.resid);
		const previous = owners.get(name);
		if (previous !== undefined) throw new Error(`ROM assets '${previous}' and '${asset.resid}' both export '${name}'.`);
		owners.set(name, asset.resid);
		if (asset.document !== undefined) continue;
		linked.set(`${asset.type}:${asset.resid}`, name);
		externs.push(`local ${name}<extern>`);
		lines.push(`	${name} = ${name},`);
		if (asset.geometryBytes !== undefined) {
			if (asset.type === 'image') imageGeometryBytes = Math.max(imageGeometryBytes, asset.geometryBytes);
			else shapeGeometryBytes = Math.max(shapeGeometryBytes, asset.geometryBytes);
		}
		// A bin's length is known before the link places it.
		if (asset.type === 'bin') lines.push(`	${name}_len = ${asset.buffer!.byteLength},`);
	}
	lines.push(`	image_geometry_bytes = ${imageGeometryBytes},`, `	shape_geometry_bytes = ${shapeGeometryBytes},`, '}');
	emitRomDocuments(assetList, linked, lines);
	lines.push('return assets');
	return externs.concat(lines).join('\n');
}
