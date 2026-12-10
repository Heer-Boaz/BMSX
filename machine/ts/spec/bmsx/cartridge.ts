export const CARTRIDGE_DMA_BURST_WORD_CAPACITY = 16;

export const CARTRIDGE_STATUS_PRESENT = 1 << 0;

// Reset validates the cart's execution image. IO_CART_FAULT holds the first
// failing check, in table order, and IO_CART_FAULT_ADDRESS the ROM address of
// the failing record. Both are 0 for a valid or absent cart.
export const CARTRIDGE_FAULT_NONE = 0;
export const CARTRIDGE_FAULT_IMAGE_HEADER = 1;
export const CARTRIDGE_FAULT_STRING_DIRECTORY = 2;
export const CARTRIDGE_FAULT_RAM_STRING_REFERENCE = 3;
export const CARTRIDGE_FAULT_GLOBAL_NAME = 4;
export const CARTRIDGE_FAULT_FUNCTION_DIRECTORY = 5;
export const CARTRIDGE_FAULT_CONSTANT = 6;
export const CARTRIDGE_FAULT_TEMPLATE = 7;

export const CARTRIDGE_MAILBOX_DATA_OFFSET = 0x00;
export const CARTRIDGE_MAILBOX_CONTROL_OFFSET = 0x04;
export const CARTRIDGE_MAILBOX_STATUS_OFFSET = 0x08;
export const CARTRIDGE_MAILBOX_IRQ_ACK_OFFSET = 0x0c;
export const CARTRIDGE_MAILBOX_CONTROL_IRQ_TRIGGER = 1 << 0;
export const CARTRIDGE_MAILBOX_CONTROL_DREQ_READ = 1 << 1;
export const CARTRIDGE_MAILBOX_CONTROL_DREQ_WRITE = 1 << 2;
export const CARTRIDGE_MAILBOX_STATUS_IRQ_PENDING = 1 << 0;
