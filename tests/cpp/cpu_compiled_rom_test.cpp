#include "common/endian.h"
#include "machine/cpu/cpu.h"
#include "machine/cpu/decoded_instruction.h"
#include "common/compiler.h"
#include "machine/cpu/jit/runtime/block.h"
#include "support/gc_heap_reference.h"
#include "support/native_region_fixture.h"
#include "machine/devices/dma/controller.h"
#include "machine/devices/irq/controller.h"
#include "machine/memory/memory.h"
#include "machine/scheduler/device.h"
#include "spec/blua32/cop0.h"
#include "spec/bmsx/io.h"
#include "spec/bmsx/model.h"
#include "spec/bmsx/rom_header.h"
#include "support/blua32_test_rom.h"
#include "support/closure_fixture.h"
#include "support/global_bank_reference.h"
#include "support/string_pool_reference.h"
#include "support/cartridge_fixture.h"
#include "support/cpu_execution_parity.h"
#include "support/managed_fixture.h"

#include <algorithm>
#include <array>
#include <iostream>
#include <stdexcept>

namespace {
using namespace bmsx;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

Value scalarLoad(Memory& memory, MemoryAccessKind kind, u32 address) {
	switch (kind) {
		case MemoryAccessKind::Word: return valueInteger(memory.readMappedWord(address));
		case MemoryAccessKind::U8: return valueInteger(memory.readMappedU8(address));
		case MemoryAccessKind::U16LE: return valueInteger(memory.readMappedU16LE(address));
		case MemoryAccessKind::U32LE: return valueInteger(memory.readMappedU32LE(address));
		case MemoryAccessKind::F32LE: return valueFloatBits(memory.readMappedU32LE(address));
		case MemoryAccessKind::F64LE: return valueFloat(static_cast<float>(memory.readMappedF64LE(address)));
	}
	BMSX_UNREACHABLE();
}

struct CpuMachine {
	Memory memory;
	IrqController irq;
	ExecutionAddressSpace addresses;
	CPU cpu;
	DeviceScheduler scheduler;
	DmaController dma;
	CpuMachine(const test::Blua32TestRom& rom, const CartridgeSocketMediaPair& slots, bool scalar)
		: memory(MemoryInit{rom.bytes, slots}, PSX_MACHINE_SPEC.ramBytes), irq(memory), addresses(memory)
		, cpu(memory, irq, addresses), scheduler(cpu), dma(memory, cpu, irq, scheduler) {
		memory.cartridgeController().connect(memory, irq, dma);
		test::seedManagedFixture(cpu, addresses);
		if (scalar) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
	}
};

void sparseCodeLookupPreservesPageOwners() {
	NativeCodeLookup lookup;
	DecodedInstructionPage first(MappedPageBinding{0, true, nullptr, {}}), second(MappedPageBinding{0, true, nullptr, {}});
	for (const u32 address : {0u, 0x003ffc00u, 0x00400000u, DYNAMIC_RAM_BASE, CART_ROM_BASE, 0xfffffc00u}) {
		require(!lookup.find(address, 0) && !lookup.find(address, 1), "an uncompiled page is absent from both socket banks");
		lookup.install(address, 0, first);
		require(lookup.find(address + MAPPED_PAGE_BYTE_SIZE - INSTRUCTION_BYTES, 0) == &first,
			"the sparse index preserves page identity across unsigned address and group boundaries");
		if (address < CART_ROM_BASE) {
			require(lookup.find(address, 1) == &first, "system ROM and main RAM have no socket-dependent identity");
		} else {
			require(!lookup.find(address, 1), "a cold cartridge socket does not alias the other socket's page");
			lookup.install(address, 1, second);
			require(lookup.find(address, 0) == &first && lookup.find(address, 1) == &second,
				"each cartridge socket owns distinct code at the same virtual address");
		}
	}
}

test::Blua32TestImage loadLoop(MemoryAccessKind kind, bool displaced = false) {
	test::Blua32TestImage image;
	image.text.resize(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(image.text, 1, static_cast<u8>(displaced ? OpCode::LOAD_MEM_D : OpCode::LOAD_MEM), 0, 1,
		static_cast<u8>(kind), displaced ? 255 : 0);
	writeInstruction(image.text, 2, static_cast<u8>(OpCode::ADD), 3, 0, 2);
	writeInstruction(image.text, 3, static_cast<u8>(OpCode::MOV), 5, 3, 0);
	writeInstruction(image.text, 4, static_cast<u8>(OpCode::JMP), 0, 63, 59, 255);
	writeInstruction(image.text, 5, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 5, .maxStack = 8}, {.firstWord = 5, .wordCount = 1}};
	image.exceptionFunctionIndex = 1;
	return image;
}

void directRomLoadsUseCurrentOwners() {
	std::vector<u8> systemBacking(73), slot0Backing(36), slot1Backing(46);
	auto system = std::span(systemBacking).subspan(1, 72);
	auto slot0 = std::span(slot0Backing).subspan(3, 33);
	auto slot1 = std::span(slot1Backing).subspan(5, 41);
	for (u32 i = 0; i < system.size(); ++i) system[i] = static_cast<u8>(i * 17u + 3u);
	for (u32 i = 0; i < slot0.size(); ++i) slot0[i] = static_cast<u8>(i * 7u + 11u);
	for (u32 i = 0; i < slot1.size(); ++i) slot1[i] = static_cast<u8>(i * 13u + 5u);
	// The same eight unaligned host bytes mean a raw signaling NaN to F32LE
	// and a negative NaN to F64LE, which rounds to the guest canonical Float.
	writeLE32(slot0.data() + 4, 0x7fa12345u);
	writeLE32(slot0.data() + 8, 0xfff80000u);
	writeLE32(slot1.data() + 4, 0x80000000u);
	writeLE32(slot1.data() + 8, 0x3ff00000u);
	Memory memory(MemoryInit{system, test::cartridgeSlots(slot0, slot1)}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory);
	ExecutionAddressSpace addresses(memory);
	CPU cpu(memory, irq, addresses);
	DeviceScheduler scheduler(cpu);
	DmaController dma(memory, cpu, irq, scheduler);
	memory.cartridgeController().connect(memory, irq, dma);
	for (int format = 0; format <= 5; ++format) for (const bool displaced : {false, true}) {
		const auto kind = static_cast<MemoryAccessKind>(format);
		const u32 width = format == 1 ? 1u : format == 2 ? 2u : format == 5 ? 8u : 4u;
		DecodedInstruction load;
		load.op = static_cast<u8>(displaced ? OpCode::LOAD_MEM_D : OpCode::LOAD_MEM);
		load.a = 0; load.b = 1; load.c = format; load.setBx(displaced ? 255 : 0); load.width = 2; load.baseCycles = BASE_CYCLES[load.op];
		const std::array source{NativeBlockInstruction{&load, 0x1000}};
		const int charge = BASE_CYCLES[load.op] + (kind == MemoryAccessKind::F64LE ? 2 : 0);
		auto block = test::compileNative(source, memory, cpu.stringPool());
		for (const u32 select : {0xfffffffdu, 0x80000000u}) {
			memory.writeMappedWord(IO_CART_SELECT, select);
			for (const u32 address : {0u, 4u, 16u, CART_ROM_BASE, CART_ROM_BASE + 4u, CART_ROM_BASE + 24u}) {
				ValueSlots registers(2);
				registers.set(1, valueInteger(address - static_cast<u32>(load.bx()) * 4u));
				NativeBlockRunState run{};
				run.remainingCycles = charge;
				require(block->run(registers.view(), run) == &block->terminal && run.remainingCycles == 0
					&& registers.get(0) == scalarLoad(memory, kind, address), "backed system and cartridge ROM reads stay in the native block");
			}
		}
		for (u32 address : {SYSTEM_ROM_SIZE - 4u, 72u, CART_ROM_BASE + 32u, CART_ROM_END - 4u}) {
			ValueSlots registers(2);
			registers.set(0, valueInteger(73));
			registers.set(1, valueInteger(address - static_cast<u32>(load.bx()) * 4u));
			const bool backed = address >= CART_ROM_BASE && address < CART_ROM_END
				&& address - CART_ROM_BASE + width <= slot0.size();
			NativeBlockRunState run{};
			run.remainingCycles = charge;
			const auto* exit = block->run(registers.view(), run);
			require((exit == &block->terminal) == backed, "short tails and logical boundary crossings use the ordered bus owner");
			if (!backed) require(registers.get(0) == valueInteger(73) && exit->exit == NativeBlockExit::ReadMemory
				&& registers.get(1) == valueInteger(address - static_cast<u32>(load.bx()) * 4u),
				"a ROM side exit preserves its raw address and has not committed its destination");
		}
		load.a = load.b;
		const std::array aliasSource{NativeBlockInstruction{&load, 0x1000}};
		auto alias = test::compileNative(aliasSource, memory, cpu.stringPool());
		ValueSlots registers(2);
		registers.set(1, valueInteger(CART_ROM_BASE + 4u - load.bx() * 4u));
		NativeBlockRunState run{};
		run.remainingCycles = charge;
		require(alias->run(registers.view(), run) == &alias->terminal
			&& registers.get(1) == scalarLoad(memory, kind, CART_ROM_BASE + 4u), "ROM loads can replace the address register");
	}
}

void romReplacementAndSelectionKeepRamCode() {
	constexpr u32 data = 0x800u;
	auto image = loadLoop(MemoryAccessKind::Word);
	writeInstruction(image.text, 5, static_cast<u8>(OpCode::RFE), 0, 0, 0);
	auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image, test::RAM_CODE_FIXTURE_BYTES);
	rom.bytes.resize(0x1000);
	writeLE32(rom.bytes.data() + data, 11);
	std::vector<u8> slot0(16), slot1(16);
	writeLE32(slot0.data(), 22); writeLE32(slot1.data(), 33);
	for (const bool scalar : {false, true}) {
		CpuMachine machine(rom, test::cartridgeSlots(slot0, slot1), scalar);
		auto& cpu = machine.cpu;
		machine.memory.writeBytes(DYNAMIC_RAM_BASE, image.text.data(), image.text.size());
		auto& frame = *cpu.activeThread()->frameAtDepth(0);
		frame.registers.set(1, valueInteger(data)); frame.registers.set(2, valueInteger(1));
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, rom.functionAddresses[0], DYNAMIC_RAM_BASE);
		cpu.runUntilDepth(0, 1000);
		auto& page = *frame.decodedPage;
		if (!scalar) test::waitForNativeEntry(cpu, page, 0);
		const NativeBlock* block = scalar ? nullptr : page.nativeBlocks->entries[0].get();
		if (!scalar) require(block && block->sourceWords == 5, "ROM and arithmetic share an actual native RAM entry");
		auto replacement = rom.bytes;
		writeLE32(replacement.data() + data, 44);
		machine.memory.installSystemRom(replacement);
		cpu.runUntilDepth(0, 9);
		require(frame.registers.get(0) == valueInteger(44), "RAM code reads newly installed system ROM without a stale pointer");
		if (!scalar) require(page.nativeBlocks->entries[0].get() == block, "data replacement does not retire independent RAM code");
		frame.registers.set(1, valueInteger(CART_ROM_BASE));
		for (u32 select : {0xfffffffeu, 0xffffffffu, 0u, 1u}) {
			machine.memory.writeMappedWord(IO_CART_SELECT, select);
			cpu.runUntilDepth(0, 9);
			require(frame.registers.get(0) == valueInteger((select & 1u) != 0u ? 33 : 22), "ROM reads consume the raw data SELECT latch, masking only bit zero");
		}
		writeLE32(replacement.data() + data, 55);
		machine.memory.cartridgeController().installRom(1, std::span<const u8>(replacement).subspan(data, 16));
		cpu.runUntilDepth(0, 9);
		require(frame.registers.get(0) == valueInteger(55), "selected cartridge ROM replacement updates its existing storage identity");
		if (!scalar) require(page.nativeBlocks->entries[0].get() == block, "cartridge ROM replacement preserves unrelated RAM code");
		const std::array<u8, 3> tail{0x55, 0x33, 0x11};
		machine.memory.cartridgeController().installRom(1, tail);
		cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, rom.functionAddresses[0], DYNAMIC_RAM_BASE);
		const auto oldTop = frame.readWindow(FrameField::Top);
		require(cpu.runUntilDepth(0, BASE_CYCLES[static_cast<u8>(OpCode::LOAD_MEM)]) == RunResult::Yielded
			&& cpu.readCauseWord() == CPU_CAUSE_CODE_DATA_BUS_ERROR && cpu.readEpcWord() == DYNAMIC_RAM_BASE,
			"existing native code discovers a shortened ROM and takes the data-bus exception at the WIDE head");
		require(frame.registers.get(0) == valueInteger(55) && frame.readWindow(FrameField::Top) == oldTop
			&& machine.memory.readIoU32(IO_SYS_BUS_FAULT_CODE) == BUS_FAULT_UNMAPPED
			&& machine.memory.readIoU32(IO_SYS_BUS_FAULT_ADDR) == CART_ROM_BASE
			&& machine.memory.readIoU32(IO_SYS_BUS_FAULT_ACCESS) == (BUS_FAULT_ACCESS_READ | BUS_FAULT_ACCESS_WORD),
			"the unbacked word is not committed and retains the ordinary physical read address and width");
		const auto state = machine.memory.cartridgeController().captureState();
		machine.memory.cartridgeController().reset();
		require(cpu.runUntilDepth(1, 20) == RunResult::Halted, "RFE restores the interrupted RAM-code window");
		cpu.runUntilDepth(0, 9);
		require(frame.registers.get(0) == valueInteger(22), "reset changes data selection without recreating the native entry");
		machine.memory.cartridgeController().restoreState(state);
		machine.memory.cartridgeController().installRom(1, std::span<const u8>(replacement).subspan(data, 16));
		cpu.runUntilDepth(0, 9);
		require(frame.registers.get(0) == valueInteger(55), "existing native code readmits a complete read after media growth");
		if (!scalar) require(page.nativeBlocks->entries[0].get() == block,
			"changing the selected data range never needs to retire the independent native RAM code");
	}
}

void tailsAndShortBudgetsAgree() {
	for (int format = 0; format <= 5; ++format) for (const bool displaced : {false, true}) {
		const auto kind = static_cast<MemoryAccessKind>(format);
		auto image = loadLoop(kind, displaced);
		writeInstruction(image.text, 5, static_cast<u8>(OpCode::RFE), 0, 0, 0);
		auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image, test::RAM_CODE_FIXTURE_BYTES);
		rom.bytes.resize(0x803); rom.bytes[0x800] = 0x55; rom.bytes[0x801] = 0x33; rom.bytes[0x802] = 0x11;
		std::vector<u8> card{0x55, 0x33, 0x11};
		CpuMachine native(rom, test::cartridgeSlots(card), false), scalar(rom, test::cartridgeSlots(card), true);
		for (auto* machine : {&native, &scalar}) {
			auto& frame = *machine->cpu.activeThread()->frameAtDepth(0);
			frame.registers.set(1, valueInteger(DYNAMIC_RAM_BASE + 0x1000u - (displaced ? 1020u : 0u)));
			frame.registers.set(2, valueInteger(1));
			machine->cpu.runUntilDepth(0, 1000);
		}
		for (u32 address : {0x800u, 0x804u, CART_ROM_BASE, CART_ROM_BASE + 4u}) for (int grant = 1; grant <= 17; ++grant) {
			for (auto* machine : {&native, &scalar}) {
				machine->cpu.activeThread()->frameAtDepth(0)->registers.set(1, valueInteger(address - (displaced ? 1020u : 0u)));
				machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, rom.functionAddresses[0], rom.textAddress);
			}
			test::runCpuParity(native.cpu, scalar.cpu, grant);
			require(native.cpu.readFrameRegister(0, 0) == scalar.cpu.readFrameRegister(0, 0)
				&& native.cpu.readFrameRegister(0, 5) == scalar.cpu.readFrameRegister(0, 5)
				&& native.cpu.readFramePc(0) == scalar.cpu.readFramePc(0) && native.cpu.lastPc == scalar.cpu.lastPc,
				"ROM backing faults, WIDE extents and every short grant agree with scalar execution");
			require(native.memory.readBusFaultSequence() == scalar.memory.readBusFaultSequence()
				&& native.memory.readIoU32(IO_SYS_BUS_FAULT_ADDR) == scalar.memory.readIoU32(IO_SYS_BUS_FAULT_ADDR),
				"executable tiers attempt the same bus accesses");
			for (auto* machine : {&native, &scalar}) {
				if (machine->cpu.getFrameDepth() > 1u)
					require(machine->cpu.runUntilDepth(1, 20) == RunResult::Halted, "each trial returns from its exception");
				machine->memory.writeMappedWord(IO_SYS_BUS_FAULT_ACK, 1u);
			}
		}
	}
}

void romDoublesFaultAtTheFirstUnbackedWord() {
	auto rom = test::encodeBlua32TestRom(RomImageDomain::System, loadLoop(MemoryAccessKind::F64LE), test::RAM_CODE_FIXTURE_BYTES);
	const u32 data = (static_cast<u32>(rom.bytes.size()) + 3u) & ~3u;
	rom.bytes.resize(data + 7u);
	writeLE32(rom.bytes.data() + data, 0x12345678u);
	const std::array<u8, 7> cartridge{1, 2, 3, 4, 5, 6, 7};
	const CartridgeSocketMediaPair slots{CartridgeCardMedia{cartridge, 7u, false}, std::nullopt};
	for (const bool scalar : {false, true}) {
		struct Read { u32 address, slot, failingWord; };
		for (const auto [address, slot, failingWord] : std::array<Read, 5>{{
			{data, 0u, data + 4u},
			{data + 4u, 0u, data + 4u},
			{CART_ROM_BASE, 0u, CART_ROM_BASE + 4u},
			{CART_ROM_BASE, 1u, CART_ROM_BASE},
			{CART_RAM_BASE, 0u, CART_RAM_BASE + 4u},
		}}) {
			CpuMachine machine(rom, slots, scalar);
			auto& cpu = machine.cpu;
			auto& frame = *cpu.activeThread()->frameAtDepth(0);
			frame.registers.set(1, valueInteger(DYNAMIC_RAM_BASE));
			frame.registers.set(2, valueInteger(1));
			cpu.runUntilDepth(0, 1000);
			if (!scalar) {
				const u32 word = (rom.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
				test::waitForNativeEntry(cpu, *frame.decodedPage, word);
			}
			machine.memory.writeMappedWord(IO_CART_SELECT, slot);
			frame.registers.set(0, valueInteger(73));
			frame.registers.set(1, valueInteger(address));
			frame.writeControl(FrameField::Top, 0);
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, rom.functionAddresses[0], rom.textAddress);
			require(cpu.runUntilDepth(0, 20) == RunResult::Halted && frame.registers.get(0) == valueInteger(73)
				&& frame.readWindow(FrameField::Top) == 0 && cpu.readEpcWord() == rom.textAddress
				&& cpu.readCauseWord() == CPU_CAUSE_CODE_DATA_BUS_ERROR,
				"F64 faults preserve the destination and top at the WIDE head");
			require(machine.memory.readBusFaultSequence() == 1u
				&& machine.memory.readIoU32(IO_SYS_BUS_FAULT_CODE) == BUS_FAULT_UNMAPPED
				&& machine.memory.readIoU32(IO_SYS_BUS_FAULT_ADDR) == failingWord
				&& machine.memory.readIoU32(IO_SYS_BUS_FAULT_ACCESS) == (BUS_FAULT_ACCESS_READ | BUS_FAULT_ACCESS_F64),
				"F64 reports the first unbacked word with its full access kind and stops there");
		}
	}
}

void dataSelectionDoesNotSelectInstructionFetch() {
	auto image = loadLoop(MemoryAccessKind::Word);
	test::Blua32TestImage launcher;
	launcher.text.resize(4 * INSTRUCTION_BYTES);
	writeInstruction(launcher.text, 0, static_cast<u8>(OpCode::LOADK), 0, 0, 0);
	writeInstruction(launcher.text, 1, static_cast<u8>(OpCode::LOAD_MEM), 0, 0, static_cast<u8>(MemoryAccessKind::Word));
	writeInstruction(launcher.text, 2, static_cast<u8>(OpCode::MTC0), 0, COP0_EXEC, 0);
	writeInstruction(launcher.text, 3, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	launcher.constants = {static_cast<i32>(CART_ROM_BASE + BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET)};
	launcher.functions = {{.firstWord = 0, .wordCount = 3}, {.firstWord = 3, .wordCount = 1}};
	launcher.exceptionFunctionIndex = 1;
	const auto system = test::encodeBlua32TestRom(RomImageDomain::System, launcher, test::RAM_CODE_FIXTURE_BYTES);
	auto cart0 = test::encodeBlua32TestRom(RomImageDomain::Cartridge, image, test::RAM_CODE_FIXTURE_BYTES);
	writeInstruction(image.text, 1, static_cast<u8>(OpCode::K0), 0, 0, 0);
	auto cart1 = test::encodeBlua32TestRom(RomImageDomain::Cartridge, image, test::RAM_CODE_FIXTURE_BYTES);
	cart0.bytes.resize(0x1000); cart1.bytes.resize(0x1000);
	writeLE32(cart0.bytes.data() + 0x800, 22); writeLE32(cart1.bytes.data() + 0x800, 33);
	for (const bool scalar : {false, true}) {
		CpuMachine machine(system, test::cartridgeSlots(cart0.bytes, cart1.bytes), scalar);
		// Enter through CP0.EXEC, establishing socket 0 before any cartridge fetch.
		machine.cpu.runUntilDepth(0, 7);
		auto& frame = *machine.cpu.activeThread()->frameAtDepth(0);
		require(frame.executionImage->executionDomainId == 0 && frame.readControl(bmsx::FrameField::Pc) == cart0.textAddress,
			"CP0.EXEC latches the selected instruction socket before cartridge execution");
		frame.registers.set(1, valueInteger(CART_ROM_BASE + 0x800)); frame.registers.set(2, valueInteger(1));
		machine.memory.writeMappedWord(IO_CART_SELECT, 1);
		machine.cpu.runUntilDepth(0, 1000);
		require(frame.registers.get(0) == valueInteger(33), "cold instruction fetch ignores the ordinary data selector");
		for (u32 select : {0u, 1u, 0xfffffffeu, 0xffffffffu}) {
			machine.memory.writeMappedWord(IO_CART_SELECT, select);
			machine.cpu.runUntilDepth(0, 9);
			require(frame.registers.get(0) == valueInteger((select & 1u) != 0u ? 33 : 22)
				&& frame.executionImage->executionDomainId == 0,
				"ordinary ROM loads follow SELECT while executable instructions stay on their own physical socket");
		}
	}
}

void warmContinuationsFollowInBlockMuxWrites() {
	test::Blua32TestImage image;
	image.text.resize(INSTRUCTION_BYTES);
	writeInstruction(image.text, 0, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	image.functions = {{.firstWord = 0, .wordCount = 1, .maxStack = 8}};
	const auto rom = test::encodeBlua32TestRom(RomImageDomain::System, image, test::RAM_CODE_FIXTURE_BYTES);
	std::array<std::vector<u8>, 2> cards;
	constexpr u32 second = MAPPED_PAGE_BYTE_SIZE / INSTRUCTION_BYTES;
	for (u32 slot = 0; slot < cards.size(); ++slot) {
		auto& code = cards[slot]; code.resize(2 * MAPPED_PAGE_BYTE_SIZE);
		writeInstruction(code, 0, static_cast<u8>(slot == 0u ? OpCode::K1 : OpCode::K0), 0, 0, 0);
		writeInstruction(code, 1, static_cast<u8>(OpCode::JMP), 0, 3, 62); // next page, +254 words
		writeInstruction(code, second, static_cast<u8>(OpCode::MOV), 3, 0, 0);
		writeInstruction(code, second + 1, static_cast<u8>(OpCode::STORE_MEM), 4, 2, static_cast<u8>(MemoryAccessKind::Word));
		writeInstruction(code, second + 2, static_cast<u8>(slot == 0u ? OpCode::K1 : OpCode::K0), 5, 0, 0);
		writeInstruction(code, second + 3, static_cast<u8>(OpCode::MOV), 6, 5, 0);
		writeInstruction(code, second + 4, static_cast<u8>(OpCode::JMP), 0, 59, 59, 255); // first page, -261 words
	}
	CpuMachine native(rom, test::cartridgeSlots(cards[0], cards[1]), false);
	CpuMachine scalar(rom, test::cartridgeSlots(cards[0], cards[1]), true);
	for (auto* machine : {&native, &scalar}) {
		auto& frame = *machine->cpu.activeThread()->frameAtDepth(0);
		frame.registers.set(2, valueInteger(IO_CART_SELECT));
#if defined(BMSX_NATIVE_COMPILER_WORKER)
		for (const u32 slot : {0u, 1u}) {
			machine->memory.writeMappedWord(IO_CART_SELECT, slot); frame.registers.set(4, valueInteger(slot));
			for (int visit = 0; visit < NATIVE_BLOCK_COMPILATION_THRESHOLD + 8; ++visit) {
				machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, rom.functionAddresses[0], CART_ROM_BASE + MAPPED_PAGE_BYTE_SIZE + 2u * INSTRUCTION_BYTES);
				machine->cpu.runUntilDepth(0, 1);
			}
			if (machine == &native) test::waitForNativeEntry(machine->cpu, *frame.decodedPage, 2);
		}
#endif
		for (const u32 slot : {0u, 1u}) {
			machine->memory.writeMappedWord(IO_CART_SELECT, slot); frame.registers.set(4, valueInteger(slot));
			machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, rom.functionAddresses[0], CART_ROM_BASE);
			machine->cpu.runUntilDepth(0, 10000);
		}
	}
	const auto& lookup = *native.cpu.activeThread()->frameAtDepth(0)->executionImage->nativeCodeLookup;
	for (const u32 slot : {0u, 1u}) {
		const auto* page = lookup.find(CART_ROM_BASE + MAPPED_PAGE_BYTE_SIZE, slot);
		require(page && page->nativeBlocks && page->nativeBlocks->entries[2], "both post-MMIO physical continuations are native, not merely interpreted");
	}
	for (const u32 slot : {0u, 1u, 1u, 0u}) {
		for (auto* machine : {&native, &scalar}) {
			auto& cpu = machine->cpu; auto& frame = *cpu.activeThread()->frameAtDepth(0);
			machine->memory.writeMappedWord(IO_CART_SELECT, slot);
			frame.registers.set(0, valueInteger(1u - slot)); frame.registers.set(4, valueInteger(slot ^ 1u));
			cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, rom.functionAddresses[0], CART_ROM_BASE + MAPPED_PAGE_BYTE_SIZE);
			require(cpu.runUntilDepth(0, 11) == RunResult::Yielded && frame.registers.get(3) == valueInteger(1u - slot)
				&& frame.registers.get(6) == valueInteger(slot) && frame.readControl(bmsx::FrameField::Pc) == CART_ROM_BASE && cpu.instructionBudgetRemaining == 0,
				"a mux write selects the newly selected physical ROM for the very next instruction at the exact grant boundary");
		}
		const auto& a = *native.cpu.activeThread()->frameAtDepth(0); const auto& b = *scalar.cpu.activeThread()->frameAtDepth(0);
		require(native.cpu.lastPc == scalar.cpu.lastPc && native.cpu.readCurrentInstructionPc() == scalar.cpu.readCurrentInstructionPc()
			&& static_cast<bmsx::i32>(a.readControl(bmsx::FrameField::Top)) == static_cast<bmsx::i32>(b.readControl(bmsx::FrameField::Top)) && a.readControl(bmsx::FrameField::Pc) == b.readControl(bmsx::FrameField::Pc), "native socket changes retain scalar PC and register-top publication");
		for (int reg = 0; reg < a.stackCapacity(); ++reg) require(a.registers.get(reg) == b.registers.get(reg), "all socket-switch registers agree");
	}
	const auto* page = lookup.find(CART_ROM_BASE + MAPPED_PAGE_BYTE_SIZE, 1);
	auto replacement = cards[1]; writeInstruction(replacement, second + 2, static_cast<u8>(OpCode::KSMI), 5, 0, 7);
	for (auto* machine : {&native, &scalar}) {
		machine->memory.cartridgeController().installRom(1, replacement);
		require(!page->nativeBlocks, "ROM replacement retires bodies without deleting the page retained by the native index");
		machine->memory.writeMappedWord(IO_CART_SELECT, 1);
		auto& frame = *machine->cpu.activeThread()->frameAtDepth(0); frame.registers.set(4, valueInteger(1));
		machine->cpu.writeFrameExecution(0, SYSTEM_EXECUTION_DOMAIN_ID, rom.functionAddresses[0], CART_ROM_BASE + MAPPED_PAGE_BYTE_SIZE);
		machine->cpu.runUntilDepth(0, 11);
		require(frame.registers.get(6) == valueInteger(7), "a stale index entry never executes retired ROM code");
	}
	require(lookup.find(CART_ROM_BASE + MAPPED_PAGE_BYTE_SIZE, 1) == page, "ROM replacement preserves the page owner");
}

void crossPageLinksFollowTheInstructionChipSelect(bool cartridgeBound) {
	test::Blua32TestImage launcher; launcher.text.resize(4 * INSTRUCTION_BYTES);
	writeInstruction(launcher.text, 0, static_cast<u8>(OpCode::LOADK), 0, 0, 0);
	writeInstruction(launcher.text, 1, static_cast<u8>(OpCode::LOAD_MEM), 0, 0, static_cast<u8>(MemoryAccessKind::Word));
	writeInstruction(launcher.text, 2, static_cast<u8>(OpCode::MTC0), 0, COP0_EXEC, 0);
	writeInstruction(launcher.text, 3, static_cast<u8>(OpCode::HALT), 0, 0, 0);
	launcher.constants = {static_cast<i32>(CART_ROM_BASE + BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET)};
	launcher.functions = {{.firstWord = 0, .wordCount = 3, .maxStack = 8}, {.firstWord = 3, .wordCount = 1}};
	launcher.exceptionFunctionIndex = 1;
	const auto system = test::encodeBlua32TestRom(RomImageDomain::System, launcher, test::RAM_CODE_FIXTURE_BYTES);
	test::Blua32TestImage source; source.text.resize(3 * INSTRUCTION_BYTES);
	writeInstruction(source.text, 0, static_cast<u8>(OpCode::KSMI), 3, 0, 11);
	writeInstruction(source.text, 1, static_cast<u8>(OpCode::WIDE), 0, 0, 0);
	writeInstruction(source.text, 2, static_cast<u8>(OpCode::JMP), 0, 0, 0);
	source.functions = {{.firstWord = 0, .wordCount = 3, .maxStack = 8}};
	auto card0 = test::encodeBlua32TestRom(RomImageDomain::Cartridge, source, test::RAM_CODE_FIXTURE_BYTES), card1 = card0;
	card0.bytes.resize(MAPPED_PAGE_BYTE_SIZE); card1.bytes.resize(MAPPED_PAGE_BYTE_SIZE);
	const u32 cardWord = (card0.textAddress - CART_ROM_BASE) / INSTRUCTION_BYTES;
	writeInstruction(card1.bytes, cardWord, static_cast<u8>(OpCode::KSMI), 3, 0, 22);
	const u32 back = ((DYNAMIC_RAM_BASE - (card0.textAddress + 3 * INSTRUCTION_BYTES)) >> 2u) & MAX_EXT_BX;
	for (auto* card : {&card0, &card1}) {
		writeInstruction(card->bytes, cardWord + 1, static_cast<u8>(OpCode::WIDE), 0, back >> BASE_BX_BITS, 0);
		writeInstruction(card->bytes, cardWord + 2, static_cast<u8>(OpCode::JMP), 0, (back >> 6u) & 63u, back & 63u, (back >> 12u) & 255u);
	}
	std::vector<u8> ram(MAPPED_PAGE_BYTE_SIZE);
	writeInstruction(ram, 0, static_cast<u8>(OpCode::LOAD_MEM), 0, 5, static_cast<u8>(MemoryAccessKind::Word));
	writeInstruction(ram, 1, static_cast<u8>(OpCode::MOV), 2, 0, 0);
	const u32 forward = (card0.textAddress - (DYNAMIC_RAM_BASE + 4 * INSTRUCTION_BYTES)) >> 2u;
	writeInstruction(ram, 2, static_cast<u8>(OpCode::WIDE), 0, forward >> BASE_BX_BITS, 0);
	writeInstruction(ram, 3, static_cast<u8>(OpCode::JMP), 0, (forward >> 6u) & 63u, forward & 63u, (forward >> 12u) & 255u);
	CpuMachine native(system, test::cartridgeSlots(card0.bytes, card1.bytes), false);
	CpuMachine scalar(system, test::cartridgeSlots(card0.bytes, card1.bytes), true);
	const auto domain = cartridgeBound ? 0 : SYSTEM_EXECUTION_DOMAIN_ID;
	const u32 function = cartridgeBound ? card0.functionAddresses[0] : system.functionAddresses[0];
	for (auto* machine : {&native, &scalar}) {
		if (cartridgeBound) {
			machine->cpu.runUntilDepth(0, 7);
			// Admit only KSMI before profiling hot worker requests. The
			// following cross-page jump still belongs to the tested traversal.
			require(machine->cpu.runUntilDepth(0, BASE_CYCLES[static_cast<u8>(OpCode::KSMI)]) == RunResult::Yielded
				&& machine->cpu.instructionBudgetRemaining == 0
				&& machine->cpu.readFramePc(0) == card0.textAddress + INSTRUCTION_BYTES,
				"the positive cartridge grant stops before the WIDE RAM jump");
		}
#if defined(BMSX_NATIVE_COMPILER_WORKER)
		if (machine == &native) machine->cpu.setNativeCompilationProfiling(true);
#endif
		machine->memory.writeBytes(DYNAMIC_RAM_BASE, ram.data(), ram.size());
		auto& frame = *machine->cpu.activeThread()->frameAtDepth(0);
		frame.registers.set(5, valueInteger(IO_CART_SELECT)); frame.registers.set(4, valueInteger(73));
		for (const u32 slot : {0u, 1u}) {
			machine->memory.writeMappedWord(IO_CART_SELECT, slot);
			machine->cpu.writeFrameExecution(0, domain, function, DYNAMIC_RAM_BASE);
			machine->cpu.runUntilDepth(0, 1200);
#if defined(BMSX_NATIVE_COMPILER_WORKER)
			if (machine == &native) {
				test::waitForFixtureWorkerRequests(machine->cpu);
				const auto available = [&] (u32 pc, u32 selected, u32 word) {
					const auto* lookup = frame.executionImage->nativeCodeLookup.get();
					const auto* page = lookup ? lookup->find(pc, selected) : nullptr;
					return page && page->nativeBlocks && page->nativeBlocks->entries[word];
				};
				const u32 codeWord = (card0.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES;
				for (int pass = 0; pass < 4 && (!available(DYNAMIC_RAM_BASE, 0, 0)
					|| !available(DYNAMIC_RAM_BASE, 0, 1)
					|| !available(card0.textAddress, cartridgeBound ? 0 : slot, codeWord)); ++pass) {
					machine->cpu.runUntilDepth(0, 1200);
					test::waitForFixtureWorkerRequests(machine->cpu);
				}
				// With both sides published, guest execution resolves their links.
				machine->cpu.runUntilDepth(0, 1200);
				test::waitForFixtureWorkerRequests(machine->cpu);
			}
#endif
		}
	}
	const auto& lookup = *native.cpu.activeThread()->frameAtDepth(0)->executionImage->nativeCodeLookup;
	const auto* shared = lookup.find(DYNAMIC_RAM_BASE, 0)->nativeBlocks->entries[1].get();
	require(shared && static_cast<bool>(shared->terminal.link.target) == cartridgeBound,
		"a RAM-to-cartridge edge links only when execution has pinned the physical instruction socket");
	std::array<const NativeBlock*, 2> returns{};
	for (u32 slot = 0; slot < (cartridgeBound ? 1u : 2u); ++slot) {
		const auto* page = lookup.find(card0.textAddress, slot);
		returns[slot] = page->nativeBlocks->entries[(card0.textAddress & MAPPED_PAGE_BYTE_MASK) / INSTRUCTION_BYTES].get();
		require(returns[slot] && returns[slot]->terminal.link.target == lookup.find(DYNAMIC_RAM_BASE, 0)->nativeBlocks->entries[0].get(),
			"cartridge-to-shared-RAM edges link directly for either physical socket");
	}
	for (const u32 select : {0u, 1u, 0xffffffffu, 0xfffffffeu, 1u}) {
		for (auto* machine : {&native, &scalar}) {
			machine->memory.writeMappedWord(IO_CART_SELECT, select);
			machine->cpu.writeFrameExecution(0, domain, function, DYNAMIC_RAM_BASE);
			require(machine->cpu.runUntilDepth(0, 11) == RunResult::Yielded, "the complete two-window traversal uses its eleven base cycles");
			const auto& frame = *machine->cpu.activeThread()->frameAtDepth(0);
			require(frame.registers.get(0) == valueInteger(select) && frame.registers.get(2) == valueInteger(select)
				&& frame.registers.get(3) == valueInteger(!cartridgeBound && (select & 1u) != 0u ? 22 : 11)
				&& frame.readControl(bmsx::FrameField::Pc) == DYNAMIC_RAM_BASE && machine->cpu.instructionBudgetRemaining == 0,
				"ordinary MMIO data selection and the instruction socket remain distinct across warm cross-page links");
		}
	}
	std::array<u8, INSTRUCTION_BYTES> replacement{}; writeInstruction(replacement, 0, static_cast<u8>(OpCode::MOV), 0, 4, 0);
	for (auto* machine : {&native, &scalar}) machine->memory.writeBytes(DYNAMIC_RAM_BASE, replacement.data(), replacement.size());
	for (const auto* block : returns) if (block) require(!block->terminal.link.target, "rewriting shared RAM unlinks incoming edges from every socket");
	for (auto* machine : {&native, &scalar}) {
		machine->cpu.writeFrameExecution(0, domain, function, DYNAMIC_RAM_BASE); machine->cpu.runUntilDepth(0, 1200);
		require(machine->cpu.activeThread()->frameAtDepth(0)->registers.get(0) == valueInteger(73), "regenerated RAM executes the replacement, not a retired linked body");
	}
}


} // namespace

int main() {
	try {
		directRomLoadsUseCurrentOwners(); romReplacementAndSelectionKeepRamCode();
		tailsAndShortBudgetsAgree(); romDoublesFaultAtTheFirstUnbackedWord();
		dataSelectionDoesNotSelectInstructionFetch();
		sparseCodeLookupPreservesPageOwners(); warmContinuationsFollowInBlockMuxWrites();
		crossPageLinksFollowTheInstructionChipSelect(false); crossPageLinksFollowTheInstructionChipSelect(true);
		std::cout << "Compiled ROM tests passed\n";
		return 0;
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
}
