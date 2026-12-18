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
import { finalizePackedRomAssets, type RomAsset } from './assets';
import type { AssetId, AssetType } from './asset_entry';
import {
	alignRomAssetOffset,
	layoutRomAssetPayloads,
	type RomAssetPayloadLayout,
} from './asset_layout';
import type { PackedRomSourceLayer, RomSourceLayer } from './source';
import { CART_ROM_BASE, CART_ROM_SIZE, SYSTEM_ROM_BASE, SYSTEM_ROM_SIZE } from '../../../machine/ts/spec/bmsx/memory_map';
import { assetIsLinked, placeLinkedRomAssets } from './asset_symbols';
import { writeCartRomHeader } from './header_encode';
import { assertSystemBlua32ImageFits } from './system';

export type RomAssetEdit = readonly [
	type: AssetType,
	id: AssetId,
	payload: Uint8Array,
];

export type Blua32PublicAssetChanges = {
	assetEdits?: ReadonlyArray<RomAssetEdit>;
	assetAdditions?: ReadonlyArray<RomAsset>;
	assetReplacements?: ReadonlyMap<AssetType, ReadonlyMap<AssetId, RomAsset>>;
};

export function layoutBlua32PublicAssets(
	layer: RomSourceLayer,
	imageByteCount: number,
	changes?: Blua32PublicAssetChanges,
): RomAssetPayloadLayout {
	const header = parseCartHeader(layer.bytes);
	const imageOffset = header.blua32ImageOffset;
	const assetEdits = changes?.assetEdits;
	const assetAdditions = changes?.assetAdditions;
	const entries: RomAsset[] = [];
	const relocatedSources: RomAsset[] = [];
	const relocatedEntryIndices: number[] = [];
	const tailOffset = alignRomAssetOffset(imageOffset + imageByteCount);
	let editedAssetCount = 0;
	for (let index = 0; index < layer.index.entries.length; index += 1) {
		const entry = layer.index.entries[index];
		if (entry.resid === BLUA32_IMAGE_ID
			|| entry.resid === BLUA32_DIAGNOSTICS_IMAGE_ID) {
			continue;
		}
		let assetEdit: RomAssetEdit | undefined;
		if (assetEdits !== undefined) {
			for (let editIndex = 0; editIndex < assetEdits.length; editIndex += 1) {
				const candidate = assetEdits[editIndex];
				if (entry.type === candidate[0] && entry.resid === candidate[1]) {
					assetEdit = candidate;
					break;
				}
			}
		}
		if (assetIsLinked(entry)) {
			entries.push(entry);
			continue;
		}
		const isEdited = assetEdit !== undefined;
		const replacement = changes?.assetReplacements?.get(entry.type)?.get(entry.resid);
		const movePayloads = isEdited || replacement !== undefined
			|| (
				(entry.start != null && entry.start >= imageOffset)
				|| (entry.model_texture_start != null && entry.model_texture_start >= imageOffset)
				|| (entry.collision_bin_start != null && entry.collision_bin_start >= imageOffset)
			);
		if (!movePayloads) {
			entries.push({ ...entry });
			continue;
		}
		const source: RomAsset = replacement === undefined ? {
			...entry,
			buffer: entry.type === 'lua' ? entry.buffer : entry.start == null
				? undefined
				: layer.bytes.subarray(entry.start, entry.end!),
			model_texture_buffer: entry.model_texture_start == null
				? undefined
				: layer.bytes.subarray(entry.model_texture_start, entry.model_texture_end!),
			collision_bin_buffer: entry.collision_bin_start == null
				? undefined
				: layer.bytes.subarray(entry.collision_bin_start, entry.collision_bin_end!),
		} : { ...replacement };
		if (isEdited) {
			source.buffer = assetEdit[2];
			editedAssetCount += 1;
		}
		relocatedEntryIndices.push(entries.length);
		relocatedSources.push(source);
		entries.push(entry);
	}
	if (assetAdditions) {
		for (let index = 0; index < assetAdditions.length; index += 1) {
			relocatedEntryIndices.push(entries.length);
			relocatedSources.push(assetAdditions[index]);
			entries.push(assetAdditions[index]);
		}
	}
	const layout = layoutRomAssetPayloads(relocatedSources, true, tailOffset);
	for (let index = 0; index < layout.entries.length; index += 1) {
		const entryIndex = relocatedEntryIndices[index];
		entries[entryIndex] = layout.entries[index];
	}
	if (assetEdits !== undefined && editedAssetCount !== assetEdits.length) {
		for (let editIndex = 0; editIndex < assetEdits.length; editIndex += 1) {
			const assetEdit = assetEdits[editIndex];
			let present = false;
			for (let entryIndex = 0; entryIndex < layer.index.entries.length; entryIndex += 1) {
				const entry = layer.index.entries[entryIndex];
				if (entry.type === assetEdit[0] && entry.resid === assetEdit[1]) {
					present = true;
					break;
				}
			}
			if (!present) {
				throw new Error(`${assetEdit[0]} asset '${assetEdit[1]}' is not present in the ROM.`);
			}
		}
	}
	return {
		entries,
		ranges: layout.ranges,
		payloadEnd: layout.payloadEnd,
		nextOffset: layout.nextOffset,
	};
}

/** The layer's linked assets with their payloads, for the converters that rebuild their data objects. */
export function linkedRomAssets(layer: RomSourceLayer): RomAsset[] {
	const assets: RomAsset[] = [];
	for (const entry of layer.index.entries) if (assetIsLinked(entry)) assets.push({ ...entry, buffer: layer.bytes.subarray(entry.start!, entry.end!) });
	return assets;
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
	const publicAssets = layoutBlua32PublicAssets(
		layer,
		linked.bytes.byteLength,
		changes,
	);
	const entries: RomAsset[] = publicAssets.entries;
	placeLinkedRomAssets(entries, linked.dataSymbols, layer.id === 'system' ? SYSTEM_ROM_BASE : CART_ROM_BASE);
	entries.push({ resid: BLUA32_IMAGE_ID, type: 'code', start: imageOffset, end: imageEnd });
	let payloadByteCount = Math.max(imageEnd, publicAssets.payloadEnd);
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
	for (let index = 0; index < publicAssets.ranges.length; index += 1) {
		const range = publicAssets.ranges[index];
		payload.set(range.buffer, range.start);
	}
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
	// Layout emits domain-independent packed entries; this producer publishes
	// a source layer whose entries address these ROM bytes directly.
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
