#include "machine/runtime/history/archive.h"
#include "common/history/pages.h"
#include "machine/runtime/runtime.h"
#include "spec/audio/apu.h"

namespace bmsx {

CheckpointArchive::CheckpointArchive(Runtime& runtime, const HistoryOptions& options)
	: ram(runtime.machine.memory.ramData()), mainRam(runtime.machine.memory.ramByteCount()), samples(APU_SAMPLE_RAM_BYTES) {
	const size_t cartBytes = runtime.machine.cartridgeController.ramByteCount();
	if (cartBytes) cartridge.emplace(cartBytes);
	const size_t videoBytes = runtime.machine.gxGpu.readVramSnapshotBytes().size();
	if (!options.residentVideo) video.bytes.resize(videoBytes);
	const size_t bytes = mainRam.size() + video.bytes.size() + samples.size() + cartBytes;
	const size_t residentBytes = options.residentVideo ? videoBytes : 0;
	capacity = history_capacity(options.bankBudget - bytes, options.checkpointCapacity, bytes, residentBytes);
	const size_t poolBytes = options.bankBudget - bytes - capacity * residentBytes;
	storage.reset(new u8[poolBytes]);
	pages = reinterpret_cast<HistoryPages*>(storage.get());
	history_init(pages, poolBytes, capacity, bytes);

	// Overlap both halves of RAM with the frontend's ordered VRAM copy.
	// The scheduler already copies sample RAM as part of the device state.
	cpuPrefix = ((mainRam.size() - samples.size()) / 2u) & ~size_t{63};
	worker = std::thread(&CheckpointArchive::workerMain, this);
}

CheckpointArchive::~CheckpointArchive() {
	wait();
	dispatch(Work::Stop);
	worker.join();
}

void CheckpointArchive::dispatch(Work task) {
	{
		std::lock_guard lock(mutex);
		work.store(task, std::memory_order_release);
	}
	signal.notify_one();
}

void CheckpointArchive::wait() {
	if (!busy()) return;
	std::unique_lock lock(mutex);
	signal.wait(lock, [&] { return !busy(); });
}

void CheckpointArchive::workerMain() {
	std::unique_lock lock(mutex);
	for (;;) {
		signal.wait(lock, [&] { return busy(); });
		const auto task = work.load(std::memory_order_relaxed);
		if (task == Work::Stop) return;
		lock.unlock();
		if (task == Work::Freeze) {
			copyMemoryImage(mainRam.data() + cpuPrefix, ram + cpuPrefix, mainRam.size() - cpuPrefix);
		} else {
			size_t offset = 0;
			auto transfer = [&](std::vector<u8>& bank) {
				if (task == Work::Store) history_store(pages, offset, bank.data(), bank.size());
				else history_load(pages, video.slot, offset, bank.data(), bank.size());
				offset += bank.size();
			};
			transfer(mainRam);
			transfer(video.bytes);
			transfer(samples);
			if (cartridge) transfer(*cartridge);
		}
		lock.lock();
		work.store(Work::Idle, std::memory_order_release);
		signal.notify_one();
	}
}

size_t CheckpointArchive::reserve(size_t slot, size_t retained) {
	wait();
	video.slot = slot;
	dispatch(Work::Freeze);
	return history_reserve(pages, slot, retained);
}

// Lend the device snapshot its backing banks only while capturing/applying.
// The retained state contains the device registers and FIFOs.
void CheckpointArchive::exchangeDeviceBanks(RuntimeCheckpointState& state) {
	auto& machine = state.machineState.machine;
	samples.swap(machine.audio.sampleRam);
	if (cartridge && !machine.cartridge.card) machine.cartridge.card.emplace();
	if (machine.cartridge.card) cartridge.swap(machine.cartridge.card->ram);
}

void CheckpointArchive::captureCpu(Runtime& runtime, RuntimeCheckpointState& state) {
	exchangeDeviceBanks(state);
	captureRuntimeCheckpointState(runtime, state);
	exchangeDeviceBanks(state);
	copyMemoryImage(mainRam.data(), ram, cpuPrefix);
	wait();
}

void CheckpointArchive::submit() {
	dispatch(Work::Store);
}

const VideoMemoryImage* CheckpointArchive::restore(Runtime& runtime, RuntimeCheckpointState& state, size_t slot, HistoryRead read) {
	// Keep the last presentation and the live machine intact during a load.
	// New UI input can replace the target before the worker finishes.
	if (read == HistoryRead::Poll) {
		if (busy()) return nullptr;
	} else wait();
	if (video.slot != slot) {
		video.slot = slot;
		dispatch(Work::Load);
		if (read == HistoryRead::Poll) return nullptr;
		wait();
	}
	copyMemoryImage(runtime.machine.memory.ramData(), mainRam.data(), mainRam.size());
	exchangeDeviceBanks(state);
	applyRuntimeCheckpointState(runtime, state, RuntimeRestoreOrigin::HistorySeek);
	exchangeDeviceBanks(state);
	return &video;
}

} // namespace bmsx
