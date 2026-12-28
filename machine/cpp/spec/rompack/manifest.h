#pragma once

#include "common/primitives.h"
#include "spec/rompack/format.h"

#include <cstddef>
#include <optional>
#include <span>
#include <string_view>

namespace bmsx {

struct CartManifest {
	// Borrows the package bytes.
	std::string_view title;
	// The pad buttons the cartridge uses, as bits of the pad-buttons word.
	u32 buttons = 0u;
	bool romPresent = false;
	std::optional<size_t> ramByteCount;
	bool mailboxPresent = false;
};

CartManifest decodeCartManifest(
	std::span<const u8> packageBytes,
	const CartRomHeader& header
);

} // namespace bmsx
