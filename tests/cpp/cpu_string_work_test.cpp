#include "machine/cpu/cpu.h"
#include "machine/cpu/jit/runtime/block.h"
#include "machine/devices/irq/controller.h"
#include "machine/devices/dma/controller.h"
#include "machine/scheduler/device.h"
#include "machine/memory/memory.h"
#include "spec/blua32/image_format.h"
#include "spec/bmsx/model.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include "support/cpu_execution_parity.h"
#include "support/bytecode_writer.h"
#include <array>
#include <iostream>
#include <stdexcept>
#include <tuple>
#include <utility>

namespace {
using namespace bmsx;
void require(bool condition, const char* message) { if (!condition) throw std::runtime_error(message); }
struct CpuMachine {
	test::Blua32TestRom rom;
	Memory memory;
	IrqController irq;
	ExecutionAddressSpace addresses;
	CPU cpu;
	CpuMachine(const test::Blua32TestImage& image, bool scalar, std::optional<CartridgeCardMedia> cartridge = std::nullopt)
		: rom(test::encodeBlua32TestRom(RomImageDomain::System, image))
		, memory(MemoryInit{rom.bytes, cartridge}, PSX_MACHINE_SPEC.ramBytes)
		, irq(memory), addresses(memory), cpu(memory, irq, addresses) {
		cpu.reset();
		if (scalar) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
	}
	// A pass ends before a JMP back to the entry: the next pass funds that JMP first.
	CallFrame& restart() {
		if (cpu.readFramePc(0) != rom.textAddress)
			require(cpu.run(BASE_CYCLES[static_cast<u8>(OpCode::JMP)]) == RunResult::Yielded && cpu.readFramePc(0) == rom.textAddress,
				"the JMP after a pass returns to the entry");
		return *cpu.activeThread()->currentFrame;
	}
};

void logicalStringWork(bool scalar, OpCode op, Bc bc) {
	test::Blua32TestImage image;
	image.text.resize(4 * INSTRUCTION_BYTES);
	writeABC(image.text, 0, bc, 0, 1, 2);
	for (int i = 1; i < 4; ++i) writeAJ(image.text, i, Bc::JMP, 0, -1 - i);
	image.functions = {{.firstWord = 0, .wordCount = 4, .maxStack = 8}};
	CpuMachine machine(image, scalar);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if (!scalar) machine.cpu.prepareSystemNativeCode();
#endif
	for (int repeat = 0; repeat < 6; ++repeat) {
		auto& frame = machine.restart();
		const std::string prefix(repeat % 2 ? 1024 : 0, 'x');
		const auto right = prefix + std::string("a😀雪\0", 9);
		const std::string left = repeat % 3 == 2 ? right : prefix + (repeat % 3 == 1 ? "a😀雪" : "z😀雪");
		frame.registers.set(1, valueString(machine.cpu.stringPool().intern(left)));
		frame.registers.set(2, valueString(machine.cpu.stringPool().intern(right)));
		machine.cpu.run(1);
		const int cycles = BASE_CYCLES[static_cast<u8>(op)];
		require(machine.cpu.instructionBudgetRemaining == 1 - cycles, "logical text work charges agree on cold and warm native paths");
		if (op == OpCode::CONCAT || op == OpCode::CONCATN) {
			require(machine.cpu.stringPool().toString(asStringId(frame.registers.get(0))) == left + right, "concatenation preserves all input bytes, including NUL");
		} else {
			const bool matched = op == OpCode::LT ? left < right : op == OpCode::LE ? left <= right : left == right;
			const int words = matched ? 2 : 1;
			require(frame.pc() == machine.rom.textAddress + words * INSTRUCTION_BYTES, "a charged comparison keeps its exact skip boundary");
		}
	}
}

void openSelectPlacesAliasedResults(bool scalar) {
	for (const u8 wanted : {0, 1, 2, 6}) {
		test::Blua32TestImage image;
		image.text.resize(2 * INSTRUCTION_BYTES);
		writeABC(image.text, 0, Bc::CALL, 0, 0, wanted);
		writeAJ(image.text, 1, Bc::JMP, 0, -2);
		image.functions = {{.firstWord = 0, .wordCount = 2, .maxStack = 8}};
		CpuMachine machine(image, scalar);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		if (!scalar) machine.cpu.prepareSystemNativeCode();
#endif
		const auto number = valueFloat(9.25f);
		for (const bool countMode : {false, true}) {
			auto& frame = machine.restart();
			frame.registers.set(0, machine.cpu.createBuiltinFunction(BuiltinFunctionId::Select));
			frame.registers.set(1, countMode ? valueString(machine.cpu.stringPool().intern("#")) : valueInteger(-2));
			frame.registers.set(2, valueBool(true));
			frame.registers.set(3, number);
			frame.registers.set(4, valueBool(false));
			frame.setTop(5);
			const int produced = countMode ? 1 : 2;
			const int placed = wanted ? wanted - 1 : produced;
			const int cost = BASE_CYCLES[static_cast<u8>(OpCode::CALL)] +
				BUILTIN_CYCLES[static_cast<size_t>(BuiltinFunctionId::Select)];
			require(machine.cpu.run(cost) == RunResult::Yielded &&
				machine.cpu.instructionBudgetRemaining == 0 && machine.cpu.readFramePc(0) == machine.rom.textAddress + INSTRUCTION_BYTES,
				"select places its results before yielding on its exact grant");
			// Only an open request (C=0) is a MULTRES producer.
			if (!wanted) require(frame.top() == placed, "select publishes the selected count, not the argument top");
			for (int i = 0; i < placed; ++i) {
				const Value expected = i >= produced ? valueNil() : countMode ? valueInteger(3) : i == 0 ? number : valueBool(false);
				require(test::samePublishedValue(frame.registers.get(i), expected), "open select preserves values and pads only the requested tail");
			}
		}
#if defined(BMSX_NATIVE_GATE_PROFILE)
		if (!scalar) require(machine.cpu.nativeGateProfile().builtinAttempts == 2 &&
			machine.cpu.nativeGateProfile().builtinDeclines == 0, "both open select calls complete as native leaves");
#endif
	}
}

} // namespace
int main() {
	try {
		for (const bool scalar : {true, false}) {
			for (const auto [op, bc] : {std::pair{OpCode::CONCAT, Bc::CONCAT}, std::pair{OpCode::CONCATN, Bc::CONCATN},
				std::pair{OpCode::LT, Bc::NLTVV}, std::pair{OpCode::LE, Bc::NLEVV}, std::pair{OpCode::EQ, Bc::NEVV}})
				logicalStringWork(scalar, op, bc);
			openSelectPlacesAliasedResults(scalar);
		}
		std::cout << "String operation cycles and builtin demand passed\n";
		return 0;
	} catch (const std::exception& error) { std::cerr << error.what() << '\n'; return 1; }
}
