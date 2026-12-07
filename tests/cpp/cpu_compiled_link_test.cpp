#include "machine/cpu/cpu.h"
#include "machine/devices/irq/controller.h"
#include "spec/bmsx/model.h"
#include "support/blua32_test_rom.h"
#include "support/bytecode_writer.h"
#include "support/cartridge_fixture.h"
#include "support/cpu_execution_parity.h"
#include "support/ram_function.h"

#include <iostream>
#include <stdexcept>

namespace {
using namespace bmsx;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

// A warmed branch can later see the other outcome. Both branches share a
// loop backedge and an observable value; neither branch needs a public entry.
void loopChangesPath(bool scalar, bool inRam) {
	test::Blua32TestImage image;
	image.text.resize(8 * INSTRUCTION_BYTES);
	writeASD(image.text, 0, Bc::KSMI, 3, 1);
	writeASD(image.text, 1, Bc::KSMI, 4, 2);
	writeAD(image.text, 2, Bc::MOV, 5, 2);
	writeAJ(image.text, 3, Bc::JMPIF, 0, 2);
	writeABC(image.text, 4, Bc::ADDVV, 2, 2, 3);
	writeAJ(image.text, 5, Bc::JMP, 0, 1);
	writeABC(image.text, 6, Bc::SUBVV, 2, 2, 4);
	writeAJ(image.text, 7, Bc::JMP, 0, -6);
	image.functions = {{.firstWord=0, .wordCount=8, .maxStack=6}};
	const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image, inRam ? test::RAM_CODE_FIXTURE_BYTES : 0);
	Memory memory(MemoryInit{rom.bytes, test::cartridgeSlots()}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory);
	ExecutionAddressSpace addresses(memory);
	CPU cpu(memory, irq, addresses);
	cpu.reset();
	if (scalar) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
	const u32 pc = inRam ? DYNAMIC_RAM_BASE : rom.textAddress;
	if (inRam) {
		const u32 fn = test::installRamFunction(memory, image.text, 8, {.maxStack=6});
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, fn, pc);
	}
	const u32 head = pc + 2 * INSTRUCTION_BYTES;
	auto regs = cpu.activeThread()->currentFrame->registers;
	regs.set(0, valueBool(false));
	regs.set(2, valueInteger(0));
	constexpr int first = 512, second = 256;
	const int setup = 2 * BC_CYCLES[u8(Bc::KSMI)];
	const int common = BC_CYCLES[u8(Bc::MOV)] + BC_CYCLES[u8(Bc::JMPIF)] + BC_CYCLES[u8(Bc::JMP)];
	const int add = common + BC_CYCLES[u8(Bc::ADDVV)] + BC_CYCLES[u8(Bc::JMP)];
	const int sub = common + BC_CYCLES[u8(Bc::SUBVV)];
	const auto run = [&](int grant, int expected, int previous) {
		require(cpu.runUntilDepth(0, grant) == RunResult::Yielded && cpu.instructionBudgetRemaining == 0
			&& cpu.readFramePc(0) == head && cpu.readFrameRegister(0, 2) == valueInteger(expected)
			&& cpu.readFrameRegister(0, 5) == valueInteger(previous),
			"the funded loop follows the live branch, observes its own previous value and pays its actual work");
	};
	run(setup + first * add, first, first - 1);
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	if (!scalar) test::waitForNativeEntry(cpu, *cpu.activeThread()->currentFrame->code, head);
#endif
	const auto checkpoint = cpu.captureRuntimeState();
	const auto ram = memory.captureSaveState();
	regs.set(0, valueBool(true));
	run(second * sub, first - 2 * second, first - 2 * (second - 1));
	if (inRam) {
		writeABC(image.text, 6, Bc::ADDVV, 2, 2, 4);
		const u32 offset = 6 * INSTRUCTION_BYTES;
		memory.writeBytes(pc + offset, image.text.data() + offset, INSTRUCTION_BYTES);
		run(second * sub, first, first - 2);
	}
	memory.restoreSaveState(ram);
	cpu.restoreRuntimeState(checkpoint);
	cpu.activeThread()->currentFrame->registers.set(0, valueBool(true));
	run(second * sub, first - 2 * second, first - 2 * (second - 1));
}
} // namespace

int main() {
	try {
		for (bool inRam : {false, true}) for (bool scalar : {true, false}) loopChangesPath(scalar, inRam);
	} catch (const std::exception& error) { std::cerr << error.what() << '\n'; return 1; }
}
