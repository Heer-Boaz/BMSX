import type { Blua32DiagnosticSourceMap } from '../../toolchain/ts/rompack/blua32_diagnostics';
import type { LinkedBlua32Image, LinkedCartBlua32Image, LinkedSystemBlua32Image } from '../../toolchain/ts/rompack/blua32_linker';
import { replaceRomImage } from '../../toolchain/ts/rompack/rom_image_replace';
import type { RomAsset } from './assets';
import type { AssetId } from './asset_entry';
import { romBuildEntries } from './loader';
import type { PackedRomSourceLayer, RomSourceLayer } from './source';

/** Lua sources a relink changes: by asset id, and the ones the ROM did not have. */
export type RomLuaSourceChanges = {
	replacements: ReadonlyMap<AssetId, RomAsset>;
	additions: ReadonlyArray<RomAsset>;
};

/** An installed ROM's Lua sources as a relink takes them: the installed ones with the changes applied. */
export function readRomLuaSources(layer: RomSourceLayer, changes?: RomLuaSourceChanges): RomAsset[] {
	const sources: RomAsset[] = [];
	for (const entry of layer.index.entries) if (entry.type === 'lua') sources.push(changes?.replacements.get(entry.resid) ?? entry);
	if (changes !== undefined) sources.push(...changes.additions);
	return sources;
}

export function buildBlua32Tail(layer: RomSourceLayer<'system'>, linked: LinkedSystemBlua32Image,
	diagnosticSources: Blua32DiagnosticSourceMap | null, changes?: RomLuaSourceChanges): PackedRomSourceLayer<'system'>;
export function buildBlua32Tail(layer: RomSourceLayer<'cart'>, linked: LinkedCartBlua32Image,
	diagnosticSources: Blua32DiagnosticSourceMap | null, changes?: RomLuaSourceChanges): PackedRomSourceLayer<'cart'>;
/** The ROM with its image replaced by a relink, and its entries where that link placed them. */
export function buildBlua32Tail(layer: RomSourceLayer, linked: LinkedBlua32Image,
	diagnosticSources: Blua32DiagnosticSourceMap | null, changes?: RomLuaSourceChanges): PackedRomSourceLayer {
	const bytes = replaceRomImage(layer.bytes, layer.id, linked, diagnosticSources);
	return { id: layer.id, bytes, index: { ...layer.index, symbols: linked.symbols,
		entries: romBuildEntries(bytes, layer.id, readRomLuaSources(layer, changes), layer.index.resources, linked.dataSymbols) } };
}
