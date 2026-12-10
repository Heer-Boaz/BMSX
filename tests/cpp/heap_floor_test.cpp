#include "common/endian.h"
#include "machine/cpu/cpu.h"
#include "machine/cpu/heap_allocator.h"
#include "machine/devices/irq/controller.h"
#include "machine/execution_address_space.h"
#include "machine/memory/memory.h"
#include "machine/runtime/history/ram_history.h"
#include "spec/blua32/image_format.h"
#include "spec/blua32/instruction_format.h"
#include "spec/blua32/opcode.h"
#include "spec/bmsx/io.h"
#include "spec/bmsx/memory_map.h"
#include "spec/bmsx/model.h"
#include "support/blua32_test_rom.h"
#include "support/cartridge_fixture.h"
#include "support/cpu_execution_parity.h"
#include "support/bytecode_writer.h"
#include "support/ram_function.h"

#include <array>

#include <iostream>
#include <stdexcept>
#include <vector>

namespace {
using namespace bmsx;

void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

constexpr u32 SYSTEM_BSS = DYNAMIC_RAM_BASE + 0x00010000u;
constexpr u32 CART_BSS = DYNAMIC_RAM_BASE + 0x00040000u;
constexpr u32 CART_BSS_BYTES = 0x00020001u;

u32 pageRound(u32 address) {
	return (address + HEAP_PAGE_SIZE - 1u) & ~(HEAP_PAGE_SIZE - 1u);
}

void setBss(test::Blua32TestRom& rom, u32 address, u32 byteCount) {
	u8* header = rom.bytes.data() + test::BLUA32_TEST_IMAGE_OFFSET;
	writeLE32(header + BLUA32_IMAGE_BSS_ADDRESS_OFFSET, address);
	writeLE32(header + BLUA32_IMAGE_BSS_BYTE_COUNT_OFFSET, byteCount);
}

struct Machine {
	test::Blua32TestRom system;
	test::Blua32TestRom cart;
	Memory memory;
	IrqController irq;
	ExecutionAddressSpace addresses;
	CPU cpu;

	Machine(test::Blua32TestRom systemRom, test::Blua32TestRom cartRom)
		: system(std::move(systemRom)), cart(std::move(cartRom)),
		memory(MemoryInit{system.bytes, test::cartridge(cart.bytes)}, PSX_MACHINE_SPEC.ramBytes),
		irq(memory), addresses(memory), cpu(memory, irq, addresses) {
		cpu.reset();
	}
};

Machine machineWith(const test::Blua32TestImage& boot) {
	test::Blua32TestImage cart;
	cart.text.resize(2u * INSTRUCTION_BYTES);
	writeAD(cart.text, 0, Bc::HALT, 0, 0);
	writeAJ(cart.text, 1, Bc::JMP, 0, -2);
	cart.functions = {{.firstWord = 0, .wordCount = 2}};
	auto systemRom = test::encodeBlua32TestRom(RomImageDomain::System, boot);
	auto cartRom = test::encodeBlua32TestRom(RomImageDomain::Cartridge, cart);
	setBss(systemRom, SYSTEM_BSS, 0x100u);
	setBss(cartRom, CART_BSS, CART_BSS_BYTES);
	return Machine(std::move(systemRom), std::move(cartRom));
}

Machine bootPair() {
	test::Blua32TestImage boot;
	boot.constants = {static_cast<i32>(test::blua32TestFunctionAddress(RomImageDomain::Cartridge, 0))};
	boot.text.resize(3u * INSTRUCTION_BYTES);
	writeAD(boot.text, 0, Bc::LOADK, 0, 0);
	writeAD(boot.text, 1, Bc::MTC0, 0, COP0_EXEC);
	writeAD(boot.text, 2, Bc::RET, 0, 1);
	boot.functions = {{.firstWord = 0, .wordCount = 3, .maxStack = 1}};
	return machineWith(boot);
}

void capacityFollowsTheFloorAcrossResetExecAndRestore() {
	Machine machine = bootPair();
	constexpr u32 limit = RAM_BASE + MAIN_RAM_SIZE - RUNTIME_MANAGEMENT_SIZE;
	const u32 systemFloor = pageRound(SYSTEM_BSS + 0x100u);
	const u32 cartFloor = pageRound(CART_BSS + CART_BSS_BYTES);
	require(machine.cpu.heapAllocator().floorAddress() == systemFloor, "reset takes the system static end");
	require(machine.cpu.luaHeap().capacity() == limit - systemFloor, "the BIOS has the system heap extent");
	const auto savedMemory = machine.memory.captureSaveState();
	const auto savedCpu = machine.cpu.captureRuntimeState();
	machine.cpu.run(100);
	require(machine.cpu.isCartridgeExecutionActive(), "EXEC entered the cartridge");
	require(machine.cpu.heapAllocator().floorAddress() == cartFloor, "EXEC takes the cartridge static end");
	require(machine.cpu.luaHeap().capacity() == limit - cartFloor, "the cartridge has its own heap extent");
	machine.memory.restoreSaveState(savedMemory);
	machine.cpu.restoreRuntimeState(savedCpu);
	require(machine.cpu.luaHeap().capacity() == limit - systemFloor, "restore uses the floor from restored RAM");
}

void instructionFetchFollowsTheLiveFloor() {
	// The startup returns a closure of the RAM record that R1 names.
	test::Blua32TestImage boot;
	boot.text.resize(2u * INSTRUCTION_BYTES);
	writeAD(boot.text, 0, Bc::CLOSUREREG, 0, 1);
	writeAD(boot.text, 1, Bc::RET, 0, 2);
	boot.functions = {{.firstWord = 0, .wordCount = 2, .maxStack = 2}};
	Machine machine = machineWith(boot);
	auto& cpu = machine.cpu;
	auto& memory = machine.memory;
	const u32 pc = cpu.heapAllocator().floorAddress();
	const u32 prototypeAddress = pc - 128u;
	std::array<u8, 2 * INSTRUCTION_BYTES> text{};
	writeAD(text, 0, Bc::KSMI, 0, 1);
	writeAJ(text, 1, Bc::JMP, 0, -2);
	require(cpu.heapAllocator().setFloor(pc + HEAP_PAGE_SIZE), "the test code occupies reserved static storage");
	test::writeRamFunction(memory, prototypeAddress, pc, text, {.maxStack = 2});
	cpu.rootThread()->currentFrame->registers.set(1, valueInteger(prototypeAddress));
	test::enterFunction(cpu);
	const int loop = BC_CYCLES[static_cast<u8>(Bc::KSMI)] + BC_CYCLES[static_cast<u8>(Bc::JMP)];
	cpu.run(300 * loop);
	require(cpu.readFrameRegister(0, 0) == valueInteger(1), "RAM below the floor supplies instructions");
#if defined(BMSX_ENABLE_NATIVE_BLOCKS)
	test::waitForNativeEntry(cpu, *cpu.rootThread()->currentFrame->code, pc);
#endif
	const auto saved = cpu.captureRuntimeState();
	const auto ram = memory.captureSaveState();
	require(cpu.heapAllocator().setFloor(pc), "lowering the floor covers the old code page");
	cpu.run(1);
	require(cpu.readCauseWord() == CPU_CAUSE_CODE_INSTRUCTION_BUS_ERROR && cpu.readEpcWord() == pc, "the next warm entry faults on fetch, not execution");

	memory.restoreSaveState(ram);
	cpu.restoreRuntimeState(saved);
	writeAD(text, 0, Bc::KSMI, 0, 0);
	memory.writeBytes(pc, text.data(), text.size());
	cpu.run(loop);
	require(cpu.readFrameRegister(0, 0) == valueInteger(0), "the restored boundary admits the new contents");
}

void execRefusesLiveChunksBelowTheFloor() {
	Machine machine = bootPair();
	HeapAllocator& heap = machine.cpu.heapAllocator();
	const u32 floor = heap.floorAddress();
	const u32 cartFloor = pageRound(CART_BSS + CART_BSS_BYTES);
	u32 claimed;
	do { claimed = heap.allocate(4088u, true); } while (claimed >= cartFloor);
	require(claimed >= CART_BSS, "the new static region overlaps a live allocation");
	machine.memory.writeRamRecordWord(claimed, 0x5eed5eedu);
	machine.cpu.run(100);
	require(machine.cpu.captureRuntimeState().hardHalted, "EXEC hard-halts over a live chunk");
	require(heap.floorAddress() == floor, "the refused floor is not applied");
	require(machine.memory.readRamRecordWord(claimed) == 0x5eed5eedu, "the overlapping BSS payload stays untouched");
}

void reclaimLargeChunkAcrossHistoryPages() {
	Memory memory(MemoryInit{}, PSX_MACHINE_SPEC.ramBytes);
	HeapAllocator heap(memory);
	constexpr u32 bytes = 400u * HEAP_PAGE_SIZE - 8;
	require(heap.setFloor(RAM_BASE + heap.managementOffset() - 404u * HEAP_PAGE_SIZE),
		"the arena has room for the large chunk and its two smaller companions");
	const u32 high = heap.allocate(2u * HEAP_PAGE_SIZE - 8u, true);
	const u32 run = heap.allocate(bytes, false);
	const u32 low = heap.allocate(4088u, true);
	require(high && run && low && !heap.allocate(HEAP_PAGE_SIZE, true),
		"the three live chunks do not leave room for an additional page of payload");
	memory.writeRamRecordWord(run, 0xe8d1caffu);
	memory.writeRamRecordWord(run + bytes - sizeof(u32), 0xcabbeedd);
	memory.writeRamRecordWord(high, 0x11223344u);
	memory.writeRamRecordWord(low, 0x55667788u);
	const auto occupied = heap.occupiedBytes();
	const auto runExtent = heap.allocationBytes(run);

	RamHistory archive;
	RamHistory::PageMap allocated, freed;
	archive.capture(memory, nullptr, allocated);
	heap.free(run);
	const auto releasedRam = memory.captureSaveState().ram;
	archive.capture(memory, &allocated, freed);
	archive.restore(memory, freed, allocated);
	require(heap.occupiedBytes() == occupied && heap.issuedObjectStart(run - RAM_BASE)
		&& memory.readRamRecordWord(run) == 0xe8d1caffu
		&& memory.readRamRecordWord(run + bytes - sizeof(u32)) == 0xcabbeedd
		&& !heap.allocate(HEAP_PAGE_SIZE, true), "rewind restores the live chunk and its payload");

	archive.restore(memory, allocated, freed);
	require(memory.captureSaveState().ram == releasedRam, "forward history reproduces the chunk metadata verbatim");
	require(heap.occupiedBytes() == occupied - runExtent && !heap.issuedObjectStart(run - RAM_BASE)
		&& !heap.allocate(bytes + HEAP_PAGE_SIZE, true), "the freed chunk leaves both other allocations in use");
	require(heap.allocate(bytes, false) != 0 && memory.readRamRecordWord(high) == 0x11223344u
		&& memory.readRamRecordWord(low) == 0x55667788u, "the large request can reuse free storage without changing either live payload");
}

} // namespace

int main() {
	try {
		capacityFollowsTheFloorAcrossResetExecAndRestore();
		instructionFetchFollowsTheLiveFloor();
		execRefusesLiveChunksBelowTheFloor();
		reclaimLargeChunkAcrossHistoryPages();
	} catch (const std::exception& error) {
		std::cerr << error.what() << '\n';
		return 1;
	}
	std::cout << "heap floor tests passed\n";
	return 0;
}
