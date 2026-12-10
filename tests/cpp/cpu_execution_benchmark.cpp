#include <unordered_set>
#include "machine/cpu/jit/runtime/block.h"
#include <chrono>
#include <algorithm>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <iterator>
#include <stdexcept>
#include "machine/runtime/runtime.h"
#include "machine/cpu/execution_image.h"
#include "machine/runtime/save_state/codec.h"
#include "spec/bmsx/memory_map.h"
#include "spec/bmsx/model.h"
#include "support/cpu_execution_parity.h"

class BenchmarkInput final : public bmsx::InputControllerInputSource {
public:
	void sampleInputControllerSnapshot(bmsx::InputControllerSnapshot&, bmsx::InputControllerSampleContext) override {}
	bool supervisorRequestLineHigh() const override { return false; }
	void applyInputControllerVibrationEffect(bmsx::i32, bmsx::f64, bmsx::f64) override {}
};

// The TypeScript driver owns workload production, repetition, ordering and
// cross-backend state comparison. This executable only runs the supplied ROM.
int main(int argc, char** argv) {
	try {
		if (argc != 6) throw std::runtime_error("Usage: bmsx_cpu_execution_benchmark <rom> <state-output> <grant> <word-count> <warmup-passes>");
		const int grant = std::stoi(argv[3]);
		const int wordCount = std::stoi(argv[4]);
		const int warmupPasses = std::stoi(argv[5]);
		if (grant <= 0 || warmupPasses < 0) throw std::runtime_error("grant must be positive and warmup-passes nonnegative");
		std::ifstream file(argv[1], std::ios::binary);
		if (!file) throw std::runtime_error("cannot open benchmark ROM");
		std::vector<bmsx::u8> rom{std::istreambuf_iterator<char>(file), std::istreambuf_iterator<char>()};
		BenchmarkInput input;
		bmsx::Runtime runtime({rom, {}, bmsx::PSX_MACHINE_SPEC}, input);
		runtime.boot();
		auto& cpu = runtime.machine.cpu;
		const auto* image = cpu.rootThread()->currentFrame->executionImage;
		// The reset frame's own closure: later passes call it again.
		const bmsx::u32 closure = cpu.rootThread()->currentFrame->closureAddress();
		auto result = bmsx::RunResult::Yielded;
		bmsx::i64 cycles = 0, slices = 0;
		int maxDeadlineOverrun = 0;
		double milliseconds = 0, firstPassMilliseconds = 0;
		for (int pass = 0; pass <= warmupPasses; ++pass) {
			// Retain the real runtime and its executable cache. Re-entry uses
			// the ordinary call owner, not a checkpoint or a second CPU loop.
			if (pass != 0) cpu.beginCompletionCall(closure);
			for (int index = 0; index < wordCount; ++index) {
				cpu.rootThread()->currentFrame->registers.set(8 + index, bmsx::valueInteger(0x20000000u | (index & 65535u)));
			}
			result = bmsx::RunResult::Yielded; cycles = slices = 0; maxDeadlineOverrun = 0;
			const auto start = std::chrono::steady_clock::now();
			while (result == bmsx::RunResult::Yielded) {
				result = cpu.run(grant);
				cycles += grant - cpu.instructionBudgetRemaining;
				++slices;
				maxDeadlineOverrun = std::max(maxDeadlineOverrun, -cpu.instructionBudgetRemaining);
			}
			milliseconds = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
			if (pass == 0) firstPassMilliseconds = milliseconds;
			if (result != bmsx::RunResult::Halted || cpu.getFrameDepth() != 0 || cpu.readCauseWord() != 0
				|| cpu.isHaltedUntilIrq() || cpu.isMemoryWriteBlocked()) throw std::runtime_error("benchmark did not return normally");
		}
		size_t compiledBlocks = 0, codeBytes = 0, compiledSourceWords = 0, distinctFunctionSourceWords = 0;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		std::unordered_set<const bmsx::NativeCodeRegion*> regions;
		bmsx::test::forEachPreparedCode(*image, [&](const bmsx::PreparedCode& code) {
			if (!code.native) return;
			std::unordered_set<bmsx::u32> covered;
			for (auto* use = code.native->users; use; use = use->next) {
				const auto& region = *use->region;
				if (regions.insert(&region).second) {
					codeBytes += region.codeBytes;
					compiledSourceWords += region.sourceInstructions;
				}
				covered.insert(use->footprint.words.begin(), use->footprint.words.end());
				if (const auto* block = code.compiledEntry(region.traceStartPc); block && block->region.get() == &region) ++compiledBlocks;
			}
			distinctFunctionSourceWords += covered.size();
		});
		constexpr auto backend = "cpp-native";
#else
		(void)image;
		constexpr auto backend = "cpp-interpreter";
#endif
		if (wordCount > 0) {
			constexpr auto address = bmsx::DYNAMIC_RAM_BASE + 0x10000u;
			if (runtime.machine.memory.readMappedWord(address) != 0x20000000u
				|| runtime.machine.memory.readMappedWord(address + (wordCount - 1) * 4) != (0x20000000u | ((wordCount - 1) & 65535u))) {
				throw std::runtime_error("word span did not write its complete RAM range");
			}
		}
		const auto state = bmsx::captureRuntimeSaveState(runtime);
		if (state.cpuState.hardHalted) throw std::runtime_error("benchmark entered the hard HALT latch");
		const auto bytes = bmsx::encodeRuntimeSaveState(state);
		std::ofstream output(argv[2], std::ios::binary);
		output.write(reinterpret_cast<const char*>(bytes.data()), bytes.size());
		output.close();
		if (!output) throw std::runtime_error("cannot write benchmark state");
		std::cout << std::setprecision(17) << "{\"backend\":\"" << backend << "\",\"activeCycles\":" << cycles
			<< ",\"idleCycles\":0,\"slices\":" << slices << ",\"maxDeadlineOverrunCycles\":" << maxDeadlineOverrun
			<< ",\"milliseconds\":" << milliseconds
			<< ",\"warmupPasses\":" << warmupPasses << ",\"firstPassMilliseconds\":" << firstPassMilliseconds
			<< ",\"megahertz\":" << cycles / milliseconds / 1000.0
			<< ",\"remainingCycles\":" << cpu.instructionBudgetRemaining
			<< ",\"currentPc\":" << cpu.readCurrentInstructionPc() << ",\"lastPc\":" << cpu.lastPc
			<< ",\"compiledBlocks\":" << compiledBlocks << ",\"codeBytes\":" << codeBytes
			<< ",\"compiledSourceWords\":" << compiledSourceWords << ",\"distinctFunctionSourceWords\":" << distinctFunctionSourceWords << "}\n";
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
