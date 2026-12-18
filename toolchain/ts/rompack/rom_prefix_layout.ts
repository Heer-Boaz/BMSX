import { encodeBinary } from '../../../machine/ts/common/serializer/binencoder';
import { CART_ROM_HEADER_SIZE } from '../../../machine/ts/spec/bmsx/rom_package';
import { alignRomAssetOffset } from '../../../cartlib/tools/asset_entries';
import type { CartManifest } from '../../../machine/ts/rompack/manifest';

/** A cartridge's prefix: its manifest right after the header; the image, if any, follows. */
export type RomPrefixLayout = {
	manifest: CartManifest;
	manifestBytes: Uint8Array;
	manifestOffset: number;
	imageOffset: number;
};

export function layoutRomPrefix(manifest: CartManifest): RomPrefixLayout {
	const manifestBytes = encodeBinary(manifest);
	return { manifest, manifestBytes, manifestOffset: CART_ROM_HEADER_SIZE,
		imageOffset: alignRomAssetOffset(CART_ROM_HEADER_SIZE + manifestBytes.byteLength) };
}
