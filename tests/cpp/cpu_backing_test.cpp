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

static void checkPairTransfer(bmsx::OpCode op, bool aligned, bmsx::u8 format = 0) {
	using namespace bmsx;
	test::Blua32TestImage image;
	image.text.resize(3 * INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(op), 0, 2, format);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::JMP), 0, 63, 63, 255);
	image.functions = {{.firstWord = 0, .wordCount = 2, .maxStack = 3}, {.firstWord = 2, .wordCount = 1}};
	image.exceptionFunctionIndex = 1;
	image.mappedCode = false;
	auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
	Memory memory(MemoryInit{rom.bytes, test::cartridgeSlots()}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory);
	ExecutionAddressSpace addresses(memory);
	CPU cpu(memory, irq, addresses);
	cpu.reset();
	constexpr u32 target = DYNAMIC_RAM_BASE + 0x100;
	const u32 address = target + (aligned ? 0u : 4u);
	constexpr u32 first = 0x87654321, second = 0xfedcba98;
	memory.writeRamRecordWord(CPU_FIXED_VALUE_ADDRESS, first);
	memory.writeRamRecordWord(CPU_FIXED_VALUE_ADDRESS + 4, second);
	memory.writeRamRecordWord(CPU_FIXED_VALUE_ADDRESS + 8, address);
	memory.writeRamRecordWord(target, 11);
	memory.writeRamRecordWord(target + 4, 22);
	cpu.run(BASE_CYCLES[static_cast<u8>(op)]);
	const auto state = cpu.captureRuntimeState();
	if (format != 0) {
		if (state.causeWord != CPU_CAUSE_CODE_RESERVED_INSTRUCTION
			|| memory.readRamRecordWord(target) != 11u || memory.readRamRecordWord(target + 4) != 22u)
			throw std::runtime_error("reserved memory format did not trap before touching RAM");
		return;
	}
	const bool load = op == OpCode::LOAD_PAIR;
	if (!aligned && (state.badAddressWord != address || state.causeWord !=
		(load ? CPU_CAUSE_CODE_ADDRESS_ERROR_LOAD : CPU_CAUSE_CODE_ADDRESS_ERROR_STORE)))
		throw std::runtime_error("misaligned pair did not report the address error");
	if (aligned && state.exceptionActive)
		throw std::runtime_error("aligned pair caused an exception");
	if (memory.readRamRecordWord(CPU_FIXED_VALUE_ADDRESS) != (aligned && load ? 11u : first)
		|| memory.readRamRecordWord(CPU_FIXED_VALUE_ADDRESS + 4) != (aligned && load ? 22u : second)
		|| memory.readRamRecordWord(target) != (aligned && !load ? first : 11u)
		|| memory.readRamRecordWord(target + 4) != (aligned && !load ? second : 22u))
		throw std::runtime_error("pair transfer altered the wrong backing words");
}

static void checkFloatDivisionAndReservedInstruction(bmsx::OpCode reserved) {
	using namespace bmsx;
	test::Blua32TestImage image;
	image.text.resize(2 * INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::FDIV), 0, 0, 1);
	writeInstruction(image.text, 1, static_cast<u8>(reserved), 63, 63, 63);
	image.functions = {{.firstWord = 0, .wordCount = 2, .maxStack = 2}};
	image.mappedCode = false;
	auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
	Memory memory(MemoryInit{rom.bytes, test::cartridgeSlots()}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory);
	ExecutionAddressSpace addresses(memory);
	CPU cpu(memory, irq, addresses);
	cpu.reset();
	memory.writeRamRecordWord(CPU_FIXED_VALUE_ADDRESS, 0x3f800000u);
	memory.writeRamRecordWord(CPU_FIXED_VALUE_ADDRESS + 4, 0x80000000u);
	cpu.run(BASE_CYCLES[static_cast<u8>(OpCode::FDIV)]);
	if (cpu.captureRuntimeState().exceptionActive || memory.readRamRecordWord(CPU_FIXED_VALUE_ADDRESS) != 0xff800000u)
		throw std::runtime_error("FDIV consumes raw bits and produces signed infinity without a trap");
	cpu.run(BASE_CYCLES[static_cast<u8>(reserved)]);
	if (cpu.captureRuntimeState().causeWord != CPU_CAUSE_CODE_RESERVED_INSTRUCTION)
		throw std::runtime_error("an instruction retired from the ISA must trap");
}

static void checkIntegerDivMod(bmsx::OpCode op, bool zero) {
	using namespace bmsx;
	test::Blua32TestImage image;
	image.text.resize(2 * INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(op), 0, 1, 2);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::JMP), 0, 63, 63, 255);
	image.functions = {{.firstWord = 0, .wordCount = 2, .maxStack = 3}};
	image.mappedCode = false;
	auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image);
	Memory memory(MemoryInit{rom.bytes, test::cartridgeSlots()}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory);
	ExecutionAddressSpace addresses(memory);
	CPU cpu(memory, irq, addresses);
	cpu.reset();
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	cpu.prepareSystemNativeCode();
#endif
	const auto pc = cpu.pc();
	constexpr auto base = CPU_FIXED_VALUE_ADDRESS;
	constexpr auto tags = base + 4 * CPU_FIXED_VALUE_COUNT;
	memory.writeRamRecordWord(base, 0x12345678);
	memory.writeRamRecordWord(base + 4, static_cast<u32>(-5));
	memory.writeRamRecordWord(base + 8, zero ? 0 : 2);
	memory.writeRamRecordByte(tags, static_cast<u8>(ValueTag::Float));
	memory.writeRamRecordByte(tags + 1, static_cast<u8>(ValueTag::Nil));
	memory.writeRamRecordByte(tags + 2, static_cast<u8>(ValueTag::True));
	cpu.run(BASE_CYCLES[static_cast<u8>(op)]);
	const auto state = cpu.captureRuntimeState();
	const auto expected = zero ? 0x12345678u : op == OpCode::MOD ? 1u : static_cast<u32>(-3);
	if (memory.readRamRecordWord(base) != expected || memory.readRamRecordByte(tags) != static_cast<u8>(ValueTag::Float))
		throw std::runtime_error("signed division/remainder must only update the raw destination word");
	if (zero && (state.causeWord != CPU_CAUSE_CODE_INTEGER_DIVIDE_BY_ZERO || state.epcWord != pc))
		throw std::runtime_error("word division/remainder by zero must trap on the issuing instruction");
}

int main() {
	checkBacking(false);
	checkBacking(true);
	for (const auto op : {bmsx::OpCode::RESERVED_14, bmsx::OpCode::RESERVED_1F, bmsx::OpCode::RESERVED_23, bmsx::OpCode::RESERVED_24, bmsx::OpCode::RESERVED_25, bmsx::OpCode::RESERVED_29, bmsx::OpCode::RESERVED_2A})
		checkFloatDivisionAndReservedInstruction(op);
	for (const auto op : {bmsx::OpCode::MOD, bmsx::OpCode::FLOORDIV}) {
		checkIntegerDivMod(op, false);
		checkIntegerDivMod(op, true);
	}
	using bmsx::MemoryAccessKind;
	using bmsx::OpCode;
	for (const auto op : {OpCode::LOAD_MEM, OpCode::LOAD_MEM_D, OpCode::STORE_MEM, OpCode::STORE_MEM_D})
		for (const auto format : {MemoryAccessKind::ReservedBinary32, MemoryAccessKind::ReservedBinary64})
			checkPairTransfer(op, true, static_cast<bmsx::u8>(format));
	checkPairTransfer(OpCode::STORE_MEM, true, static_cast<bmsx::u8>(MemoryAccessKind::Value));
	checkPairTransfer(OpCode::STORE_MEM_D, true, static_cast<bmsx::u8>(MemoryAccessKind::Value));
	for (const auto op : {bmsx::OpCode::LOAD_PAIR, bmsx::OpCode::STORE_PAIR}) {
		checkPairTransfer(op, true);
		checkPairTransfer(op, false);
	}
}
