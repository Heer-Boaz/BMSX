#if defined(BMSX_NATIVE_EXIT_TRACE)
#include "../benchmarks/native_trace/census.h"
#endif
#include "machine/cpu/execution_image.h"
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
#include "machine/cpu/jit/runtime/block.h"
#include "machine/cpu/jit/runtime/gate_profile.h"
#include "machine/cpu/jit/runtime/compilation_profile.h"
#include "machine/cpu/jit/sljit/gate.h"
#include "machine/cpu/jit/sljit/abi.h"
#endif
#include "machine/runtime/runtime.h"
#include "spec/bmsx/model.h"

#include <algorithm>
#include <array>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <iterator>
#include <link.h>
#include <sstream>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>
#include <unistd.h>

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
#if SLJIT_CONFIG_ARM_THUMB2 || (!defined(BMSX_ENABLE_NATIVE_BLOCKS) && defined(__thumb2__))
	return "arm-thumb2";
#elif SLJIT_CONFIG_ARM_32 || (!defined(BMSX_ENABLE_NATIVE_BLOCKS) && defined(__arm__))
	return "arm32";
#elif SLJIT_CONFIG_X86_64 || (!defined(BMSX_ENABLE_NATIVE_BLOCKS) && defined(__x86_64__))
	return "x86_64";
#elif SLJIT_CONFIG_ARM_64 || (!defined(BMSX_ENABLE_NATIVE_BLOCKS) && defined(__aarch64__))
	return "aarch64";
#else
	return "other";
#endif
}

#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
struct PerfRange {
	std::uintptr_t start = 0;
	size_t bytes = 0;
	std::string symbol;
};

std::string perfMapPath() {
	return "/tmp/perf-" + std::to_string(getpid()) + ".map";
}

std::vector<PerfRange> readPerfMap(bool published) {
	if (!published) return {};
	std::ifstream input(perfMapPath());
	require(input.is_open(), "native perf map was not published");
	std::vector<PerfRange> ranges;
	PerfRange range;
	while (input >> std::hex >> range.start) {
		require(static_cast<bool>(input >> range.bytes >> range.symbol), "incomplete native perf-map record");
		ranges.push_back(range);
	}
	require(input.eof() && !ranges.empty(), "native perf map must contain complete records");
	return ranges;
}

std::uintptr_t instructionAddress(void* entry) {
	auto address = reinterpret_cast<std::uintptr_t>(entry);
#if defined(SLJIT_CONFIG_ARM_THUMB2) && SLJIT_CONFIG_ARM_THUMB2
	address &= ~std::uintptr_t{1};
#endif
	return address;
}

void writeExit(std::ostream& out, const NativeBlockExitSite& site) {
	out << "{\"kind\":\"" << NATIVE_GATE_EXIT_NAMES[static_cast<size_t>(site.exit)] << "\",\"currentPc\":" << site.currentPc
		<< ",\"lastPc\":" << site.lastPc << ",\"nextPc\":" << site.nextPc
		<< ",\"cycles\":" << site.cycles << ",\"registerTop\":" << site.top.extent() << ",\"exactTop\":" << (site.top.exact() ? "true" : "false") << '}';
}

void writeBinary(const fs::path& path, const PerfRange& range) {
	std::ofstream output(path, std::ios::binary);
	output.write(reinterpret_cast<const char*>(range.start), static_cast<std::streamsize>(range.bytes));
	require(output.good(), "cannot write generated machine-code bytes");
}

struct CapturedEntry {
	const NativeBlock* block;
	std::uintptr_t address;
	bool side;
};

struct CapturedRegion {
	const NativeCodeRegion* owner;
	PerfRange range;
	std::vector<CapturedEntry> entries;
};

// Inspect already-published descriptors. Never ask the compiler to manufacture
// a region, retain retired allocations, attach an observer, or alter dispatch.
void captureCode(const Blua32ExecutionImage& image, const fs::path& directory) {
	fs::create_directories(directory);
	for (const auto& file : fs::directory_iterator(directory)) {
		const auto name = file.path().filename().string();
		if (file.path().extension() == ".bin" && (name.starts_with("region-") || name.starts_with("bmsx_native_gate_")))
			fs::remove(file.path());
	}
	// An empty calibration call never reaches the native promotion threshold.
	const bool perfMapPublished = fs::exists(perfMapPath());
	const auto ranges = readPerfMap(perfMapPublished);
	std::vector<CapturedRegion> regions;
	const auto capture = [&](const NativeBlock& block, bool side) {
		const auto address = instructionAddress(block.entryAddress());
		auto region = std::find_if(regions.begin(), regions.end(), [&](const CapturedRegion& item) {
			return item.owner == block.region.get();
		});
		const bool fresh = region == regions.end();
		if (fresh) {
			// A PC can name several private sides and a public entry. Only a
			// live owner's actual address identifies its perf-map allocation.
			const auto range = std::find_if(ranges.rbegin(), ranges.rend(), [&](const PerfRange& item) {
				return item.symbol.starts_with("bmsx_native_region_") && item.bytes == block.region->codeBytes
					&& address >= item.start && address - item.start < item.bytes;
			});
			require(range != ranges.rend(), "live native region has no matching perf-map allocation");
			regions.push_back({block.region.get(), *range, {}});
			region = std::prev(regions.end());
		}
		region->entries.push_back({&block, address, side});
		return fresh;
	};
	for (const auto& pageEntry : image.decodedPages.entries()) {
		const auto& page = pageEntry->page;
		if (!page.nativeBlocks) continue;
		for (size_t word = 0; word < DECODED_PAGE_WORDS; ++word) {
			const auto& block = page.nativeBlocks->entry(word);
			if (!block) continue;
			void* const* cell = page.nativeCode->cell(word);
			require(cell && *cell == block->entryAddress(), "published native entry does not own its executable cell");
			if (capture(*block, false))
				for (const auto& child : block->region->sideTraces()) capture(*child, true);
		}
	}
	std::sort(regions.begin(), regions.end(), [](const auto& a, const auto& b) { return a.range.start < b.range.start; });
	std::ofstream manifest(directory / "native.json");
	std::ofstream finalMap(directory / "native-final.map");
	manifest << "{\"architecture\":\"" << architecture() << "\",\"executionDomain\":" << image.executionDomainId
		<< ",\"perfMapPublished\":" << (perfMapPublished ? "true" : "false")
		<< ",\"creditRegister\":" << sljit_get_register_index(SLJIT_GP_REGISTER, NativeBlockAbi::credit)
		<< ",\"frameOffsets\":{\"coldExit\":" << NativeBlockAbi::coldExitOffset
		<< ",\"state\":" << NativeBlockAbi::stateOffset
		<< ",\"closures\":" << NativeBlockAbi::closureOffset
		<< ",\"floatControl\":" << NativeBlockAbi::floatControlOffset << "}"
		<< ",\"mapping\":\"Entry PCs and sourceWords come from live NativeBlock descriptors; bytecode.json maps guest PCs to exact source ranges.\",\"regions\":[";
	for (size_t index = 0; index < regions.size(); ++index) {
		const auto& region = regions[index];
		const auto filename = "region-" + std::to_string(index) + ".bin";
		writeBinary(directory / filename, region.range);
		finalMap << std::hex << region.range.start << ' ' << region.range.bytes << ' ' << region.range.symbol << '\n';
		if (index) manifest << ',';
		manifest << "{\"symbol\":\"" << region.range.symbol << "\",\"start\":" << region.range.start
			<< ",\"bytes\":" << region.range.bytes << ",\"snapshotBytes\":" << region.owner->snapshotBytes() << ",\"sourceInstructions\":" << region.owner->sourceInstructions
			<< ",\"file\":\"" << filename << "\",\"entries\":[";
		for (size_t entry = 0; entry < region.entries.size(); ++entry) {
			const auto& captured = region.entries[entry];
			const auto& block = *captured.block;
			if (entry) manifest << ',';
			manifest << "{\"hostAddress\":" << captured.address << ",\"hostOffset\":" << captured.address - region.range.start
				<< ",\"sideTrace\":" << (captured.side ? "true" : "false") << ",\"firstPc\":" << block.firstPc << ",\"sourceWords\":" << block.sourceWords
				<< ",\"hasFusedJump\":" << (block.hasFusedJump ? "true" : "false") << ",\"terminal\":";
			writeExit(manifest, block.terminal);
			manifest << ",\"sideExits\":[";
			for (size_t side = 0; side < block.sideExits.size(); ++side) {
				if (side) manifest << ',';
				writeExit(manifest, block.sideExits[side]);
			}
			manifest << "]}";
		}
		manifest << "]}";
	}
	manifest << "],\"gate\":[";
	size_t gateCount = 0;
	for (const auto& range : ranges) {
		if (!range.symbol.starts_with("bmsx_native_gate_")) continue;
		const auto filename = range.symbol + ".bin";
		writeBinary(directory / filename, range);
		finalMap << std::hex << range.start << ' ' << range.bytes << ' ' << range.symbol << '\n';
		if (gateCount++) manifest << ',';
		manifest << "{\"symbol\":\"" << range.symbol << "\",\"start\":" << range.start
			<< ",\"bytes\":" << range.bytes << ",\"file\":\"" << filename << "\"}";
	}
	manifest << "]}\n";
	require(manifest.good() && finalMap.good(), "cannot capture native manifest and gate ranges");
	if (perfMapPublished) fs::copy_file(perfMapPath(), directory / "perf.map", fs::copy_options::overwrite_existing);
	else {
		std::ofstream emptyMap(directory / "perf.map");
		require(emptyMap.good(), "cannot create empty calibration perf map");
	}
}

void writeProfile(std::ostream& out, const NativeCompilationProfile& profile) {
	out << "{\"prepareRequests\":" << profile.prepareRequests << ",\"regionsPublished\":" << profile.regionsPublished
		<< ",\"entriesPublished\":" << profile.entriesPublished << ",\"sourceInstructions\":" << profile.sourceInstructions
		<< ",\"emittedCodeBytes\":" << profile.emittedCodeBytes << ",\"liveCodeBytes\":" << profile.codeBytes
		<< ",\"peakCodeBytes\":" << profile.peakCodeBytes << ",\"mergedRegions\":" << profile.mergedRegions
		<< ",\"capacityEvictedRegions\":" << profile.capacityEvictedRegions << '}';
}

#endif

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

void captureElfModules(const fs::path& directory, const char* executable) {
	std::ofstream output(directory / "elf-modules.json");
	struct Context { std::ostream& out; const char* executable; bool first = true; } context{output, executable};
	output << "{\"modules\":[";
	dl_iterate_phdr([](dl_phdr_info* info, size_t, void* opaque) {
		auto& state = *static_cast<Context*>(opaque);
		if (!state.first) state.out << ',';
		state.first = false;
		state.out << "{\"path\":" << std::quoted(info->dlpi_name[0] ? info->dlpi_name : state.executable)
			<< ",\"loadBias\":" << info->dlpi_addr << ",\"segments\":[";
		bool firstSegment = true;
		for (size_t index = 0; index < info->dlpi_phnum; ++index) {
			const auto& segment = info->dlpi_phdr[index];
			if (segment.p_type != PT_LOAD) continue;
			if (!firstSegment) state.out << ',';
			firstSegment = false;
			state.out << "{\"start\":" << info->dlpi_addr + segment.p_vaddr
				<< ",\"bytes\":" << segment.p_memsz << ",\"virtualAddress\":" << segment.p_vaddr
				<< ",\"fileOffset\":" << segment.p_offset << ",\"flags\":" << segment.p_flags << '}';
		}
		state.out << "]}";
		return 0;
	}, &context);
	output << "]}\n";
	require(output.good(), "cannot write loaded ELF address map");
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
#if defined(BMSX_NATIVE_EXIT_TRACE)
		std::unique_ptr<FILE, decltype(&std::fclose)> traceFile(std::fopen((directory / "raw.tsv").c_str(), "w"), &std::fclose);
		require(traceFile != nullptr, "cannot create exit census");
		diagnostics::Census census(traceFile.get(), nullptr, "", "");
		census.active = false;
		cpu.observeNativeTrace(&census);
#endif
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		cpu.setNativeCompilationProfiling(true);
#endif
		runtime.boot();
		require(runtime.history.mode == HistoryMode::Disabled, "comparison must run with history disabled");
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		const auto* image = cpu.rootThread()->currentFrame->executionImage;
#endif
		requireCompletion(cpu, cpu.runUntilDepth(0, grant));
		const auto setupCycles = static_cast<i64>(grant) - cpu.instructionBudgetRemaining;
		const auto returned = cpu.readCompletionValues();
		require(returned.size() == 1 && valueIsClosure(returned.get(0)), "Lua source chunk must return one benchmark function");
		const Value benchmark = returned.get(0);
		// Keep the returned closure reachable across completion-latch replacement.
		// This host root is outside the measurement and never read by the fixture.
		cpu.setGlobalByKey(cpu.stringPool().intern("__bmsx_compare_benchmark"), benchmark);
		const u32 closure = asClosure(benchmark, cpu.gcHeap());
		const auto binding = cpu.readClosureBinding(closure);
		std::vector<i64> warmupCycles(static_cast<size_t>(warmups));
		Value expected = valueNil();
		for (size_t warmup = 0; warmup < warmupCycles.size(); ++warmup) {
			cpu.beginCompletionCall(closure);
			requireCompletion(cpu, cpu.runUntilDepth(0, grant));
			warmupCycles[warmup] = static_cast<i64>(grant) - cpu.instructionBudgetRemaining;
			const auto value = checksum(cpu);
			if (warmup == 0) expected = value;
			else require(valuesEqual(expected, value), "warmup checksum changed; fixture must reset mutable state");
		}
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		const auto before = cpu.readNativeCompilationProfile();
		captureCode(*image, directory / "before");
#endif
		// The QEMU plugin counts all instructions between these host writes,
		// including the native gate, C++ helpers, interpreter and call boundary.
#if defined(BMSX_NATIVE_EXIT_TRACE)
		census.active = true; census.initial = true; census.entered = false; census.edge = {};
#endif
		marker("BMSX_COMPARE_BEGIN\n");
		cpu.beginCompletionCall(closure);
		const auto result = cpu.runUntilDepth(0, grant);
		marker("BMSX_COMPARE_END\n");
#if defined(BMSX_NATIVE_EXIT_TRACE)
		census.finish(); cpu.observeNativeTrace(nullptr);
#endif
		const auto measuredCycles = static_cast<i64>(grant) - cpu.instructionBudgetRemaining;
		requireCompletion(cpu, result);
		const auto actual = checksum(cpu);
		require(valuesEqual(expected, actual), "measured checksum differs from warmup");
		captureElfModules(directory, argv[0]);
		std::ostringstream report;
		report << std::setprecision(17) << "{\"architecture\":\"" << architecture()
			<< "\",\"history\":false,\"compilerWorker\":false,\"warmups\":" << warmups << ",\"cycleGrant\":" << grant
			<< ",\"benchmarkFunction\":" << binding.functionAddress
			<< ",\"checksum\":" << (valueIsInteger(actual) ? static_cast<double>(asInteger(actual)) : static_cast<double>(asFloat(actual)))
			<< ",\"checksumTag\":\"" << (valueIsInteger(actual) ? "integer" : "float32") << "\",\"checksumPayload\":" << valuePayload(actual)
			<< ",\"setupGuestCycles\":" << setupCycles << ",\"warmupGuestCycles\":[";
		for (size_t warmup = 0; warmup < warmupCycles.size(); ++warmup) {
			if (warmup) report << ',';
			report << warmupCycles[warmup];
		}
		report << "],\"measuredGuestCycles\":" << measuredCycles;
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		const auto after = cpu.readNativeCompilationProfile();
		captureCode(*image, directory);
		report << ",\"backend\":\"native-enabled\",\"beforeMeasurement\":";
		writeProfile(report, before);
		report << ",\"afterMeasurement\":";
		writeProfile(report, after);
		report << ",\"measurementPublishedRegions\":" << after.regionsPublished - before.regionsPublished
			<< ",\"measurementEvictedRegions\":" << after.capacityEvictedRegions - before.capacityEvictedRegions;
#else
		report << ",\"backend\":\"interpreter\"";
#endif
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
