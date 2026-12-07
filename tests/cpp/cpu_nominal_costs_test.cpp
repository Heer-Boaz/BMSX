#include "machine/cpu/cpu.h"
#include "machine/cpu/execution_image.h"
#include "machine/cpu/jit/runtime/block.h"
#include "machine/devices/irq/controller.h"
#include "spec/bmsx/model.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include "support/cpu_execution_parity.h"
#include "support/bytecode_writer.h"

#include <algorithm>
#include <array>
#include <iostream>
#include <stdexcept>
#include <vector>

namespace {
using namespace bmsx;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

struct Machine {
	test::Blua32TestRom rom;
	Memory memory;
	IrqController irq;
	ExecutionAddressSpace addresses;
	CPU cpu;

	Machine(const test::Blua32TestImage& image, bool scalar)
		: rom(test::encodeBlua32TestRom(RomImageDomain::System, image)),
		  memory(MemoryInit{rom.bytes, test::cartridgeSlots()}, PSX_MACHINE_SPEC.ramBytes),
		  irq(memory), addresses(memory), cpu(memory, irq, addresses) {
		cpu.reset();
		if (scalar) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0});
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
		else cpu.prepareSystemNativeCode();
#endif
	}
};

void expensiveInstructionDebtAndSkip() {
	for (const auto [op, price] : {std::pair{Bc::POWVV, 128}, std::pair{Bc::MODVV, 34},
		std::pair{Bc::DIVVV, 32}, std::pair{Bc::IDIVVV, 33}}) {
		test::Blua32TestImage image;
		image.text.resize(3 * INSTRUCTION_BYTES);
		writeABC(image.text, 0, op, 0, 1, 2);
		writeAD(image.text, 1, Bc::RET, 0, 2);
		image.functions = {{.firstWord=0, .wordCount=2, .maxStack=3}};
		Machine generated(image, false), scalar(image, true);
		const auto expected = op == Bc::POWVV ? valueFloat(8) : op == Bc::DIVVV ? valueFloat(2.0f / 3.0f)
			: valueInteger(op == Bc::MODVV ? 2 : 0);
		for (auto* m : {&generated, &scalar}) {
			auto regs = m->cpu.activeThread()->currentFrame->registers;
			regs.set(1, valueInteger(2));
			regs.set(2, valueInteger(3));
			const auto result = m->cpu.runUntilDepth(0, 1);
			const bool returned = result == RunResult::Halted;
			require(m->cpu.instructionBudgetRemaining == 1 - price - (returned ? 16 : 0),
				"one positive grant pays the full tariff for every completed instruction");
			if (!returned) {
				require(result == RunResult::Yielded && m->cpu.readFrameRegister(0, 0) == expected,
					"the completed arithmetic result is published before its successor");
				require(m->cpu.runUntilDepth(0, 0) == RunResult::Yielded, "no new work starts without credit");
				require(m->cpu.runUntilDepth(0, 16) == RunResult::Halted && m->cpu.instructionBudgetRemaining == 0,
					"the next funded grant pays just for RET");
			}
			require(m->cpu.readCompletionValues().get(0) == expected, "arithmetic produces the same result");
		}

		writeABC(image.text, 0, Bc::NEVV, 0, 1, 1);
		writeABC(image.text, 1, op, 0, 1, 2);
		writeAD(image.text, 2, Bc::RET, 0, 2);
		image.functions[0].wordCount = 3;
		for (const bool interpreted : {false, true}) {
			Machine m(image, interpreted);
			m.cpu.activeThread()->currentFrame->registers.set(0, valueInteger(17));
			require(m.cpu.runUntilDepth(0, 18) == RunResult::Halted && m.cpu.instructionBudgetRemaining == 0
				&& m.cpu.readCompletionValues().get(0) == valueInteger(17), "skipping an expensive instruction charges no work for it");
		}
	}
}

void creationAndCallWorkOnce() {
	test::Blua32TestImage image;
	image.text.resize(5 * INSTRUCTION_BYTES);
	writeABC(image.text, 0, Bc::NEWT, 0, 2, 3);
	writeAD(image.text, 1, Bc::RET, 0, 2);
	image.functions = {{.firstWord=0, .wordCount=2}};
	for (const bool interpreted : {false, true}) {
		Machine m(image, interpreted);
		require(m.cpu.runUntilDepth(0, 40) == RunResult::Halted && m.cpu.instructionBudgetRemaining == 0
			&& valueIsTable(m.cpu.readCompletionValues().get(0)), "a table allocation and its return pay 24 + 16");
	}
	writeAD(image.text, 0, Bc::CLOSURE, 0, 0);
	writeASD(image.text, 1, Bc::KSMI, 1, 7);
	writeABC(image.text, 2, Bc::CALL, 0, 2, 2);
	writeAD(image.text, 3, Bc::RET, 0, 2);
	writeAD(image.text, 4, Bc::RET, 0, 2);
	image.functions = {{.firstWord=0, .wordCount=4, .maxStack=2}, {.firstWord=4, .wordCount=1, .numParams=1}};
	image.closureRelocations = {{0, test::blua32TestFunctionAddress(RomImageDomain::System, 1)}};
	for (const bool interpreted : {false, true}) {
		Machine m(image, interpreted);
		require(m.cpu.runUntilDepth(0, 74) == RunResult::Halted && m.cpu.instructionBudgetRemaining == 0
			&& m.cpu.readCompletionValues().get(0) == valueInteger(7),
			"closure, explicit call, and both returns pay their issue tariffs once with no placement charge");
	}
}

void countedStoreReadinessAndPartialFault() {
	for (const bool fault : {false, true}) {
		test::Blua32TestImage image; image.text.resize(MAPPED_PAGE_BYTE_SIZE);
		writeABC(image.text, 0, Bc::STWORDS, 1, 0, 5);
		writeAD(image.text, 1, Bc::KSMI, 7, 1);
		writeAD(image.text, 2, Bc::HALT, 0, 0);
		writeAD(image.text, 3, Bc::RET, 0, 1);
		writeAD(image.text, 32, Bc::HALT, 0, 0);
		writeAJ(image.text, 33, Bc::JMP, 0, -2);
		image.functions = {{.firstWord=0, .wordCount=4, .maxStack=8}, {.firstWord=32, .wordCount=2}};
		image.exceptionFunctionIndex = 1;
		Machine generated(image, false), scalar(image, true);
		constexpr u32 port = IO_BASE + 0x5000u;
		struct Device { Memory* memory; bool ready; bool fault; std::vector<u32> words; };
		std::array<Device, 2> devices{{{&generated.memory, fault, fault, {}}, {&scalar.memory, fault, fault, {}}}};
		size_t index = 0;
		for (auto* m : {&generated, &scalar}) {
			auto& device = devices[index++];
			for (u32 word = 0; word < 5; ++word) {
				m->memory.mapIoWrite(port + 4u * word, &device, [](void* context, u32 address, u32 value, MappedBusSignals) {
					auto& d = *static_cast<Device*>(context); d.words.push_back(value);
					if (d.fault && address == port + 8u) d.memory->writeMappedU32LE(0xdead0000u, value);
				});
				m->memory.mapIoWriteReady(port + 4u * word, [](void* context, u32, MappedBusSignals) { return static_cast<Device*>(context)->ready; });
			}
			auto registers = m->cpu.activeThread()->currentFrame->registers;
			registers.set(0, valueInteger(port));
			for (int word = 0; word < 5; ++word) registers.set(1 + word, valueInteger(73 + word));
		}
		if (fault) {
			test::runFixedOffer(generated.cpu, scalar.cpu, 1);
			for (const auto* m : {&generated, &scalar}) require(m->cpu.instructionBudgetRemaining == -7
				&& m->cpu.readCauseWord() == CPU_CAUSE_CODE_DATA_BUS_ERROR && m->cpu.readEpcWord() == m->rom.textAddress,
				"a partial fault retains literal3+C=8 in full before the first word, not only the three completed writes");
			for (const auto& d : devices) require(d.words == std::vector<u32>{73, 74, 75}, "partial failure preserves only the ordered completed prefix");
		} else {
			require(test::runFixedOffer(generated.cpu, scalar.cpu, 1) == RunResult::Halted,
				"a not-ready counted instruction physically stalls");
			for (size_t n = 0; auto* m : {&generated, &scalar}) {
				require(m->cpu.instructionBudgetRemaining == -2 && m->cpu.readFramePc(0) == m->rom.textAddress && devices[n].words.empty(),
					"failed preflight pays only literal3 base and leaves every word uncommitted");
				devices[n++].ready = true; m->cpu.resumeMemoryWrite(port);
			}
			test::runFixedOffer(generated.cpu, scalar.cpu, 1);
			for (const auto* m : {&generated, &scalar}) require(m->cpu.instructionBudgetRemaining == -4
				&& m->cpu.readFramePc(0) == m->rom.textAddress + INSTRUCTION_BYTES && isNil(m->cpu.readFrameRegister(0, 7)),
				"retained retry pays five words once, not another base or the unexecuted successor");
			for (const auto& d : devices) require(d.words == std::vector<u32>{73, 74, 75, 76, 77}, "successful retry commits every admitted word exactly once");
		}
	}
}

} // namespace

int main() {
	try {
		expensiveInstructionDebtAndSkip(); creationAndCallWorkOnce(); countedStoreReadinessAndPartialFault();
		std::cout << "Nominal work-class cycle tests passed\n";
	} catch (const std::exception& error) { std::cerr << error.what() << '\n'; return 1; }
}
