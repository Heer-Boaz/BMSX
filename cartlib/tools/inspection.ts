import type { RomEntry, RomEntryRange } from 'bmsx-sdk/toolchain/ts/rompack/rom_inspection';
import type { RomAsset } from './assets';

/** A resource as a ROM entry: its data, a model's texture and an image's collision shape are its ranges. */
export type RomAssetEntry = RomEntry & { readonly asset: RomAsset };

export function romAssetEntry(asset: RomAsset): RomAssetEntry {
	const ranges: RomEntryRange[] = [];
	if (asset.op !== 'delete') {
		if (asset.start !== undefined) ranges.push({ kind: 'data', start: asset.start, end: asset.end });
		if (asset.model_texture_start !== undefined) ranges.push({ kind: 'model-texture', start: asset.model_texture_start, end: asset.model_texture_end });
		if (asset.collision_bin_start !== undefined) ranges.push({ kind: 'collision', start: asset.collision_bin_start, end: asset.collision_bin_end });
	}
	return { id: asset.resid, type: asset.type, path: asset.source_path, ranges, asset };
}
