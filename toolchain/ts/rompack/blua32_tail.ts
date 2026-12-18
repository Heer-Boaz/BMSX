import { BLUA32_IMAGE_ID } from './blua32_image';
import {
	BLUA32_DIAGNOSTICS_IMAGE_ID,
	encodeBlua32DiagnosticDirectory,
	type Blua32DiagnosticSourceMap,
} from './blua32_diagnostics';
import type {
	LinkedBlua32Image,
	LinkedCartBlua32Image,
	LinkedSystemBlua32Image,
} from './blua32_linker';
import { CART_ROM_HEADER_SIZE } from '../../../machine/ts/spec/bmsx/rom_package';
import {
	parseCartHeader,
} from '../../../machine/ts/rompack/format';
import { finalizePackedRomAssets, type RomAsset } from '../../../cartlib/tools/assets';
import type { AssetId, AssetType } from '../../../cartlib/tools/asset_entry';
import { alignRomAssetOffset } from '../../../cartlib/tools/asset_entries';
import type { PackedRomSourceLayer, RomSourceLayer } from './source';
import { CART_ROM_BASE, CART_ROM_SIZE, SYSTEM_ROM_BASE, SYSTEM_ROM_SIZE } from '../../../machine/ts/spec/bmsx/memory_map';
import { placeLinkedRomAssets } from '../../../cartlib/tools/asset_symbols';
import { writeCartRomHeader } from './header_encode';
import { assertSystemBlua32ImageFits } from './system';

export type Blua32PublicAssetChanges = {
	assetAdditions?: ReadonlyArray<RomAsset>;
	assetReplacements?: ReadonlyMap<AssetType, ReadonlyMap<AssetId, RomAsset>>;
};

/** An installed ROM's assets as a relink takes them: each entry with the payloads its data object is
 * built from, read from the installed image, and Lua source as the changes give it. */
export function readBlua32PublicAssets(
	layer: RomSourceLayer,
	changes?: Blua32PublicAssetChanges,
): RomAsset[] {
	const entries: RomAsset[] = [];
	const range = (start: number | undefined, end: number | undefined): Uint8Array | undefined =>
		start === undefined ? undefined : layer.bytes.subarray(start, end!);
	for (const entry of layer.index.entries) {
		if (entry.resid === BLUA32_IMAGE_ID || entry.resid === BLUA32_DIAGNOSTICS_IMAGE_ID) continue;
		const replacement = changes?.assetReplacements?.get(entry.type)?.get(entry.resid);
		if (replacement !== undefined) { entries.push(replacement); continue; }
		if (entry.type === 'lua' || entry.document !== undefined) { entries.push(entry); continue; }
		const { start: _start, end: _end, collision_bin_start: _collisionStart, collision_bin_end: _collisionEnd,
			model_texture_start: _imagesStart, model_texture_end: _imagesEnd, ...identity } = entry;
		entries.push({ ...identity, buffer: range(entry.start, entry.end),
			collision_bin_buffer: range(entry.collision_bin_start, entry.collision_bin_end),
			model_texture_buffer: range(entry.model_texture_start, entry.model_texture_end) });
	}
	if (changes?.assetAdditions) entries.push(...changes.assetAdditions);
	return entries;
}

export function buildBlua32Tail(
	layer: RomSourceLayer<'system'>,
	linked: LinkedSystemBlua32Image,
	diagnosticSources: Blua32DiagnosticSourceMap | null,
	changes?: Blua32PublicAssetChanges,
): PackedRomSourceLayer<'system'>;
export function buildBlua32Tail(
	layer: RomSourceLayer<'cart'>,
	linked: LinkedCartBlua32Image,
	diagnosticSources: Blua32DiagnosticSourceMap | null,
	changes?: Blua32PublicAssetChanges,
): PackedRomSourceLayer<'cart'>;
/** The ROM with its image replaced: the header and manifest stay, the new image follows them with the
 * data objects it links, and the index places the assets where this link put them. */
export function buildBlua32Tail(
	layer: RomSourceLayer,
	linked: LinkedBlua32Image,
	diagnosticSources: Blua32DiagnosticSourceMap | null,
	changes?: Blua32PublicAssetChanges,
): PackedRomSourceLayer {
	const header = parseCartHeader(layer.bytes);
	const imageOffset = header.blua32ImageOffset;
	const imageEnd = imageOffset + linked.bytes.byteLength;
	if (layer.id === 'system') {
		assertSystemBlua32ImageFits(imageEnd);
	}
	const entries = readBlua32PublicAssets(layer, changes);
	placeLinkedRomAssets(entries, linked.dataSymbols, layer.id === 'system' ? SYSTEM_ROM_BASE : CART_ROM_BASE);
	entries.push({ resid: BLUA32_IMAGE_ID, type: 'code', start: imageOffset, end: imageEnd });
	let payloadByteCount = imageEnd;
	let diagnosticDirectoryOffset = 0;
	let diagnostics: Uint8Array | undefined;
	if (diagnosticSources) {
		diagnosticDirectoryOffset = alignRomAssetOffset(payloadByteCount);
		diagnostics = encodeBlua32DiagnosticDirectory({
			image: linked.layout, symbols: linked.symbols, sources: diagnosticSources,
		});
		payloadByteCount = diagnosticDirectoryOffset + diagnostics.byteLength;
		entries.push({ resid: BLUA32_DIAGNOSTICS_IMAGE_ID, type: 'code', start: diagnosticDirectoryOffset, end: payloadByteCount });
	}
	finalizePackedRomAssets(entries);
	const romCapacity = layer.id === 'system' ? SYSTEM_ROM_SIZE : CART_ROM_SIZE;
	if (payloadByteCount > romCapacity) {
		throw new Error(`ROM payload exceeds the ${romCapacity}-byte ${layer.id} ROM window.`);
	}

	const payload = new Uint8Array(payloadByteCount);
	payload.set(layer.bytes.subarray(0, imageOffset));
	payload.set(linked.bytes, imageOffset);
	if (diagnostics) payload.set(diagnostics, diagnosticDirectoryOffset);
	writeCartRomHeader(payload, {
		...header,
		headerSize: CART_ROM_HEADER_SIZE,
		dataLength: payloadByteCount - header.dataOffset,
		blua32ImageByteCount: linked.bytes.byteLength,
		blua32StartupFunctionAddress: linked.startupFunctionAddress,
		blua32IrqFunctionAddress: linked.irqFunctionAddress,
		blua32ExceptionFunctionAddress: linked.exceptionFunctionAddress,
		blua32DiagnosticDirectoryOffset: diagnosticDirectoryOffset,
	});
	// The entries address these ROM bytes directly.
	for (const entry of entries) entry.payload_id = layer.id;
	return {
		id: layer.id,
		index: {
			...layer.index,
			symbols: linked.symbols,
			entries,
		},
		bytes: payload,
	};
}
