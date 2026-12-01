#include "common/mmap_file.h"
#include "cartridge_media.h"
#include "presentation_state.h"
#include "machine/runtime/runtime.h"
#include "machine/runtime/save_state/codec.h"
#include "render/backend/backend.h"
#include "render/backend/pass/library.h"
#include "render/video_presenter.h"
#include "rompack/image.h"
#include "spec/bmsx/io.h"
#include "spec/bmsx/model.h"
#include <fstream>
#include <iostream>

namespace {
using namespace bmsx;
class RecordedInput final : public InputControllerInputSource {
public:
	InputControllerSnapshot current;
	void sampleInputControllerSnapshot(InputControllerSnapshot& snapshot, InputControllerSampleContext) override { snapshot = current; }
	bool supervisorRequestLineHigh() const override { return false; }
	void applyInputControllerVibrationEffect(i32, f64, f64) override {}
};

class OffscreenOutput final : public VideoOutput {
public:
	OffscreenOutput() : VideoOutput(320, 240) {}
	void setDisplaySize(i32, i32, i32 width, i32 height) override {
		visibleViewportBounds = {0, 0, static_cast<f32>(width), static_cast<f32>(height), 0};
	}
};

}

int main(int argc, char** argv) {
	using namespace bmsx;
	if (argc != 5) {
		std::cerr << "Usage: cart_play_runner BIOS CART INPUT_WORDS OUTPUT_STATE\n";
		return 2;
	}
	MmapFile systemFile, cartFile, inputFile;
	if (!systemFile.open(argv[1]) || !cartFile.open(argv[2]) || !inputFile.open(argv[3])) return 2;
	const auto system = parseSystemRomImage(systemFile.data(), systemFile.size());
	const auto cart = parseCartridgePackage(cartFile.data(), cartFile.size());
	const std::span<const u32> words(reinterpret_cast<const u32*>(inputFile.data()), inputFile.size() / sizeof(u32));
	if (inputFile.size() % (sizeof(u32) * INPUT_CONTROLLER_SNAPSHOT_WORD_COUNT)) return 2;
	RecordedInput input;
	Runtime runtime({system.bytes, {cartridgeMediaFromPackage(cart, 0), std::nullopt}, PSX_MACHINE_SPEC}, input);
	OffscreenOutput output;
	auto backend = std::make_unique<SoftwareBackend>(320, 240, PSX_MACHINE_SPEC.gxGpuVramBytes);
	backend->resizePresentationTarget(320, 240);
	VideoPresenter presenter(output, std::move(backend), 320, 240);
	presenter.installRenderPipeline(std::make_unique<RenderPassLibrary>(&presenter.backend(), &presenter));
	presenter.initializeDefaultTextures();
	presenter.crt_postprocessing_enabled = false;
	RenderPresentationState presentation;
	runtime.boot();
	const double delta = runtime.timing.frameDurationMs;
	auto& scheduler = runtime.frameScheduler;
	auto& gpu = runtime.machine.gxGpu;
	for (size_t offset = 0; offset < words.size(); offset += INPUT_CONTROLLER_SNAPSHOT_WORD_COUNT) {
		const auto frame = offset / INPUT_CONTROLLER_SNAPSHOT_WORD_COUNT;
		loadInputControllerSnapshotWords(input.current, words, offset);
		presentation.beginHostFrame();
		const auto tick = scheduler.lastTickSequence;
		scheduler.run(runtime, delta);
		while (gpu.backendServicePending()) {
			if (gpu.backendCommandDrainPending()) presenter.backend().executeGxGpuCommandDrain(gpu);
			else presenter.backend().executeGxGpuReadback(gpu);
			scheduler.synchronizeBackendService(runtime);
			scheduler.run(runtime, 0);
		}
		presentation.syncAfterRuntimeUpdate(runtime, tick);
		presentation.render(presenter, runtime, frame * delta / 1000, delta / 1000, false);
		runtime.machine.audioController.synchronizeOutput().clear();
		auto& memory = runtime.machine.memory;
		if (memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_SEQUENCE)) {
			std::cerr << "frame=" << frame << std::hex << " cause=" << memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_CAUSE)
				<< " epc=" << memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_EPC)
				<< " address=" << memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_BAD_ADDRESS) << '\n';
			return 1;
		}
	}
	const auto state = encodeRuntimeSaveState(captureRuntimeSaveState(runtime));
	std::ofstream file(argv[4], std::ios::binary);
	file.write(reinterpret_cast<const char*>(state.data()), state.size());
	std::cout << "tick=" << scheduler.lastTickSequence << '\n';
	return file ? 0 : 1;
}
