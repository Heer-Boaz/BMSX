#include "common/mmap_file.h"
#include "cartridge_media.h"
#include "machine/runtime/runtime.h"
#ifdef BMSX_NATIVE_EXIT_TRACE
#include "census.h"
#else
#include "../../cpp/support/linux_elf_modules.h"
#include <unistd.h>
#endif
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
#ifdef BMSX_NATIVE_EXIT_TRACE
	MmapFile timeline;
	InputControllerSnapshot held;
#endif
	void sampleInputControllerSnapshot(InputControllerSnapshot& s, InputControllerSampleContext) override {
#ifdef BMSX_NATIVE_EXIT_TRACE
		if (timeline.isOpen()) { s = held; return; }
#endif
		s = {}; if (tick >= press && tick < release) s.keyWords[0] = mask;
	}
	bool supervisorRequestLineHigh() const override { return false; }
	void applyInputControllerVibrationEffect(i32, f64, f64) override {}
};

}

int main(int argc, char** argv) {
	using namespace bmsx;
#ifdef BMSX_NATIVE_EXIT_TRACE
	if (argc != 11) { std::fprintf(stderr, "usage: bmsx_trace_replay BIOS CART TICKS FROM_MARKER UNTIL_MARKER FIRST_TICK CARTRIDGE_INPUT_WORDS PRESS RELEASE KEY_MASK\n"); return 2; }
#else
	if (argc != 7) { std::fprintf(stderr, "usage: bmsx_trace_tick_cost BIOS CART TICKS PRESS RELEASE KEY_MASK\n"); return 2; }
#endif
	MmapFile sf, cf;
	if (!sf.open(argv[1]) || !cf.open(argv[2])) return 2;
	const auto system = parseSystemRomImage(sf.data(), sf.size());
	const auto cart = parseCartridgePackage(cf.data(), cf.size());
	Input input; input.press = std::atoi(argv[argc-3]); input.release = std::atoi(argv[argc-2]); input.mask = std::strtoul(argv[argc-1], nullptr, 0);
	Runtime rt(RuntimeOptions{system.bytes, {cartridgeMediaFromPackage(cart), std::nullopt}, PSX_MACHINE_SPEC}, input);
	auto& cpu = rt.machine.cpu; auto& gpu = rt.machine.gxGpu;
	SoftwareBackend video(256, 212, PSX_MACHINE_SPEC.gxGpuVramBytes);
#ifdef BMSX_NATIVE_EXIT_TRACE
	diagnostics::Census census(stdout, &rt.machine.systemDebugTransmit, argv[4], argv[5]);
	cpu.observeNativeTrace(&census);
	const int firstTick = std::atoi(argv[6]);
	if (firstTick >= 0) census.active = false;
	std::span<const u32> changes;
	int cartridgeOrigin = -1;
	if (*argv[7]) {
		if (!input.timeline.open(argv[7])) return 2;
		changes = {reinterpret_cast<const u32*>(input.timeline.data()), input.timeline.size() / sizeof(u32)};
	}
#else
	// No observer in VM or emitted code. Count reset, BIOS preparation, cold
	// compilation and complete logical ticks, not a sub-tick marker window.
	constexpr char begin[] = "BMSX_COMPARE_BEGIN\n", end[] = "BMSX_COMPARE_END\n";
	if (write(STDERR_FILENO, begin, sizeof(begin)-1) != sizeof(begin)-1) return 2;
#endif
	rt.resetForSystemBoot(); rt.boot(); cpu.prepareSystemNativeCode();
	const int ticks = std::atoi(argv[3]);
	for (int tick = 0; tick < ticks; ++tick) {
		input.tick = tick;
#ifdef BMSX_NATIVE_EXIT_TRACE
		census.tick = tick;
		if (tick == firstTick) {
			census.active = true; census.entered = false;
			std::printf("Q\tbegin\t%lld\t%lld\n", (long long)rt.frameScheduler.lastTickSequence, (long long)rt.machine.scheduler.nowCycles());
		}
		if (cartridgeOrigin >= 0 && !changes.empty() && changes[0] == u32(tick - cartridgeOrigin)) {
			loadInputControllerSnapshotWords(input.held, changes, 1);
			changes = changes.subspan(1 + INPUT_CONTROLLER_SNAPSHOT_WORD_COUNT);
		}
#endif
		bool complete = false;
		while (!complete || gpu.backendServicePending()) {
			if (gpu.backendServicePending()) {
				if (gpu.backendCommandDrainPending()) video.executeGxGpuCommandDrain(gpu);
				else video.executeGxGpuReadback(gpu);
			}
			if (!complete) complete = rt.frameScheduler.runToNextLogicalTick(rt);
		}
		video.executeGxGpuCommandDrain(gpu); gpu.retirePresentedCommands(); rt.machine.audioController.synchronizeOutput().clear();
#ifdef BMSX_NATIVE_EXIT_TRACE
		census.drain(); census.flush();
		// The paced libretro host arms cartridge frame zero AFTER the first
		// completed tick in a cartridge domain, not at reset or presentation.
		if (cartridgeOrigin < 0 && input.timeline.isOpen() && cpu.isCartridgeExecutionActive()) {
			cartridgeOrigin = tick + 1;
			std::printf("Q\tinput-origin\t%lld\t%lld\n", (long long)rt.frameScheduler.lastTickSequence, (long long)rt.machine.scheduler.nowCycles());
		}
#else
		auto& serial = rt.machine.systemDebugTransmit;
		while (serial.availableByteCount()) {
			std::printf("M\t%d\t", tick);
			for (u8 c; (c = serial.readByte()) != '\n';) std::putchar(c);
			std::putchar('\n');
		}
#endif
		if (rt.machine.memory.readIoU32(IO_SYS_SUPERVISOR_FAULT_SEQUENCE)) { std::fprintf(stderr, "supervisor fault at tick %d\n", tick); return 1; }
#ifdef BMSX_NATIVE_EXIT_TRACE
		if (census.done) break;
#endif
	}
#ifdef BMSX_NATIVE_EXIT_TRACE
	if ((!census.until.empty() && !census.done) || (!census.active && !census.done)) { std::fprintf(stderr, "requested marker not reached\n"); return 1; }
	if (firstTick >= 0 && census.until.empty())
		std::printf("Q\tend\t%lld\t%lld\n", (long long)rt.frameScheduler.lastTickSequence, (long long)rt.machine.scheduler.nowCycles());
	census.finish();
#else
	if (write(STDERR_FILENO, end, sizeof(end)-1) != sizeof(end)-1) return 2;
	bmsx::test::captureElfModules(".", argv[0]);
	std::printf("C\t%d\t%lld\n", ticks, (long long)rt.machine.scheduler.nowCycles());
#endif
}
