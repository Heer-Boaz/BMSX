import { encodeBinary } from '../../../machine/ts/common/serializer/binencoder';
import {
	alignRomAssetOffset,
	layoutRomAssetPayloads,
	type RomAssetPayloadRange,
} from './asset_layout';
import type { RomAsset } from './assets';
import type { CartManifest } from '../../../machine/ts/rompack/manifest';
export type RomPrefixLayout = {
	entries: RomAsset[];
	ranges: RomAssetPayloadRange[];
	manifest: CartManifest | null;
	manifestOffset: number;
	manifestLength: number;
	payloadEnd: number;
	nextOffset: number;
};

export function layoutRomPrefix(
	assetList: ReadonlyArray<RomAsset>,
	includeSources: boolean,
	manifest: CartManifest | null,
	linked: boolean,
	initialOffset?: number,
): RomPrefixLayout {
	const assetLayout = layoutRomAssetPayloads(assetList, includeSources, linked, initialOffset);
	const ranges = assetLayout.ranges;
	let offset = assetLayout.nextOffset;
	let payloadEnd = assetLayout.payloadEnd;
	let manifestOffset = 0;
	let manifestLength = 0;
	if (manifest !== null) {
		manifestOffset = offset;
		const encodedManifest = encodeBinary(manifest);
		manifestLength = encodedManifest.byteLength;
		ranges.push({
			start: manifestOffset,
			end: manifestOffset + manifestLength,
			buffer: encodedManifest,
		});
		payloadEnd = manifestOffset + manifestLength;
		offset = alignRomAssetOffset(payloadEnd);
	}

	return {
		entries: assetLayout.entries,
		ranges,
		manifest,
		manifestOffset,
		manifestLength,
		payloadEnd,
		nextOffset: offset,
	};
}
