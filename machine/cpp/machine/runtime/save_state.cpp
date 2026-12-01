#include "machine/runtime/save_state.h"

#include "machine/runtime/save_machine_state.h"
#include "machine/runtime/runtime.h"

#include <cstring>
#include <algorithm>

namespace bmsx {
namespace {
bool equalImage(std::span<const u8> left, std::span<const u8> right) {
	return left.size() == right.size() && (left.data() == right.data() || std::equal(left.begin(), left.end(), right.begin()));
}
void applyCheckedCheckpoint(Runtime& runtime, const RuntimeCheckpointState& state, RuntimeRestoreOrigin origin) {
	applyRuntimeSaveMachineState(runtime, state.machineState);
	runtime.machine.cpu.restoreRuntimeState(state.cpuState);
	runtime.machine.gxGpu.dependencyStateChanged();
	if (runtime.onStateRestored) runtime.onStateRestored(origin);
}
} // namespace

void validateRuntimeMediaBinding(const Runtime& runtime, const RuntimeMediaBinding& media) {
	const auto& system = runtime.machine.memory.systemRomStorage();
	if (!equalImage({system.data(), system.size()}, media.systemRom))
		throw BMSX_RUNTIME_ERROR("Save-state System image differs from the mounted immutable image.");
	for (u32 slot = 0; slot < CARTRIDGE_SLOT_COUNT; ++slot) {
		const auto* current = runtime.machine.cartridgeController.romStorage(slot);
		const auto& saved = media.cartridgeRoms[slot];
		if ((current != nullptr) != saved.has_value() || (current != nullptr && !equalImage({current->data(), current->size()}, *saved)))
			throw BMSX_RUNTIME_ERROR("Save-state cartridge image differs from its mounted socket.");
	}
}


RuntimeSaveState captureRuntimeSaveState(Runtime& runtime, RuntimeSaveState storage) {
	captureRuntimeCheckpointState(runtime, storage);
	auto& memory = runtime.machine.memory;
	storage.ram.assign(memory.ramData(), memory.ramData() + memory.ramByteCount());
	return storage;
}

void captureRuntimeCheckpointState(Runtime& runtime, RuntimeCheckpointState& storage) {
	storage.media.storage.reset();
	const auto& system = runtime.machine.memory.systemRomStorage();
	storage.media.systemRom = {system.data(), system.size()};
	for (u32 slot = 0; slot < CARTRIDGE_SLOT_COUNT; ++slot) {
		const auto* rom = runtime.machine.cartridgeController.romStorage(slot);
		storage.media.cartridgeOwners[slot] = runtime.machine.cartridgeController.romStorageOwner(slot);
		if (rom == nullptr) storage.media.cartridgeRoms[slot].reset();
		else storage.media.cartridgeRoms[slot] = std::span<const u8>{rom->data(), rom->size()};
	}
	storage.machineState = captureRuntimeSaveMachineState(runtime, std::move(storage.machineState));
	storage.cpuState = runtime.machine.cpu.captureRuntimeState();
}

void applyRuntimeSaveState(Runtime& runtime, const RuntimeSaveState& state) {
	validateRuntimeMediaBinding(runtime, state.media);
	runtime.history.stop();
	std::memcpy(runtime.machine.memory.ramData(), state.ram.data(), state.ram.size());
	applyCheckedCheckpoint(runtime, state, RuntimeRestoreOrigin::ExternalLoad);
}

void applyRuntimeCheckpointState(Runtime& runtime, const RuntimeCheckpointState& state, RuntimeRestoreOrigin origin) {
	validateRuntimeMediaBinding(runtime, state.media);
	applyCheckedCheckpoint(runtime, state, origin);
}

} // namespace bmsx
