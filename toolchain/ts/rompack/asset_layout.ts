import { readLE32 } from '../../../machine/ts/common/endian';
import { GEO_COLLISION_OUTPUT_BYTES_OFFSET } from './collision_shape_codec';
import {
	CART_ROM_HEADER_SIZE,
	CART_ROM_WORD_ALIGNMENT,
} from '../../../machine/ts/spec/bmsx/rom_package';
import { type RomAsset } from './assets';
import { assetIsLinked } from './asset_symbols';

export type RomAssetPayloadRange = {
	start: number;
	end: number;
	buffer: Uint8Array;
};

export type RomAssetPayloadLayout = {
	entries: RomAsset[];
	ranges: RomAssetPayloadRange[];
	payloadEnd: number;
	nextOffset: number;
};

export function alignRomAssetOffset(offset: number): number {
	return (offset + CART_ROM_WORD_ALIGNMENT - 1) & ~(CART_ROM_WORD_ALIGNMENT - 1);
}

/** `linked`: a program links this ROM, so its linkable assets are data objects and get no payload here. */
export function layoutRomAssetPayloads(
	assetList: ReadonlyArray<RomAsset>,
	includeSources: boolean,
	linked: boolean,
	initialOffset = CART_ROM_HEADER_SIZE,
): RomAssetPayloadLayout {
	const entries: RomAsset[] = [];
	const ranges: RomAssetPayloadRange[] = [];
	let offset = initialOffset;
	let payloadEnd = 0;
	const appendPayload = (buffer: Uint8Array): RomAssetPayloadRange => {
		offset = alignRomAssetOffset(offset);
		const range = { start: offset, end: offset + buffer.length, buffer };
		offset = range.end;
		payloadEnd = range.end;
		ranges.push(range);
		return range;
	};
	for (let index = 0; index < assetList.length; index += 1) {
		const source = assetList[index];
		if (source.type === 'lua' && !includeSources) {
			continue;
		}
		const entry: RomAsset = {
			resid: source.resid,
			type: source.type,
		};
		if (source.id_token_lo !== undefined) entry.id_token_lo = source.id_token_lo;
		if (source.id_token_hi !== undefined) entry.id_token_hi = source.id_token_hi;
		if (source.op !== undefined) entry.op = source.op;
		if (source.source_path !== undefined) entry.source_path = source.source_path;
		if (source.normalized_source_path !== undefined) entry.normalized_source_path = source.normalized_source_path;
		if (source.update_timestamp !== undefined) entry.update_timestamp = source.update_timestamp;
		if (source.program_module !== undefined) entry.program_module = source.program_module;
		if (source.type === 'collision_shape') entry.geometryBytes = readLE32(source.buffer!, GEO_COLLISION_OUTPUT_BYTES_OFFSET);
		const collision = source.collision_bin_buffer;
		if (source.type === 'image' && collision) entry.geometryBytes = readLE32(collision, GEO_COLLISION_OUTPUT_BYTES_OFFSET);
		if (source.document) entry.document = source.document;
		if (source.imgmeta) entry.imgmeta = source.imgmeta;
		if (source.texturemeta) entry.texturemeta = source.texturemeta;
		if (source.scoremeta) entry.scoremeta = source.scoremeta;
		if (source.audiometa) entry.audiometa = source.audiometa;
		entries.push(entry);

		// Buffer presence owns the extent. Empty data retains start == end.
		// A linked asset carries its payload until the link places it.
		if (source.sourcemeta && includeSources) entry.sourcemeta = source.sourcemeta;
		if (source.type === 'lua') {
			entry.buffer = source.buffer;
		} else if (linked && assetIsLinked(source)) {
			entry.buffer = source.buffer;
			entry.collision_bin_buffer = collision;
			entry.model_texture_buffer = source.model_texture_buffer;
		} else {
			if (source.buffer !== undefined) {
				const range = appendPayload(source.buffer);
				entry.start = range.start;
				entry.end = range.end;
			}
			if (collision !== undefined) {
				const range = appendPayload(collision);
				entry.collision_bin_start = range.start;
				entry.collision_bin_end = range.end;
			}
			if (source.model_texture_buffer !== undefined) {
				const range = appendPayload(source.model_texture_buffer);
				entry.model_texture_start = range.start;
				entry.model_texture_end = range.end;
			}
		}
	}
	return {
		entries,
		ranges,
		payloadEnd,
		nextOffset: alignRomAssetOffset(offset),
	};
}
