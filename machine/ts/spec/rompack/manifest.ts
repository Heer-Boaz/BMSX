import { byteStringFromBytes } from 'bmsx-common/byte_string';
import { readLE32 } from 'bmsx-common/endian';
import {
	CART_MANIFEST_BUTTONS_OFFSET,
	CART_MANIFEST_DEVICES_OFFSET,
	CART_MANIFEST_DEVICE_MAILBOX,
	CART_MANIFEST_DEVICE_ROM,
	CART_MANIFEST_RAM_BYTE_COUNT_OFFSET,
	CART_MANIFEST_TITLE_OFFSET,
} from '../bmsx/rom_package';
import type { CartRomHeader } from './format';

export type CartManifest = {
	title: string;
	/** The pad buttons the cartridge uses, as bits of the pad-buttons word. */
	buttons: number;
	romPresent: boolean;
	ramByteCount: number | null;
	mailboxPresent: boolean;
};

export function decodeCartManifest(packageBytes: Uint8Array, header: CartRomHeader): CartManifest {
	const offset = header.manifestOffset;
	if (header.manifestLength < CART_MANIFEST_TITLE_OFFSET) {
		throw new Error('Cartridge package has no manifest.');
	}
	const devices = readLE32(packageBytes, offset + CART_MANIFEST_DEVICES_OFFSET);
	const ramByteCount = readLE32(packageBytes, offset + CART_MANIFEST_RAM_BYTE_COUNT_OFFSET);
	return {
		title: byteStringFromBytes(packageBytes, offset + CART_MANIFEST_TITLE_OFFSET, header.manifestLength - CART_MANIFEST_TITLE_OFFSET),
		buttons: readLE32(packageBytes, offset + CART_MANIFEST_BUTTONS_OFFSET),
		romPresent: (devices & CART_MANIFEST_DEVICE_ROM) !== 0,
		ramByteCount: ramByteCount === 0 ? null : ramByteCount,
		mailboxPresent: (devices & CART_MANIFEST_DEVICE_MAILBOX) !== 0,
	};
}
