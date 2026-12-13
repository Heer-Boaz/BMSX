#include "common/mmap_file.h"
#include "cartridge_media.h"
#include "machine/runtime/runtime.h"
#include "../../cpp/support/linux_elf_modules.h"
#include <unistd.h>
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
	if (argc != 7) { std::fprintf(stderr, "usage: bmsx_trace_tick_cost BIOS CART TICKS PRESS RELEASE KEY_MASK\n"); return 2; }
	MmapFile sf, cf;
	if (!sf.open(argv[1]) || !cf.open(argv[2])) return 2;
	const auto system = parseSystemRomImage(sf.data(), sf.size());
	const auto cart = parseCartridgePackage(cf.data(), cf.size());
	Input input; input.press = std::atoi(argv[argc-3]); input.release = std::atoi(argv[argc-2]); input.mask = std::strtoul(argv[argc-1], nullptr, 0);
	Runtime rt(RuntimeOptions{system.bytes, cartridgeMediaFromPackage(cart), PSX_MACHINE_SPEC}, input);
	auto& gpu = rt.machine.gxGpu;
	SoftwareBackend video(256, 212, PSX_MACHINE_SPEC.gxGpuVramBytes);
	// Count reset, BIOS preparation and complete logical ticks.
	constexpr char begin[] = "BMSX_COMPARE_BEGIN\n", end[] = "BMSX_COMPARE_END\n";
	if (write(STDERR_FILENO, begin, sizeof(begin)-1) != sizeof(begin)-1) return 2;
	rt.resetForSystemBoot(); rt.boot();
	const int ticks = std::atoi(argv[3]);
	for (int tick = 0; tick < ticks; ++tick) {
		input.tick = tick;
		bool complete = false;
		while (!complete || gpu.backendServicePending()) {
			if (gpu.backendServicePending()) {
				if (gpu.backendCommandDrainPending()) video.executeGxGpuCommandDrain(gpu);
				else video.executeGxGpuReadback(gpu);
			}
			if (!complete) complete = rt.frameScheduler.runToNextLogicalTick(rt);
		}
		video.executeGxGpuCommandDrain(gpu); gpu.retirePresentedCommands(); rt.machine.audioController.synchronizeOutput().clear();
		auto& serial = rt.machine.systemDebugTransmit;
		while (serial.availableByteCount()) {
			std::printf("M\t%d\t", tick);
			for (u8 c; (c = serial.readByte()) != '\n';) std::putchar(c);
			std::putchar('\n');
		}
		if (rt.machine.memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_SEQUENCE)) { std::fprintf(stderr, "supervisor fault at tick %d\n", tick); return 1; }
	}
	if (write(STDERR_FILENO, end, sizeof(end)-1) != sizeof(end)-1) return 2;
	bmsx::test::captureElfModules(".", argv[0]);
	std::printf("C\t%d\t%lld\n", ticks, (long long)rt.machine.scheduler.nowCycles());
}
