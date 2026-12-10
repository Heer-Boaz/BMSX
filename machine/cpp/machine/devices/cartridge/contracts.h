#pragma once

#include "common/primitives.h"
#include "spec/bmsx/cartridge.h"

#include <optional>
#include <span>
#include <vector>

namespace bmsx {

struct CartridgeCardMedia {
	std::optional<std::span<const u8>> rom;
	std::optional<size_t> ramByteCount;
	bool mailboxPresent = false;
};

struct CartridgeMailboxState {
	u32 dataWord = 0u;
	u32 controlWord = 0u;
	bool irqPending = false;
};

struct CartridgeCardState {
	std::optional<std::vector<u8>> ram;
	std::optional<CartridgeMailboxState> mailbox;
};

struct CartridgeControllerState {
	std::optional<CartridgeCardState> card;
	u32 imageFault = 0;
	u32 imageFaultAddress = 0;
};

} // namespace bmsx
