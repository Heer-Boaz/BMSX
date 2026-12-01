#pragma once

#include "machine/devices/cartridge/contracts.h"
#include "spec/bmsx/rom_package.h"

#include <span>

namespace bmsx::test {

inline CartridgeCardMedia mountedCartridge(std::span<const u8> bytes, ExecutionDomainId slot) {
	return {bytes, std::nullopt, false};
}

inline CartridgeSocketMediaPair cartridgeSlots() {
	return {};
}

inline CartridgeSocketMediaPair cartridgeSlots(std::span<const u8> slot0) {
	CartridgeSocketMediaPair media{};
	media[0] = mountedCartridge(slot0, 0);
	return media;
}

inline CartridgeSocketMediaPair cartridgeSlots(
	std::span<const u8> slot0,
	std::span<const u8> slot1
) {
	CartridgeSocketMediaPair media{};
	media[0] = mountedCartridge(slot0, 0);
	media[1] = mountedCartridge(slot1, 1);
	return media;
}

} // namespace bmsx::test
