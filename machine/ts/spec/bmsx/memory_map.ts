export const ADDRESS_BITS = 32;

export const SYSTEM_ROM_BASE = 0x00000000;
export const SYSTEM_ROM_SIZE = 0x01000000; // 16 MB
// The BIOS BLua32 image follows the system ROM header at a fixed place: the
// machine strings and the system function table sit at spec addresses in it.
export const SYSTEM_BLUA32_IMAGE_OFFSET = 0x00000100;
export const SYSTEM_BLUA32_IMAGE_ADDRESS = SYSTEM_ROM_BASE + SYSTEM_BLUA32_IMAGE_OFFSET;

// Device registers and main RAM have independent bus selects.
export const IO_BASE = 0x08000000;
export const IO_WORD_SIZE = 4;
export const RAM_BASE = 0x0c000000;
export const MAIN_RAM_SIZE = 0x00400000;
// The CPU record port decodes only the installed RAM's aligned word address.
export const RAM_RECORD_WORD_MASK = MAIN_RAM_SIZE - 4;

export const CART_ROM_BASE = 0x10000000;
export const CART_ROM_SIZE = 0x20000000; // 512 MB address window
export const CART_ROM_END = CART_ROM_BASE + CART_ROM_SIZE;
export const CART_ROM_MAGIC_OFFSET = 0x00000000;
export const CART_ROM_MAGIC_ADDR = CART_ROM_BASE + CART_ROM_MAGIC_OFFSET;

export const CART_RAM_BASE = CART_ROM_END;
export const CART_RAM_SIZE = 0x00f00000; // 15 MB
export const CART_RAM_END = CART_RAM_BASE + CART_RAM_SIZE;
export const CART_MMIO_BASE = CART_RAM_BASE + CART_RAM_SIZE;
export const CART_MMIO_SIZE = 0x00100000; // 1 MB
export const CART_MMIO_END = CART_MMIO_BASE + CART_MMIO_SIZE;
export const CART_BUS_END = CART_MMIO_END;

// The language heap extends from the active image's page-rounded static end to
// the runtime management area at the top of installed RAM.
export const HEAP_PAGE_SIZE = 0x00001000; // 4 KB
export const RUNTIME_MANAGEMENT_SIZE = 0x00004000; // 16 KB
