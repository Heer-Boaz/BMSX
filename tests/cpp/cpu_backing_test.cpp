#include "machine/cpu/cpu.h"
#include "machine/devices/irq/controller.h"
#include "spec/bmsx/model.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include <algorithm>
#include <stdexcept>

int main() {
	using namespace bmsx;
	test::Blua32TestImage image;
	image.text.resize(3 * INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::K1), 7, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::RFE), 0, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 2}, {.firstWord = 2, .wordCount = 1}};
	image.exceptionFunctionIndex = 1;
	image.mappedCode = false;
	auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
	rom.bytes.resize((rom.bytes.size() + MAPPED_PAGE_BYTE_MASK) & ~size_t{MAPPED_PAGE_BYTE_MASK});
	Memory memory(MemoryInit{rom.bytes, test::cartridgeSlots()}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory);
	ExecutionAddressSpace addresses(memory);
	CPU cpu(memory, irq, addresses);
	auto* ram = memory.ramData();
	std::fill(ram + 0x3fc880, ram + 0x3fd900, 0x75);
	const std::vector<u8> before(ram, ram + memory.ramByteCount());
	cpu.reset();
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	cpu.prepareSystemNativeCode();
#endif
	const auto pc = cpu.pc();
	cpu.requestNonMaskableInterrupt();
	if (!cpu.enterPendingInterrupt() || cpu.captureRuntimeState().registerBacking != CPU_EXCEPTION_VALUE_ADDRESS)
		throw std::runtime_error("NMI did not select exception backing");
	cpu.run(1);
	if (cpu.pc() != pc || cpu.captureRuntimeState().registerBacking != CPU_FIXED_VALUE_ADDRESS
		|| !std::equal(before.begin(), before.end(), ram)) throw std::runtime_error("reset/entry/RFE altered physical RAM or lost return state");
	if (cpu.run(32) != RunResult::Halted || memory.readRamRecordWord(CPU_FIXED_VALUE_ADDRESS + 28) != 1)
		throw std::runtime_error("resumed instruction did not write its physical register");
}
