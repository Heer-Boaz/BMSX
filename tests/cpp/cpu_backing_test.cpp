#include "machine/cpu/cpu.h"
#include "machine/devices/irq/controller.h"
#include "spec/bmsx/model.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include <algorithm>
#include <stdexcept>

static void checkBacking(bool relocate) {
	using namespace bmsx;
	test::Blua32TestImage image;
	const u8 fields[]{COP0_EBACKING, COP0_ECAPACITY, COP0_EBASIS, COP0_EDOMAIN, COP0_EPC};
	const u32 writes = relocate ? 5 : 0;
	image.text.resize((4 + writes) * INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::K1), 7, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::K1), 8, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	for (u32 i = 0; i < writes; ++i)
		writeInstruction(image.text, 3 + i, static_cast<u8>(OpCode::MTC0), i, fields[i], 0);
	writeInstruction(image.text, 3 + writes, static_cast<u8>(OpCode::RFE), 0, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 3}, {.firstWord = 3, .wordCount = 1 + writes}};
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
	if (relocate) {
		constexpr u32 backing = CPU_FIXED_VALUE_ADDRESS - 0x2000, capacity = 31, basis = 5;
		const u32 values[]{backing, capacity, basis, 1, pc + INSTRUCTION_BYTES};
		for (u32 i = 0; i < writes; ++i) {
			memory.writeRamRecordWord(CPU_EXCEPTION_VALUE_ADDRESS + 4 * i, values[i]);
			memory.writeRamRecordByte(CPU_EXCEPTION_VALUE_ADDRESS + 4 * CPU_EXCEPTION_VALUE_COUNT + i, static_cast<u8>(ValueTag::Integer));
		}
		if (cpu.run(128) != RunResult::Halted) throw std::runtime_error("RFE did not reach the replacement EPC");
		const auto state = cpu.captureRuntimeState();
		if (state.registerBacking != backing || state.registerCapacity != capacity || state.registerBase != basis
			|| cpu.activeCartridgeSlot() != 1 || state.exceptionActive || state.nmiActive
			|| memory.readRamRecordWord(backing + 4 * (basis + 7)) != 0 || memory.readRamRecordWord(backing + 4 * (basis + 8)) != 1
			|| memory.readRamRecordByte(backing + 4 * capacity + basis + 8) != static_cast<u8>(ValueTag::Integer))
			throw std::runtime_error("RFE did not install the complete replacement descriptor");
		return;
	}
	cpu.run(1);
	if (cpu.pc() != pc || cpu.captureRuntimeState().registerBacking != CPU_FIXED_VALUE_ADDRESS
		|| !std::equal(before.begin(), before.end(), ram)) throw std::runtime_error("reset/entry/RFE altered physical RAM or lost return state");
	if (cpu.run(32) != RunResult::Halted || memory.readRamRecordWord(CPU_FIXED_VALUE_ADDRESS + 28) != 1)
		throw std::runtime_error("resumed instruction did not write its physical register");
}

int main() {
	checkBacking(false);
	checkBacking(true);
}
