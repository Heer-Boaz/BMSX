import type { CartridgeCardMedia } from '../../machine/ts/machine/devices/cartridge/contracts';
import { parseCartridgePackage, type CartridgePackage } from '../../machine/ts/rompack/image';

/** Decode the immutable socket image at host construction, not in IDE features. */
export function cartridgeMediaFromImage(bytes: Uint8Array | null): CartridgeCardMedia | null {
	return bytes === null ? null : cartridgeMediaFromPackage(parseCartridgePackage(bytes));
}

export function cartridgeMediaFromPackage(image: CartridgePackage): CartridgeCardMedia {
	let rom: Uint8Array | null = null;
	let ramByteCount: number | null = null;
	let mailboxPresent = false;
	for (let index = 0; index < image.manifest.hardware.length; index += 1) {
		const device = image.manifest.hardware[index]!;
		switch (device.type) {
		case 'rom':
			rom = image.bytes;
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
