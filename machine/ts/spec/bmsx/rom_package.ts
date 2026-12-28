export const CART_ROM_MAGIC = 0x58534d42;
export const CART_ROM_HEADER_SIZE = 56;
export const CART_ROM_WORD_ALIGNMENT = 4;
export const CART_PACKAGE_MAX_BYTE_COUNT = 0xffffffff;

export const CART_ROM_HEADER_MAGIC_OFFSET = 0;
export const CART_ROM_HEADER_SIZE_OFFSET = 4;
export const CART_ROM_HEADER_MANIFEST_OFFSET = 8;
export const CART_ROM_HEADER_MANIFEST_LENGTH_OFFSET = 12;
export const CART_ROM_HEADER_DATA_OFFSET = 24;
export const CART_ROM_HEADER_DATA_LENGTH_OFFSET = 28;
export const CART_ROM_HEADER_BLUA32_DIAGNOSTIC_DIRECTORY_OFFSET = 52;

// The manifest the header points at: these words, then the title in printable ASCII up to the
// manifest's end. The buttons are bits of the pad-buttons word; a card without RAM has 0 bytes of it.
export const CART_MANIFEST_BUTTONS_OFFSET = 0;
export const CART_MANIFEST_DEVICES_OFFSET = 4;
export const CART_MANIFEST_RAM_BYTE_COUNT_OFFSET = 8;
export const CART_MANIFEST_TITLE_OFFSET = 12;
export const CART_MANIFEST_DEVICE_ROM = 1 << 0;
export const CART_MANIFEST_DEVICE_MAILBOX = 1 << 1;
