#pragma once

#include "machine/cpu/cpu.h"
#include "machine/runtime/save_machine_state.h"

namespace bmsx {

class Runtime;

struct RuntimeMediaStorage {
	std::vector<u8> systemRom;
	std::array<std::optional<std::vector<u8>>, CARTRIDGE_SLOT_COUNT> cartridgeRoms;
};

struct RuntimeMediaBinding {
	std::span<const u8> systemRom;
	std::array<std::optional<std::span<const u8>>, CARTRIDGE_SLOT_COUNT> cartridgeRoms;
	// Captures borrow immutable mounted media; decoded external states own bytes.
	std::shared_ptr<const RuntimeMediaStorage> storage;
	std::array<std::shared_ptr<const std::vector<u8>>, CARTRIDGE_SLOT_COUNT> cartridgeOwners;
};

struct RuntimeCheckpointState {
	RuntimeMediaBinding media;
	RuntimeSaveMachineState machineState;
	CpuRuntimeState cpuState;
};

struct RuntimeSaveState : RuntimeCheckpointState {
	std::vector<u8> ram;
};

// Storage is consumed; callers reusing a capture transfer its ownership with a move.
RuntimeSaveState captureRuntimeSaveState(Runtime& runtime, RuntimeSaveState storage = {});
enum class RuntimeRestoreOrigin { ExternalLoad, HistorySeek };
void validateRuntimeMediaBinding(const Runtime& runtime, const RuntimeMediaBinding& media);
void applyRuntimeSaveState(Runtime& runtime, const RuntimeSaveState& state);
void captureRuntimeCheckpointState(Runtime& runtime, RuntimeCheckpointState& state);
// The caller has installed main RAM, and owns any retained history.
void applyRuntimeCheckpointState(Runtime& runtime, const RuntimeCheckpointState& state, RuntimeRestoreOrigin origin);

} // namespace bmsx
