#include "machine/runtime/save_state.h"

#include "machine/runtime/save_machine_state.h"
#include "machine/runtime/runtime.h"

#include <cstring>
#include <stdexcept>

namespace bmsx {

void requirePublishedRuntimeState(const Runtime& runtime) {
	runtime.machine.cpu.requirePublishedState();
	if (runtime.machine.scheduler.isCpuSliceActive()) throw std::runtime_error("Runtime state requires a published CPU slice boundary.");
}

RuntimeSaveState captureRuntimeSaveState(Runtime& runtime, RuntimeSaveState storage) {
	captureRuntimeCheckpointState(runtime, storage);
	auto& memory = runtime.machine.memory;
	storage.ram.assign(memory.ramData(), memory.ramData() + memory.ramByteCount());
	const auto vram = runtime.machine.gxGpu.readVramSnapshotBytes();
	storage.vram.assign(vram.begin(), vram.end());
	return storage;
}

void captureRuntimeCheckpointState(Runtime& runtime, RuntimeCheckpointState& storage) {
	requirePublishedRuntimeState(runtime);
	storage.machineState = captureRuntimeSaveMachineState(runtime, std::move(storage.machineState));
	storage.cpuState = runtime.machine.cpu.captureRuntimeState(std::move(storage.cpuState.completionValues));
	storage.pendingEntryCall = runtime.m_pendingCall == Runtime::PendingCall::Entry;
}

void applyRuntimeSaveState(Runtime& runtime, const RuntimeSaveState& state) {
	requirePublishedRuntimeState(runtime);
	runtime.history.stop();
	std::memcpy(runtime.machine.memory.ramData(), state.ram.data(), state.ram.size());
	applyRuntimeCheckpointState(runtime, state, RuntimeRestoreOrigin::ExternalLoad);
	runtime.machine.gxGpu.replaceVramSnapshotBytes(state.vram);
}

void applyRuntimeCheckpointState(Runtime& runtime, const RuntimeCheckpointState& state, RuntimeRestoreOrigin origin) {
	requirePublishedRuntimeState(runtime);
	applyRuntimeSaveMachineState(runtime, state.machineState);
	runtime.machine.cpu.restoreRuntimeState(state.cpuState);
	// The CPU's restored GP0 write wait is observable only after CPU restore.
	runtime.machine.gxGpu.synchronizeDmaRequest();
	runtime.m_pendingCall = state.pendingEntryCall ? Runtime::PendingCall::Entry : Runtime::PendingCall::None;
	if (runtime.onStateRestored) runtime.onStateRestored(origin);
}

} // namespace bmsx
