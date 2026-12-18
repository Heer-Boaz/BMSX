import { encodeBinary } from '../../../machine/ts/common/serializer/binencoder';
import { CART_ROM_HEADER_SIZE, CART_ROM_WORD_ALIGNMENT } from '../../../machine/ts/spec/bmsx/rom_package';
import type { CartManifest } from '../../../machine/ts/rompack/manifest';

/** A cartridge's prefix: its manifest right after the header; the image, if any, follows. */
/** A ROM offset rounded up to the ROM's word alignment. */
export function alignRomOffset(offset: number): number {
	return (offset + CART_ROM_WORD_ALIGNMENT - 1) & ~(CART_ROM_WORD_ALIGNMENT - 1);
}

export type RomPrefixLayout = {
	manifest: CartManifest;
	manifestBytes: Uint8Array;
	manifestOffset: number;
	imageOffset: number;
};

export function layoutRomPrefix(manifest: CartManifest): RomPrefixLayout {
	const manifestBytes = encodeBinary(manifest);
	return { manifest, manifestBytes, manifestOffset: CART_ROM_HEADER_SIZE,
		imageOffset: alignRomOffset(CART_ROM_HEADER_SIZE + manifestBytes.byteLength) };
}
