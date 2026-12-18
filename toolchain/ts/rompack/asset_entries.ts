import { readLE32 } from '../../../machine/ts/common/endian';
import { GEO_COLLISION_OUTPUT_BYTES_OFFSET } from './collision_shape_codec';
import { CART_ROM_WORD_ALIGNMENT } from '../../../machine/ts/spec/bmsx/rom_package';
import { type RomAsset } from './assets';

export function alignRomAssetOffset(offset: number): number {
	return (offset + CART_ROM_WORD_ALIGNMENT - 1) & ~(CART_ROM_WORD_ALIGNMENT - 1);
}

/** The build's index entries: each asset's identity and metadata, with the payloads its converter
 * turns into a data object until the link places them (placeLinkedRomAssets). Lua source keeps its
 * text, and only in a ROM that includes sources. */
export function buildRomAssetEntries(assetList: ReadonlyArray<RomAsset>, includeSources: boolean): RomAsset[] {
	const entries: RomAsset[] = [];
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
		if (source.sourcemeta && includeSources) entry.sourcemeta = source.sourcemeta;
		entry.buffer = source.buffer;
		entry.collision_bin_buffer = collision;
		entry.model_texture_buffer = source.model_texture_buffer;
		entries.push(entry);
	}
	return entries;
}
