import type { CartridgeCardMedia } from 'bmsx-machine/machine/devices/cartridge/contracts';
import { parseCartridgePackage, type CartridgePackage } from 'bmsx-spec/rompack/image';

/** Decode the immutable socket image at host construction, not in IDE features. */
export function cartridgeMediaFromImage(bytes: Uint8Array | null): CartridgeCardMedia | null {
	return bytes === null ? null : cartridgeMediaFromPackage(parseCartridgePackage(bytes));
}

export function cartridgeMediaFromPackage({ bytes, manifest }: CartridgePackage): CartridgeCardMedia {
	return { rom: manifest.romPresent ? bytes : null, ramByteCount: manifest.ramByteCount, mailboxPresent: manifest.mailboxPresent };
}
