#include <cstdlib>
#include <fstream>
#include <iostream>
#include <iterator>
#include <stdexcept>
#include <string_view>
#include "machine/cpu/table.h"
#include "machine/runtime/runtime.h"
#include "machine/runtime/save_state.h"
#include "machine/runtime/save_state/codec.h"
#include "spec/bmsx/model.h"

namespace {
using namespace bmsx;

class ProbeInput final : public InputControllerInputSource {
public:
	void sampleInputControllerSnapshot(InputControllerSnapshot&, InputControllerSampleContext) override {}
	bool supervisorRequestLineHigh() const override { return false; }
	void applyInputControllerVibrationEffect(i32, f64, f64) override {}
};

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

void restoreSuspended(Runtime& runtime, bool inspectFrame) {
	auto& cpu = runtime.machine.cpu;
	const auto depth = cpu.getFrameDepth();
	const auto pc = cpu.readFramePc(depth - 1);
	const auto bytes = encodeRuntimeSaveState(captureRuntimeSaveState(runtime));
	runtime.rebootSystem();
	applyRuntimeSaveState(runtime, decodeRuntimeSaveState(bytes, PSX_MACHINE_SPEC.ramBytes, PSX_MACHINE_SPEC.gxGpuVramBytes));
	require(cpu.isHaltedUntilIrq() && cpu.getFrameDepth() == depth && cpu.readFramePc(depth - 1) == pc,
		"restore must recover the original parked activation");
	if (!inspectFrame) {
		const auto table = cpu.getGlobalByKey(*cpu.stringPool().find("checkpoint_table"));
		const auto key = cpu.getGlobalByKey(*cpu.stringPool().find("checkpoint_key"));
		require(isNil(asTable(table, cpu.gcHeap()).get(key)), "restore must not revive a deleted mapping");
		return;
	}
	if (valueTag(cpu.getGlobalByKey(*cpu.stringPool().find("fixture_inject_completion"))) != ValueTag::True) return;
	const auto argument = valueInteger(depth - 1);
	cpu.beginCompletionCall(asClosure(cpu.getGlobalByKey(*cpu.stringPool().find("stopped_probe"))), {&argument, 1});
	// The completion frame returns to the parked activation below it.
	require(cpu.run(1000000) == RunResult::Returned && cpu.readLuaFaultReasonWord() == 0,
		"the named completion call must finish without a fault");
	const auto values = runtime.readCompletionValues();
	require(values.size() == 4 && valueTag(values.get(0)) == ValueTag::True && values.get(1) == valueInteger(43)
		&& isNil(values.get(2)) && valueTag(values.get(3)) == ValueTag::False, "completion returns the live scope values");
	// Injection takes over the HALT wait; the activation itself stays put.
	require(!cpu.isHaltedUntilIrq() && cpu.getFrameDepth() == depth && cpu.readFramePc(depth - 1) == pc,
		"completion must not advance the selected activation");
}
}

int main(int argc, char** argv) {
	try {
		require(argc == 4, "expected system case ROM, run/frame/table mode, and grant allowance");
		const int maxGrants = std::atoi(argv[3]);
		const std::string_view mode = argv[2];
		require(mode == "run" || mode == "frame" || mode == "table", "invalid system case mode");
		std::ifstream file(argv[1], std::ios::binary);
		require(file.good(), "cannot open system case ROM");
		const std::vector<bmsx::u8> rom{std::istreambuf_iterator<char>(file), std::istreambuf_iterator<char>()};
		ProbeInput input;
		bmsx::Runtime runtime({rom, {}, bmsx::PSX_MACHINE_SPEC}, input);
		runtime.boot();
		auto& cpu = runtime.machine.cpu;
		int suspensions = 0;
		for (int grant = 0; grant < maxGrants; ++grant) {
			const auto result = cpu.run(1000000);
			require(cpu.readLuaFaultReasonWord() == 0 && cpu.readExceptionReturnFrameDepth() == -1,
				"guest case faulted");
			if (result == bmsx::RunResult::Yielded) continue;
			require(result == bmsx::RunResult::Halted, "unexpected guest outcome");
			if (!cpu.isHaltedUntilIrq()) {
				const auto values = runtime.readCompletionValues();
				require(values.size() == 2 && bmsx::valueTag(values.get(0)) == bmsx::ValueTag::True && bmsx::valueTag(values.get(1)) == bmsx::ValueTag::True,
					"system case ROM did not finish successfully");
				std::cout << suspensions << '\n';
				return 0;
			}
			require(mode != "run", "this ROM must not suspend");
			cpu.collectHeap();
			const bool restore = mode == "frame"
				? bmsx::valueTag(cpu.getGlobalByKey(*cpu.stringPool().find("fixture_restore_scope"))) == bmsx::ValueTag::True
				: !bmsx::isNil(cpu.getGlobalByKey(*cpu.stringPool().find("checkpoint_key")));
			if (restore) {
				restoreSuspended(runtime, mode == "frame");
				++suspensions;
			}
			cpu.clearHaltUntilIrq();
		}
		throw std::runtime_error("system case ROM exceeded its cycle grants");
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
