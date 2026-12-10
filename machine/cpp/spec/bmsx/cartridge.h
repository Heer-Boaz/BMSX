#pragma once

#include "common/primitives.h"

namespace bmsx {

constexpr u32 CARTRIDGE_DMA_BURST_WORD_CAPACITY = 16u;

constexpr u32 CARTRIDGE_STATUS_PRESENT = 1u << 0u;

// Reset validates the cart's execution image. IO_CART_FAULT holds the first
// failing check, in table order, and IO_CART_FAULT_ADDRESS the ROM address of
// the failing record. Both are 0 for a valid or absent cart.
constexpr u32 CARTRIDGE_FAULT_NONE = 0u;
constexpr u32 CARTRIDGE_FAULT_IMAGE_HEADER = 1u;
constexpr u32 CARTRIDGE_FAULT_STRING_DIRECTORY = 2u;
constexpr u32 CARTRIDGE_FAULT_RAM_STRING_REFERENCE = 3u;
constexpr u32 CARTRIDGE_FAULT_GLOBAL_NAME = 4u;
constexpr u32 CARTRIDGE_FAULT_FUNCTION_DIRECTORY = 5u;
constexpr u32 CARTRIDGE_FAULT_CONSTANT = 6u;
constexpr u32 CARTRIDGE_FAULT_TEMPLATE = 7u;

constexpr u32 CARTRIDGE_MAILBOX_DATA_OFFSET = 0x00u;
constexpr u32 CARTRIDGE_MAILBOX_CONTROL_OFFSET = 0x04u;
constexpr u32 CARTRIDGE_MAILBOX_STATUS_OFFSET = 0x08u;
constexpr u32 CARTRIDGE_MAILBOX_IRQ_ACK_OFFSET = 0x0cu;
constexpr u32 CARTRIDGE_MAILBOX_CONTROL_IRQ_TRIGGER = 1u << 0u;
constexpr u32 CARTRIDGE_MAILBOX_CONTROL_DREQ_READ = 1u << 1u;
constexpr u32 CARTRIDGE_MAILBOX_CONTROL_DREQ_WRITE = 1u << 2u;
constexpr u32 CARTRIDGE_MAILBOX_STATUS_IRQ_PENDING = 1u << 0u;

} // namespace bmsx
