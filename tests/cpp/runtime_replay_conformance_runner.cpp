#include "machine/memory/guest_space.h"
#include "cartridge_media.h"
#include "machine/runtime/runtime.h"
#include "machine/runtime/save_state/codec.h"
#include "render/backend/backend.h"
#include "spec/rompack/image.h"
#include "spec/bmsx/io.h"
#include "spec/bmsx/model.h"
#include "spec/bmsx/memory_map.h"

#include "support/runtime_replay_observation.h"

#include <array>
#include <fstream>
#include <iostream>
#include <map>
#include <stdexcept>

namespace {

class ReplayInput final : public bmsx::InputControllerInputSource {
public:
	bmsx::i64 tick = 0;
	bool rejectLiveInput = false;
	bool branched = false;
	void sampleInputControllerSnapshot(bmsx::InputControllerSnapshot& snapshot, bmsx::InputControllerSampleContext) override {
		if (rejectLiveInput) throw std::runtime_error("replay sampled live input");
		snapshot.pads[0].buttons = branched ? 2u : tick % 6 < 3 ? 1u : 1u << 14;
	}
	bool supervisorRequestLineHigh() const override {
		if (rejectLiveInput) throw std::runtime_error("replay read the live supervisor line");
		return false;
	}
	void applyInputControllerVibrationEffect(bmsx::i32, bmsx::f64, bmsx::f64) override {
		if (rejectLiveInput) throw std::runtime_error("replay repeated host vibration");
	}
};

using bmsx::test::ReplayObservation;
using bmsx::test::observeReplay;

std::ostream& operator<<(std::ostream& output, const ReplayObservation& probe) {
	return output << "{\"cycles\":" << probe.cycles << ",\"tick\":" << probe.tick
		<< ",\"domain\":" << probe.domain << ",\"background\":" << probe.background
		<< ",\"buttons\":" << probe.buttons
		<< ",\"sampleSequence\":" << probe.sampleSequence << ",\"voices\":" << probe.voices << '}';
}

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

} // namespace

int main(int argc, char** argv) {
	try {
		require(argc == 4, "Usage: bmsx_runtime_replay_conformance_runner SYSTEM_ROM CART_ROM OUTPUT_JSON");
		bmsx::GuestSpace space;
		const auto bios = space.mapRom(bmsx::SYSTEM_ROM_BASE, argv[1]);
		const auto cartFile = space.mapRom(bmsx::CART_ROM_BASE, argv[2]);
		const auto system = bmsx::parseSystemRomImage(bios.data(), bios.size());
		const auto cart = bmsx::parseCartridgePackage(cartFile.data(), cartFile.size());
		ReplayInput input;
		bmsx::Runtime runtime({{std::move(space), system.bytes, bmsx::cartridgeMediaFromPackage(cart)},
			bmsx::PSX_MACHINE_SPEC}, input);
		auto& gpu = runtime.machine.gxGpu;
		bmsx::SoftwareBackend backend(bmsx::PSX_MACHINE_SPEC.gxGpuVramBytes);
		constexpr double hostDeltas[] = {1.25, 8.5, 16.75};
		const auto checkpoint = [&]() {
			backend.prepareGxGpuVramCapture(gpu, bmsx::GxGpuVramCapture::Checkpoint);
			backend.captureGxGpuVramCheckpoint(runtime.history.beginCapture());
			runtime.history.captureCpu();
			runtime.history.finishCapture();
		};
		const auto tick = [&](bool paced = false) {
			input.tick = runtime.frameScheduler.lastTickSequence;
			bool completed = false;
			for (int attempt = 0; (!completed || gpu.backendServicePending()) && attempt < 32; ++attempt) {
				if (gpu.backendServicePending()) {
					if (gpu.backendCommandDrainPending()) backend.executeGxGpuCommandDrain(gpu);
					else backend.executeGxGpuReadback(gpu);
				}
				if (!completed) {
					completed = paced
						? runtime.frameScheduler.runScheduledToNextLogicalTick(runtime, hostDeltas[attempt % 3])
						: runtime.frameScheduler.runToNextLogicalTick(runtime);
				}
			}
			require(completed, "machine must reach its next PCRTC tick");
			backend.executeGxGpuCommandDrain(gpu);
			gpu.retirePresentedCommands();
			runtime.machine.audioController.synchronizeOutput().clear();
			require(runtime.machine.memory.readIoU32(bmsx::IO_SYS_SUPERVISOR_FAULT_SEQUENCE) == 0u, "guest fault");
			if (runtime.history.checkpointPending) checkpoint();
		};
		const auto capture = [&](bmsx::RuntimeSaveState storage = {}) {
			backend.prepareGxGpuVramCapture(gpu, bmsx::GxGpuVramCapture::Snapshot);
			return bmsx::captureRuntimeSaveState(runtime, std::move(storage));
		};
		runtime.boot();
		for (int frame = 0; frame < 125 && observeReplay(runtime).voices != 1u << 4; ++frame) tick();
		const auto booted = observeReplay(runtime);
		require(booted.domain == 0 && booted.voices == (1u << 4), "fixture has started the APU voice");
		bool pendingLookup = false;
		bmsx::ThreadRecord::forEachFrame(runtime.machine.cpu.memory(), runtime.machine.cpu.rootThread()->address,
			[&](const bmsx::FrameCursor& frame) { pendingLookup |= (frame.flags() & bmsx::FRAME_IMPLICIT_RESULT) != 0u; });
		require(pendingLookup, "the checkpoint includes a suspended implicit table read");
		const auto anchor = capture();
		const auto payload = bmsx::encodeRuntimeSaveState(anchor);
		for (int frame = 0; frame < 6; ++frame) tick();
		const auto forward = observeReplay(runtime);
		require(forward.background != booted.background, "guest produced a different scanout");
		require(forward.sampleSequence > booted.sampleSequence, "fixture advances the audio clock");
		bmsx::applyRuntimeSaveState(runtime, anchor);
		for (int frame = 0; frame < 6; ++frame) tick();
		require(observeReplay(runtime) == forward, "in-memory restore repeats visible machine behavior");
		bmsx::applyRuntimeSaveState(runtime, bmsx::decodeRuntimeSaveState(
			payload, runtime.machine.memory.ramByteCount(), gpu.readVramSnapshotBytes().size()));
		for (int frame = 0; frame < 6; ++frame) tick();
		require(observeReplay(runtime) == forward, "serialized restore repeats the same behavior");

		auto& history = runtime.history;
		history.start({3, 12, runtime.timing.cycleBudgetPerFrame * 4, 80u << 20, false});
		checkpoint();
		const auto initialCycles = history.earliestCycles();
		std::map<int, ReplayObservation> references;
		for (int index = 1; index <= 22; ++index) {
			tick(true);
			if (index == 16 || index == 19 || index == 22) references.emplace(index, observeReplay(runtime));
		}
		require(history.checkpointCount() == 3 && history.earliestCycles() > initialCycles, "checkpoint ring wraps");
		require(history.inputJournal.endSequence > static_cast<bmsx::i64>(history.inputJournal.capacity()), "input ring wraps");
		const auto retainedEnd = history.latestCycles();
		input.rejectLiveInput = true;
		constexpr std::array seeks{std::pair{22, false}, std::pair{16, false}, std::pair{22, true}, std::pair{19, false}};
		std::array<ReplayObservation, seeks.size()> replay;
		for (size_t sample = 0; sample < seeks.size(); ++sample) {
			const auto [index, playback] = seeks[sample];
			const auto& expected = references.at(index);
			if (playback) history.beginPlayback();
			else backend.restoreGxGpuVramCheckpoint(*history.beginSeek(expected.cycles, bmsx::HistoryRead::Wait));
			for (int step = 0; history.mode == bmsx::HistoryMode::Replaying && step < 1000; ++step) {
				if (playback) history.advancePlayback(1000.0 / 60);
				else require(history.advanceSeek(16384) != bmsx::HistorySeekResult::Stopped, "recorded replay must progress");
				while (gpu.backendServicePending()) {
					if (gpu.backendCommandDrainPending()) backend.executeGxGpuCommandDrain(gpu);
					else backend.executeGxGpuReadback(gpu);
				}
				backend.executeGxGpuCommandDrain(gpu);
				gpu.retirePresentedCommands();
				runtime.machine.audioController.synchronizeOutput().clear();
			}
			require(history.mode == bmsx::HistoryMode::Reviewing, "seek reaches its target");
			require(history.latestCycles() == retainedEnd, "seek retains the recorded future");
			replay[sample] = observeReplay(runtime);
			require(replay[sample] == expected, "history reproduces recorded input and output");
		}
		const auto reviewCycles = runtime.machine.scheduler.nowCycles();
		runtime.frameScheduler.run(runtime, 80.0);
		require(runtime.machine.scheduler.nowCycles() == reviewCycles, "review does not advance on host time");
		history.input.applyInputControllerVibrationEffect(0, 10, 1);
		history.resumeRecording();
		require(history.inputJournal.endSequence == 19 && history.latestCycles() == reviewCycles, "live takeover truncates future input");
		checkpoint();
		input.rejectLiveInput = false;
		input.branched = true;
		for (int index = 0; index < 3; ++index) tick();
		const auto branch = observeReplay(runtime);
		require(history.inputJournal.endSequence == 22 && branch.buttons == 2, "branch records the new live input");
		require(branch.background != references.at(22).background, "new input changes the guest scanout");
		std::ofstream output;
		output.exceptions(std::ios::failbit | std::ios::badbit);
		output.open(argv[3]);
		output << "{\"booted\":" << booted << ",\"forward\":" << forward << ",\"replay\":[";
		for (size_t i = 0; i < replay.size(); ++i) {
			if (i != 0) output << ',';
			output << replay[i];
		}
		output << "],\"branch\":" << branch << "}\n";
		output.close();
		bmsx::applyRuntimeSaveState(runtime, capture());
		require(history.mode == bmsx::HistoryMode::Disabled, "external load ends history");

		// Wrap the ring twice. Seek in both directions across shared pages
		// and then branch into slots formerly owned by the abandoned future.
		history.start({32, 128, runtime.timing.cpuHz * 4, 80u << 20, false});
		checkpoint();
		std::map<int, bmsx::RuntimeSaveState> retained;
		for (int index = 1; index <= 69; ++index) {
			tick();
			runtime.machine.memory.writeU8(bmsx::CART_RAM_BASE + runtime.machine.cartridgeController.ramByteCount() - 1, index);
			checkpoint();
			if (index == 38 || index == 48 || index == 55 || index == 64 || index == 69) retained.emplace(index, capture());
		}
		require(history.checkpointCount() == 32, "page sharing keeps all 32 checkpoints");
		require(history.earliestCycles() == retained.at(38).machineState.schedulerNowCycles, "input and archive wrap together");
		const auto abandoned = history.recordingCheckpoint();
		const auto verify = [&](const bmsx::RuntimeSaveState& expected) {
			backend.restoreGxGpuVramCheckpoint(*history.beginSeek(expected.machineState.schedulerNowCycles, bmsx::HistoryRead::Wait));
			const auto actual = capture();
			require(actual.machineState.schedulerNowCycles == expected.machineState.schedulerNowCycles, "seek hits exact recorded boundary");
			require(actual.ram == expected.ram, "main RAM matches the archived checkpoint");
			require(actual.vram == expected.vram, "VRAM belongs to the same checkpoint");
			require(actual.machineState.machine.audio.sampleRam == expected.machineState.machine.audio.sampleRam,
				"sample RAM belongs to the same checkpoint");
			require(actual.machineState.machine.cartridge.card->ram == expected.machineState.machine.cartridge.card->ram,
				"cartridge RAM includes the final partial page");
		};
		// The first request needs a different bank. Do not publish a partial
		// machine while it loads; another seek may immediately supersede it.
		const auto* pending = history.beginSeek(history.earliestCycles(), bmsx::HistoryRead::Poll);
		require(!pending && history.mode == bmsx::HistoryMode::Recording
			&& runtime.machine.scheduler.currentNowCycles() == retained.at(69).machineState.schedulerNowCycles,
			"pending load leaves live execution untouched");
		for (int index : {55, 38, 69, 48, 64, 55}) verify(retained.at(index));
		history.resumeRecording();
		checkpoint();
		require(!history.canSeekFrom(abandoned, retained.at(69).machineState.schedulerNowCycles), "branch discards the old future");
		for (int index = 0; index < 17; ++index) { tick(); checkpoint(); }
		const auto newEnd = capture();
		verify(retained.at(48));
		verify(newEnd);

		// Keep changing every byte in both device banks. They fill the
		// page pool before the checkpoint slots run out.
		history.stop();
		history.start({32, 128, runtime.timing.cpuHz * 4, 54u << 20, false});
		checkpoint();
		retained.clear();
		bmsx::u32 random = 17;
		const auto noise = [&](std::vector<bmsx::u8>& bank) {
			for (auto& byte : bank) {
				random = random * 1664525u + 1013904223u;
				byte = static_cast<bmsx::u8>(random >> 24);
			}
		};
		for (int index = 0; index < 15; ++index) {
			tick();
			auto& expected = retained[index];
			expected = capture();
			noise(expected.vram);
			auto& audio = expected.machineState.machine.audio;
			noise(audio.sampleRam);
			gpu.replaceVramSnapshotBytes(expected.vram);
			runtime.machine.audioController.restoreState(audio, runtime.machine.scheduler.currentNowCycles());
			checkpoint();
		}
		require(history.checkpointCount() >= 2 && history.checkpointCount() < 16, "byte pressure expires old checkpoints");
		for (size_t i = 0; i < history.checkpointCount(); ++i)
			verify(retained.at(static_cast<int>(15 - history.checkpointCount() + i)));
		history.stop();

		// The cart leaves most sample RAM untouched. Exercise every byte of
		// both device banks through multiple wraps of the same three slots.
		std::array<bmsx::RuntimeSaveState, 3> banks;
		history.start({banks.size(), 64, runtime.timing.cycleBudgetPerFrame * 16, 80u << 20, false});
		checkpoint();
		for (size_t round = 1; round <= 8; ++round) {
			tick();
			auto& expected = banks[round % banks.size()];
			expected = capture(std::move(expected));
			auto& audio = expected.machineState.machine.audio;
			for (size_t i = 0; i < audio.sampleRam.size(); ++i)
				audio.sampleRam[i] = static_cast<bmsx::u8>(round * 29 + i * 31 + (i >> 12));
			for (size_t i = 0; i < expected.vram.size(); ++i)
				expected.vram[i] = static_cast<bmsx::u8>(round * 131 + i * 47 + (i >> 7));
			gpu.replaceVramSnapshotBytes(expected.vram);
			runtime.machine.audioController.restoreState(audio, runtime.machine.scheduler.currentNowCycles());
			checkpoint();
		}
		tick(); // Publish the input boundary after the last checkpoint.
		bmsx::RuntimeSaveState restored;
		for (size_t slot : {2u, 0u, 1u, 2u}) {
			const auto& expected = banks[slot];
			backend.restoreGxGpuVramCheckpoint(*history.beginSeek(expected.machineState.schedulerNowCycles, bmsx::HistoryRead::Wait));
			restored = capture(std::move(restored));
			require(restored.ram == expected.ram, "checkpoint restores all main RAM");
			require(restored.vram == expected.vram, "checkpoint restores all VRAM");
			require(restored.machineState.machine.audio.sampleRam == expected.machineState.machine.audio.sampleRam,
				"checkpoint restores all sample RAM");
		}
		std::cout << "RUNTIME-REPLAY:PASS\n";
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
