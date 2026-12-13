#include "machine/cpu/image/execution_image.h"
#include "machine/runtime/runtime.h"
#include "spec/bmsx/model.h"

#include <algorithm>
#include <array>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include "support/linux_elf_modules.h"
#include <iostream>
#include <iterator>
#include <sstream>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>
#include <unistd.h>

#ifdef BMSX_COMPARE_ARM_TIMING_MODEL
extern "C" void bmsx_model_begin(uint64_t, uint64_t);
extern "C" void bmsx_model_end(uint64_t, uint64_t);
#endif

namespace {
using namespace bmsx;
namespace fs = std::filesystem;

class BenchmarkInput final : public InputControllerInputSource {
public:
	void sampleInputControllerSnapshot(InputControllerSnapshot&, InputControllerSampleContext) override {}
	bool supervisorRequestLineHigh() const override { return false; }
	void applyInputControllerVibrationEffect(i32, f64, f64) override {}
};

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

const char* architecture() {
#if defined(__thumb2__)
	return "arm-thumb2";
#elif defined(__arm__)
	return "arm32";
#elif defined(__x86_64__)
	return "x86_64";
#elif defined(__aarch64__)
	return "aarch64";
#else
	return "other";
#endif
}


void requireCompletion(CPU& cpu, RunResult result) {
	require(result == RunResult::Halted && cpu.getFrameDepth() == 0 && !cpu.isHaltedUntilIrq(),
		"benchmark did not complete within its fixed cycle grant");
	require(cpu.readLuaFaultReasonWord() == 0 && cpu.readExceptionReturnFrameDepth() == -1,
		"benchmark raised a guest fault");
}

Value checksum(CPU& cpu) {
	const auto values = cpu.readCompletionValues();
	require(values.size() == 1 && valueIsNumber(values.get(0)), "benchmark must return exactly one numeric checksum");
	return values.get(0);
}

void marker(std::string_view text) {
	require(write(STDERR_FILENO, text.data(), text.size()) == static_cast<ssize_t>(text.size()),
		"cannot write measurement marker");
}

} // namespace

int main(int argc, char** argv) {
	try {
		require(argc >= 3 && argc <= 5, "usage: bmsx_luajit_compare_runner SYSTEM_ROM OUTPUT_DIRECTORY [CYCLE_GRANT] [WARMUPS]");
		const int grant = argc >= 4 ? std::stoi(argv[3]) : 100000000;
		const int warmups = argc == 5 ? std::stoi(argv[4]) : 8;
		require(grant > 0, "cycle grant must be positive");
		require(warmups > 0, "warmup count must be positive");
		std::ifstream file(argv[1], std::ios::binary);
		require(file.is_open(), "cannot open comparison ROM");
		const std::vector<u8> rom{std::istreambuf_iterator<char>(file), std::istreambuf_iterator<char>()};
		const fs::path directory(argv[2]);
		fs::create_directories(directory);
		BenchmarkInput input;
		Runtime runtime({rom, {}, PSX_MACHINE_SPEC}, input);
		auto& cpu = runtime.machine.cpu;
		runtime.boot();
		require(runtime.history.mode == HistoryMode::Disabled, "comparison must run with history disabled");
		requireCompletion(cpu, cpu.run(grant));
		const auto setupCycles = static_cast<i64>(grant) - cpu.instructionBudgetRemaining;
		const auto returned = cpu.readCompletionValues();
		require(returned.size() == 1 && valueTagIsLuaFunction(valueTag(returned.get(0))), "Lua source chunk must return one benchmark function");
		const Value benchmark = returned.get(0);
		// Keep the returned closure reachable across completion-latch replacement.
		// This host root is outside the measurement and never read by the fixture.
		cpu.setGlobalByKey(cpu.stringPool().intern("__bmsx_compare_benchmark"), benchmark);
		const Value closure = benchmark;
		const u32 benchmarkFunction = functionPrototype(cpu.memory(), valueTag(benchmark), valuePayload(benchmark));
		std::vector<i64> warmupCycles(static_cast<size_t>(warmups));
		Value expected = valueNil();
		for (size_t warmup = 0; warmup < warmupCycles.size(); ++warmup) {
			cpu.beginCompletionCall(closure);
			requireCompletion(cpu, cpu.run(grant));
			warmupCycles[warmup] = static_cast<i64>(grant) - cpu.instructionBudgetRemaining;
			const auto value = checksum(cpu);
			if (warmup == 0) expected = value;
			else require(valuesEqual(expected, value), "warmup checksum changed; fixture must reset mutable state");
		}
		// The QEMU plugin counts all instructions between these host writes,
		// including C++ helpers, interpreter and call boundary.
		marker("BMSX_COMPARE_BEGIN\n");
#ifdef BMSX_COMPARE_ARM_TIMING_MODEL
		bmsx_model_begin(0, 0);
#endif
		cpu.beginCompletionCall(closure);
		const auto result = cpu.run(grant);
#ifdef BMSX_COMPARE_ARM_TIMING_MODEL
		bmsx_model_end(0, 0);
#endif
		marker("BMSX_COMPARE_END\n");
		const auto measuredCycles = static_cast<i64>(grant) - cpu.instructionBudgetRemaining;
		requireCompletion(cpu, result);
		const auto actual = checksum(cpu);
		require(valuesEqual(expected, actual), "measured checksum differs from warmup");
		bmsx::test::captureElfModules(directory, argv[0]);
		std::ostringstream report;
		report << std::setprecision(17) << "{\"architecture\":\"" << architecture()
			<< "\",\"history\":false,\"warmups\":" << warmups << ",\"cycleGrant\":" << grant
			<< ",\"benchmarkFunction\":" << benchmarkFunction
			<< ",\"checksum\":" << (valueIsInteger(actual) ? static_cast<double>(asInteger(actual)) : static_cast<double>(asFloat(actual)))
			<< ",\"checksumTag\":\"" << (valueIsInteger(actual) ? "integer" : "float32") << "\",\"checksumPayload\":" << valuePayload(actual)
			<< ",\"setupGuestCycles\":" << setupCycles << ",\"warmupGuestCycles\":[";
		for (size_t warmup = 0; warmup < warmupCycles.size(); ++warmup) {
			if (warmup) report << ',';
			report << warmupCycles[warmup];
		}
		report << "],\"measuredGuestCycles\":" << measuredCycles;
		report << ",\"backend\":\"interpreter\"";
		report << "}\n";
		std::ofstream output(directory / "result.json");
		output << report.str();
		require(output.good(), "cannot write comparison result");
		std::cout << report.str();
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
