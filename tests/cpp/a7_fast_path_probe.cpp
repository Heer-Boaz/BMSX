#include "machine/cpu/cpu.h"
#include "machine/cpu/decoded_instruction.h"
#include "machine/cpu/jit/compiler.h"
#include "machine/devices/irq/controller.h"
#include "machine/memory/memory.h"
#include "spec/bmsx/model.h"

#include <array>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <numeric>
#include <stdexcept>
#include <string>
#include <unistd.h>

namespace {
using namespace bmsx;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

struct Machine {
	Memory memory{MemoryInit{}, PSX_MACHINE_SPEC.ramBytes};
	IrqController irq{memory};
	ExecutionAddressSpace addresses{memory};
	CPU cpu{memory, irq, addresses};
};

DecodedInstruction row(OpCode op, u16 a = 0, i16 b = 0, i16 c = 0) {
	DecodedInstruction instruction{};
	instruction.op = static_cast<u8>(op);
	instruction.a = a; instruction.b = b; instruction.c = c;
	instruction.width = 1; instruction.baseCycles = BASE_CYCLES[instruction.op];
	return instruction;
}

std::string perfMapPath() { return "/tmp/perf-" + std::to_string(getpid()) + ".map"; }

// Use the existing perf-map diagnostic to locate the generated allocation.
// No executable pointer or inspection API is added to the production runtime.
void dump(const NativeBlock& block, const std::filesystem::path& directory, const char* name) {
	block.region->recordPerfMap(SYSTEM_EXECUTION_DOMAIN_ID, 0, block.firstPc);
	std::ifstream map(perfMapPath());
	std::uintptr_t address = 0, candidate = 0;
	size_t bytes = 0;
	std::string symbol;
	while (map >> std::hex >> candidate >> bytes >> symbol) address = candidate;
	require(address != 0 && bytes == block.region->codeBytes, "perf map identifies the complete generated allocation");
	std::ofstream binary(directory / (std::string(name) + ".bin"), std::ios::binary);
	binary.write(reinterpret_cast<const char*>(address), static_cast<std::streamsize>(bytes));
	require(static_cast<bool>(binary), "generated machine code was saved");
	std::cout << name << '\t' << std::dec << bytes << " bytes\t" << symbol << '\n';
}

template<size_t N>
auto compile(Machine& machine, std::array<DecodedInstruction, N>& decoded, u32 pc,
	bool history = false, NativeCompileSpecializations specializations = {}) {
	std::array<NativeBlockInstruction, N> source;
	for (size_t i = 0; i != N; ++i) source[i] = {&decoded[i], pc + static_cast<u32>(i) * INSTRUCTION_BYTES};
	decoded.back().setBx(pc + 0x100u);
	const std::array runs{NativeBlockSource{source}};
	auto blocks = NativeCompiler{}.compile(runs,
		NativeCodeBindings(machine.memory, machine.cpu.stringPool(), nullptr, {}, history), {}, specializations);
	require(blocks.size() == 1, "probe has one native source owner");
	return blocks;
}

template<size_t N>
int charge(const std::array<DecodedInstruction, N>& decoded) {
	return std::accumulate(decoded.begin(), decoded.end(), 0,
		[](int total, const DecodedInstruction& instruction) { return total + instruction.baseCycles; });
}

void numeric(Machine& machine, const std::filesystem::path& directory, bool floating) {
	std::array decoded{
		row(OpCode::MOV, 0, 4, static_cast<i16>(floating ? ValueMoveKind::FloatFromBits : ValueMoveKind::FloatBits)),
		floating ? row(OpCode::ADD, 1, 0, 0) : row(OpCode::K1, 1),
		row(floating ? OpCode::MUL : OpCode::ADD, 2, 0, 1),
		row(floating ? OpCode::SUB : OpCode::ADD, 3, 2, floating ? 1 : 2),
		row(OpCode::JMP),
	};
	auto blocks = compile(machine, decoded, floating ? 0x2000u : 0x1000u);
	ValueSlots registers(5);
	registers.set(4, floating ? valueInteger(0x3fc00000) : valueFloat(1.0f));
	NativeBlockRunState state{.heap = &machine.cpu.gcHeap(), .remainingCycles = charge(decoded)};
	const auto* exit = blocks[0]->run(registers.view(), state);
	require(exit == &blocks[0]->terminal && state.remainingCycles == 0, "numeric chain reaches its charged terminal");
	require(registers.get(3) == (floating ? valueFloat(1.5f) : valueInteger(0x7f000002)), "numeric chain preserves results");
	dump(*blocks[0], directory, floating ? "float-chain" : "integer-chain");
}

void linearChunks(Machine& machine, const std::filesystem::path& directory) {
	constexpr size_t additions = 70;
	std::array<DecodedInstruction, additions + 3> decoded;
	decoded[0] = row(OpCode::K1, 0); decoded[1] = row(OpCode::K1, 1);
	for (size_t i = 0; i != additions; ++i) decoded[i + 2] = row(OpCode::ADD, 0, 0, 1);
	decoded.back() = row(OpCode::JMP); decoded.back().setBx(0x8000u);
	std::array<NativeBlockInstruction, decoded.size()> source;
	for (size_t i = 0; i != decoded.size(); ++i)
		source[i] = {&decoded[i], 0x5000u + static_cast<u32>(i) * INSTRUCTION_BYTES};
	const std::array runs{
		NativeBlockSource{std::span(source).first(NATIVE_BLOCK_MAX_INSTRUCTIONS)},
		NativeBlockSource{std::span(source).subspan(NATIVE_BLOCK_MAX_INSTRUCTIONS), nullptr, false},
	};
	auto blocks = NativeCompiler{}.compile(runs,
		NativeCodeBindings(machine.memory, machine.cpu.stringPool(), nullptr, {}, false));
	require(blocks.size() == 2 && !blocks[1]->publicEntry, "the long chain has one public entry and a private compiler chunk");
	ValueSlots registers(2);
	NativeBlockRunState state{.heap = &machine.cpu.gcHeap(), .remainingCycles = charge(decoded)};
	const auto* exit = blocks[0]->run(registers.view(), state);
	require(exit == &blocks[1]->terminal && state.remainingCycles == 0 && state.registerTop == 2
		&& registers.get(0) == valueInteger(additions + 1), "private chunks share one complete charged grant");
	dump(*blocks[0], directory, "linear-chunks");
}

void fields(Machine& machine, const std::filesystem::path& directory, bool history) {
	const auto key = machine.cpu.stringPool().intern("probe-field");
	auto table = machine.cpu.createTable(0, 128);
	const int prediction = table.setStringKey(key, valueInteger(41));
	std::array decoded{row(OpCode::GETFIELD, 1, 0, 0), row(OpCode::SETFIELD, 0, 0, 2),
		row(OpCode::GETFIELD, 3, 0, 0), row(OpCode::JMP)};
	for (size_t i = 0; i != 3; ++i) decoded[i].tableCacheSlot() = prediction;
	const std::array literals{NativeImageConstant{0, valueString(key)}};
	auto blocks = compile(machine, decoded, history ? 0x4000u : 0x3000u, history, {.imageConstants = literals});
	ValueSlots constants(1), registers(4);
	constants.set(0, valueString(key));
	registers.set(0, valueTable(table.address())); registers.set(2, valueInteger(42));
	auto& watches = machine.memory.ramWriteWatches();
	if (history) watches.armHistoryWrites();
	else watches.disarmHistoryWrites();
	NativeBlockRunState state{.constants = constants.view(), .heap = &machine.cpu.gcHeap(), .remainingCycles = charge(decoded)};
	const auto* exit = blocks[0]->run(registers.view(), state);
	require(exit == &blocks[0]->terminal && state.remainingCycles == 0, "field hits reach the charged terminal without helper exits");
	require(registers.get(1) == valueInteger(41) && registers.get(3) == valueInteger(42)
		&& table.getStringKey(key) == valueInteger(42), "field hit/store preserve values");
	dump(*blocks[0], directory, history ? "fields-history-on" : "fields-history-off");
	watches.disarmHistoryWrites();
}
} // namespace

int main(int argc, char** argv) {
	try {
		require(argc == 2, "usage: bmsx_a7_fast_path_probe OUTPUT_DIRECTORY");
		const std::filesystem::path directory(argv[1]);
		std::filesystem::create_directories(directory);
		std::filesystem::remove(perfMapPath());
		Machine machine;
		numeric(machine, directory, false); numeric(machine, directory, true);
		linearChunks(machine, directory);
		fields(machine, directory, false); fields(machine, directory, true);
		std::filesystem::remove(perfMapPath());
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
