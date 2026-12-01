import type { CartridgeSocketMediaPair } from '../../machine/ts/machine/devices/cartridge/contracts';
import { readLE32 } from '../../machine/ts/common/endian';
import { CART_ROM_HEADER_MAGIC_OFFSET, CART_ROM_HEADER_SIZE, CART_ROM_MAGIC } from '../../machine/ts/spec/bmsx/rom_package';
import { relocateBlua32RomTypeReferences } from '../../machine/ts/rompack/blua32_type_relocation';

// Hardware-only fixtures also use raw data cards. Executable packages take the
// same one-time mount relocation as the production host loaders.
function mounted(bytes: Uint8Array, slot: 0 | 1): Uint8Array {
	return bytes.length >= CART_ROM_HEADER_SIZE && readLE32(bytes, CART_ROM_HEADER_MAGIC_OFFSET) === CART_ROM_MAGIC
		? relocateBlua32RomTypeReferences(bytes, slot) : bytes;
}

export function cartridgeSlots(
	slot0Rom: Uint8Array | null = null,
	slot1Rom: Uint8Array | null = null,
): CartridgeSocketMediaPair {
	return [
		slot0Rom === null
			? null
			: { rom: mounted(slot0Rom, 0), ramByteCount: null, mailboxPresent: false },
		slot1Rom === null
			? null
			: { rom: mounted(slot1Rom, 1), ramByteCount: null, mailboxPresent: false },
	];
}
