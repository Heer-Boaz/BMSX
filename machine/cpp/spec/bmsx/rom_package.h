#pragma once

#include "common/primitives.h"

#include <cstddef>

namespace bmsx {

constexpr u32 CART_ROM_MAGIC = 0x58534d42u;
constexpr size_t CART_ROM_HEADER_SIZE = 56u;
constexpr size_t CART_ROM_WORD_ALIGNMENT = 4u;
constexpr u32 CART_PACKAGE_MAX_BYTE_COUNT = 0xffffffffu;

constexpr size_t CART_ROM_HEADER_MAGIC_OFFSET = 0u;
constexpr size_t CART_ROM_HEADER_SIZE_OFFSET = 4u;
constexpr size_t CART_ROM_HEADER_MANIFEST_OFFSET = 8u;
constexpr size_t CART_ROM_HEADER_MANIFEST_LENGTH_OFFSET = 12u;
constexpr size_t CART_ROM_HEADER_DATA_OFFSET = 24u;
constexpr size_t CART_ROM_HEADER_DATA_LENGTH_OFFSET = 28u;
constexpr size_t CART_ROM_HEADER_BLUA32_DIAGNOSTIC_DIRECTORY_OFFSET = 52u;

// The manifest the header points at: these words, then the title in printable ASCII up to the
// manifest's end. The buttons are bits of the pad-buttons word; a card without RAM has 0 bytes of it.
constexpr size_t CART_MANIFEST_BUTTONS_OFFSET = 0u;
constexpr size_t CART_MANIFEST_DEVICES_OFFSET = 4u;
constexpr size_t CART_MANIFEST_RAM_BYTE_COUNT_OFFSET = 8u;
constexpr size_t CART_MANIFEST_TITLE_OFFSET = 12u;
constexpr u32 CART_MANIFEST_DEVICE_ROM = 1u << 0u;
constexpr u32 CART_MANIFEST_DEVICE_MAILBOX = 1u << 1u;

} // namespace bmsx
