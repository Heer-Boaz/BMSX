#pragma once
#include "machine/devices/input/contracts.h"

namespace bmsx {
struct InputControllerState {
	std::array<u32, INPUT_CONTROLLER_SNAPSHOT_WORD_COUNT> words{};
	bool supervisorRequestLineHigh = false;
	u32 outputPort = 0;
	u32 outputIntensityQ16 = 0;
	u32 outputDurationMs = 0;
};
} // namespace bmsx
