import type { CartridgeCardMedia } from 'bmsx-machine/machine/devices/cartridge/contracts';

export function cartridgeCard(rom: Uint8Array | null): CartridgeCardMedia | null {
	return rom === null ? null : { rom, ramByteCount: null, mailboxPresent: false };
}
