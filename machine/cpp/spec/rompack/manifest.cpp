#include "spec/rompack/manifest.h"

#include "common/endian.h"
#include "spec/bmsx/rom_package.h"

namespace bmsx {

CartManifest decodeCartManifest(
	std::span<const u8> packageBytes,
	const CartRomHeader& header
) {
	const u8* data = packageBytes.data() + header.manifestOffset;
	if (header.manifestLength < CART_MANIFEST_TITLE_OFFSET) {
		throw BMSX_RUNTIME_ERROR("Cartridge package has no manifest.");
	}
	const u32 devices = readLE32(data + CART_MANIFEST_DEVICES_OFFSET);
	const u32 ramByteCount = readLE32(data + CART_MANIFEST_RAM_BYTE_COUNT_OFFSET);
	return CartManifest{
		.title = std::string_view(
			reinterpret_cast<const char*>(data + CART_MANIFEST_TITLE_OFFSET),
			header.manifestLength - CART_MANIFEST_TITLE_OFFSET),
		.buttons = readLE32(data + CART_MANIFEST_BUTTONS_OFFSET),
		.romPresent = (devices & CART_MANIFEST_DEVICE_ROM) != 0u,
		.ramByteCount = ramByteCount == 0u ? std::nullopt : std::optional<size_t>(ramByteCount),
		.mailboxPresent = (devices & CART_MANIFEST_DEVICE_MAILBOX) != 0u,
	};
}

} // namespace bmsx
