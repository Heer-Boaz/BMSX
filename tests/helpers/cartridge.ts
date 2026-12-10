import type { CartridgeCardMedia } from '../../machine/ts/machine/devices/cartridge/contracts';

export function cartridgeCard(rom: Uint8Array | null): CartridgeCardMedia | null {
	return rom === null ? null : { rom, ramByteCount: null, mailboxPresent: false };
}
