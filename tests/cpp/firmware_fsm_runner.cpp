#include <fstream>
#include <iostream>
#include <iterator>
#include <stdexcept>
#include "machine/runtime/runtime.h"
#include "spec/bmsx/model.h"

using namespace bmsx;

class FsmInput final : public InputControllerInputSource {
public:
	void sampleInputControllerSnapshot(InputControllerSnapshot&, InputControllerSampleContext) override {}
	bool supervisorRequestLineHigh() const override { return false; }
	void applyInputControllerVibrationEffect(i32, f64, f64) override {}
};

static void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

int main(int argc, char** argv) {
	try {
		require(argc == 3, "usage: firmware_fsm_runner SYSTEM_ROM CART_ROM");
		std::ifstream file(argv[1], std::ios::binary);
		require(file.good(), "cannot read firmware FSM fixture");
		std::vector<u8> rom{std::istreambuf_iterator<char>(file), std::istreambuf_iterator<char>()};
		std::ifstream cartFile(argv[2], std::ios::binary);
		require(cartFile.good(), "cannot read firmware FSM cartridge");
		std::vector<u8> cart{std::istreambuf_iterator<char>(cartFile), std::istreambuf_iterator<char>()};
		FsmInput input;
		Runtime runtime({rom, CartridgeCardMedia{cart, std::nullopt, false}, PSX_MACHINE_SPEC}, input);
		auto& cpu = runtime.machine.cpu;
		runtime.boot();
		u64 activeCycles = 0;
		for (int phase = 0; phase <= 8; ++phase) {
			constexpr int grant = 1000000;
			const auto result = cpu.run(grant);
			activeCycles += grant - cpu.instructionBudgetRemaining;
			require(result == RunResult::Halted && cpu.readLuaFaultReasonWord() == 0 && cpu.readExceptionReturnFrameDepth() == -1,
				"firmware FSM phase must reach its real HALT/completion without a fault");
			require(cpu.isHaltedUntilIrq() == (phase != 8), "unexpected firmware FSM checkpoint");
			if (phase != 8) require(cpu.getGlobalByKey(*cpu.stringPool().find("fsm_phase")) == valueInteger(phase), "wrong firmware FSM phase");
			if (phase == 8) {
				const auto values = runtime.readCompletionValues();
				require(values.size() == 2 && valueTag(values.get(0)) == ValueTag::True && valueTag(values.get(1)) == ValueTag::True,
					"firmware FSM guest assertions failed");
			}
			std::cout << "{\"phase\":" << phase << ",\"activeCycles\":" << activeCycles
				<< ",\"remainingCycles\":" << cpu.instructionBudgetRemaining << "}\n";
			if (phase != 8) cpu.clearHaltUntilIrq();
		}
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
