#include "common/mmap_file.h"
#include "machine/runtime/runtime.h"
#include "machine/runtime/save_state.h"
#include "machine/runtime/save_state/codec.h"
#include "rompack/image.h"
#include "spec/bmsx/model.h"
#include <fstream>
#include <iostream>
#include <string>

namespace {
class NoInput final : public bmsx::InputControllerInputSource {
public:
	void sampleInputControllerSnapshot(bmsx::InputControllerSnapshot&, bmsx::InputControllerSampleContext) override {}
	bool supervisorRequestLineHigh() const override { return false; }
	void applyInputControllerVibrationEffect(bmsx::i32, bmsx::f64, bmsx::f64) override {}
};

#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
struct NativeInterval {
	bmsx::CPU& cpu;
	bmsx::u32 firstPc;
	bmsx::u32 lastPc;
	bmsx::i64 firstCycles = 0;
	bmsx::i64 cycles = 0;
	bool started = false;
	bool completed = false;

	static void observe(void* context, bmsx::ExecutionDomainId, bmsx::u32 pc, const bmsx::RegisterWords&) {
		auto& interval = *static_cast<NativeInterval*>(context);
		const auto cycles = interval.cpu.diagnosticExecutionProfile().nativeOriginCycles;
		if (pc == interval.firstPc) {
			interval.firstCycles = cycles;
			interval.started = true;
		} else if (pc == interval.lastPc && interval.started) {
			interval.cycles = cycles - interval.firstCycles;
			interval.completed = true;
		}
	}
};
#endif
}

// Runs a linked System ROM through the production core. The test program
// owns its BIOS, heap and assertions; the runner only grants CPU cycles.
int main(int argc, char** argv) {
	using namespace bmsx;
	if (argc != 5 && argc != 7 && argc != 9) {
		std::cerr << "Usage: word_rom_runner ROM OUTPUT_RAM scalar|native GRANT [START_PC END_PC [STATE_IN|- STATE_OUT]]\n";
		return 2;
	}
	const std::string mode(argv[3]);
	const int grant = std::stoi(argv[4]);
	if ((mode != "scalar" && mode != "native") || grant <= 0 || grant > 1000000) return 2;
	MmapFile file;
	if (!file.open(argv[1])) return 2;
	const auto system = parseSystemRomImage(file.data(), file.size());
	NoInput input;
	Runtime runtime({system.bytes, {}, PSX_MACHINE_SPEC}, input);
	runtime.boot();
	if (argc == 9 && std::string(argv[7]) != "-") {
		MmapFile saved;
		if (!saved.open(argv[7])) return 2;
		applyRuntimeSaveState(runtime, decodeRuntimeSaveState({saved.data(), saved.size()}, PSX_MACHINE_SPEC.ramBytes, PSX_MACHINE_SPEC.gxGpuVramBytes));
	}
	auto& cpu = runtime.machine.cpu;
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	NativeInterval interval{cpu, 0, 0};
	if (argc >= 7) {
		interval.firstPc = std::stoul(argv[5], nullptr, 0);
		interval.lastPc = std::stoul(argv[6], nullptr, 0);
		InstructionObserverBinding observer;
		observer.points[0] = {interval.firstPc, interval.lastPc};
		observer.observe = NativeInterval::observe;
		observer.context = &interval;
		cpu.setInstructionObserver(std::move(observer));
	}
#else
	if (argc >= 7) {
		std::cerr << "Native cycle intervals require BMSX_DIAGNOSTIC_CPU_SLICES.\n";
		return 2;
	}
#endif
	if (mode == "scalar") {
		cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
	} else {
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		cpu.prepareSystemNativeCode();
#else
		std::cerr << "Native execution was not enabled in this build.\n";
		return 2;
#endif
	}
	u64 cycles = 0;
	RunResult result = RunResult::Yielded;
	while (result == RunResult::Yielded && cycles < 20000000) {
		result = cpu.run(grant);
		cycles += grant - cpu.instructionBudgetRemaining;
	}
	const auto state = cpu.captureRuntimeState();
	if (result != RunResult::Halted || state.hardHalted || state.exceptionActive) {
		std::cerr << "ROM did not halt cleanly: cycles=" << cycles << " pc=" << cpu.pc()
			<< " cause=" << cpu.readCauseWord() << '\n';
		return 1;
	}
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	if (argc >= 7 && !interval.completed) {
		std::cerr << "ROM did not traverse the native diagnostic interval.\n";
		return 1;
	}
#endif
	auto& memory = runtime.machine.memory;
	std::ofstream output(argv[2], std::ios::binary);
	output.write(reinterpret_cast<const char*>(memory.ramData()), memory.ramByteCount());
	std::cout << "cycles=" << cycles << " pc=" << cpu.pc();
#if defined(BMSX_DIAGNOSTIC_CPU_SLICES)
	if (argc >= 7) std::cout << " native_cycles=" << interval.cycles;
#endif
	std::cout << '\n';
	if (argc == 9) {
		const auto saved = encodeRuntimeSaveState(captureRuntimeSaveState(runtime));
		std::ofstream stateOutput(argv[8], std::ios::binary);
		stateOutput.write(reinterpret_cast<const char*>(saved.data()), saved.size());
		if (!stateOutput) return 1;
	}
	return output ? 0 : 1;
}
