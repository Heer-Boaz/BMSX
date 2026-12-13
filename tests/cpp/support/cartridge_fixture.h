#pragma once

#include "machine/devices/cartridge/contracts.h"

#include <span>

namespace bmsx::test {

inline CartridgeCardMedia cartridge(std::span<const u8> rom) {
	return CartridgeCardMedia{
		rom,
		std::nullopt,
		false,
	};
}

} // namespace bmsx::test
