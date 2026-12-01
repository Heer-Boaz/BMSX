import type { CartridgeCardMedia, CartridgeSocketMediaPair } from '../../machine/ts/machine/devices/cartridge/contracts';
import { parseCartridgePackage, type CartridgePackage } from '../../machine/ts/rompack/image';
import { relocateBlua32RomTypeReferences } from '../../machine/ts/rompack/blua32_type_relocation';

/** Decode immutable socket images at host construction, not in IDE features. */
export function cartridgeMediaFromImages(images: readonly [Uint8Array | null, Uint8Array | null]): CartridgeSocketMediaPair {
	const media: CartridgeSocketMediaPair = [null, null];
	for (let slot = 0; slot < images.length; slot += 1) {
		const bytes = images[slot];
		if (bytes !== null) media[slot] = cartridgeMediaFromPackage(parseCartridgePackage(bytes), slot as 0 | 1);
	}
	return media;
}

export function cartridgeMediaFromPackage(image: CartridgePackage, slot: 0 | 1): CartridgeCardMedia {
	let rom: Uint8Array | null = null;
	let ramByteCount: number | null = null;
	let mailboxPresent = false;
	for (let index = 0; index < image.manifest.hardware.length; index += 1) {
		const device = image.manifest.hardware[index]!;
		switch (device.type) {
		case 'rom':
			rom = relocateBlua32RomTypeReferences(image.bytes, slot);
			continue;
		case 'ram':
			ramByteCount = device.bytes;
			continue;
		case 'mailbox':
			mailboxPresent = true;
			continue;
		}
		const unhandledDevice: never = device;
		void unhandledDevice;
	}
	return { rom, ramByteCount, mailboxPresent };
}
