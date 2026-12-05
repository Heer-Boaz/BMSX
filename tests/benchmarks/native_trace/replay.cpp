#include "common/mmap_file.h"
#include "cartridge_media.h"
#include "machine/runtime/runtime.h"
#include "census.h"
#include "render/backend/backend.h"
#include "rompack/image.h"
#include "spec/bmsx/io.h"
#include "spec/bmsx/model.h"
#include <cstdio>
#include <cstdlib>

namespace {
using namespace bmsx;

struct Input : InputControllerInputSource {
	int tick = -1, press = -1, release = -1;
	u32 mask = 0;
	void sampleInputControllerSnapshot(InputControllerSnapshot& s, InputControllerSampleContext) override {
		s = {}; if (tick >= press && tick < release) s.keyWords[0] = mask;
	}
	bool supervisorRequestLineHigh() const override { return false; }
	void applyInputControllerVibrationEffect(i32, f64, f64) override {}
};

}

int main(int argc, char** argv) {
	using namespace bmsx;
	if (argc != 9) { std::fprintf(stderr, "usage: bmsx_trace_replay BIOS CART TICKS FROM_MARKER UNTIL_MARKER PRESS RELEASE KEY_MASK\n"); return 2; }
	MmapFile sf, cf;
	if (!sf.open(argv[1]) || !cf.open(argv[2])) return 2;
	const auto system = parseSystemRomImage(sf.data(), sf.size());
	const auto cart = parseCartridgePackage(cf.data(), cf.size());
	Input input; input.press = std::atoi(argv[6]); input.release = std::atoi(argv[7]); input.mask = std::strtoul(argv[8], nullptr, 0);
	Runtime rt(RuntimeOptions{system.bytes, {cartridgeMediaFromPackage(cart), std::nullopt}, PSX_MACHINE_SPEC}, input);
	diagnostics::Census census(stdout, &rt.machine.systemDebugTransmit, argv[4], argv[5]);
	auto& cpu = rt.machine.cpu; auto& gpu = rt.machine.gxGpu;
	SoftwareBackend video(256, 212, PSX_MACHINE_SPEC.gxGpuVramBytes);
	cpu.observeNativeTrace(&census);
	rt.resetForSystemBoot(); rt.boot(); cpu.prepareSystemNativeCode();
	for (int tick = 0; tick < std::atoi(argv[3]) && !census.done; ++tick) {
		census.tick = input.tick = tick;
		bool complete = false;
		while (!complete || gpu.backendServicePending()) {
			if (gpu.backendServicePending()) {
				if (gpu.backendCommandDrainPending()) video.executeGxGpuCommandDrain(gpu);
				else video.executeGxGpuReadback(gpu);
			}
			if (!complete) complete = rt.frameScheduler.runToNextLogicalTick(rt);
		}
		video.executeGxGpuCommandDrain(gpu); gpu.retirePresentedCommands(); rt.machine.audioController.synchronizeOutput().clear();
		census.drain(); census.flush();
		if (rt.machine.memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_SEQUENCE)) { std::fprintf(stderr, "supervisor fault at tick %d\n", tick); return 1; }
	}
	if ((!census.until.empty() && !census.done) || (!census.active && !census.done)) { std::fprintf(stderr, "requested marker not reached\n"); return 1; }
	census.finish();
}
