#include "spec/bmsx/io.h"
#include "machine/cpu/cpu.h"
#include "machine/devices/cartridge/contracts.h"
#include "spec/bmsx/cartridge.h"
#include "machine/devices/dma/controller.h"
#include "machine/devices/irq/controller.h"
#include "spec/bmsx/memory_map.h"
#include "machine/memory/memory.h"
#include "spec/bmsx/model.h"
#include "machine/scheduler/device.h"

#include <array>
#include <stdexcept>

namespace {

void require(bool condition, const char* message) {
	if (!condition) {
		throw std::runtime_error(message);
	}
}

struct CartridgeHarness {
	bmsx::Memory memory;
	bmsx::IrqController irq;
	bmsx::ExecutionAddressSpace executionAddressSpace;
	bmsx::CPU cpu;
	bmsx::DeviceScheduler scheduler;
	bmsx::DmaController dma;

	explicit CartridgeHarness(const std::optional<bmsx::CartridgeCardMedia>& card)
		: memory(bmsx::MemoryInit{ {}, card }, bmsx::PSX_MACHINE_SPEC.ramBytes)
		, irq(memory)
		, executionAddressSpace(memory)
		, cpu(memory, irq, executionAddressSpace)
		, scheduler(cpu)
		, dma(memory, cpu, irq, scheduler) {
		memory.cartridgeController().connect(memory, irq, dma);
		irq.reset();
		dma.reset();
		memory.cartridgeController().reset();
		dma.setTiming(1, 0, 1, 1, 0, scheduler.nowCycles());
	}
};

void testStatusAndCpuAperture() {
	const std::array<bmsx::u8, 4> rom{{ 0x44u, 0x33u, 0x22u, 0x11u }};
	CartridgeHarness harness(bmsx::CartridgeCardMedia{rom, 16u, false});
	bmsx::Memory& memory = harness.memory;

	require(memory.readMappedU32LE(bmsx::CART_ROM_BASE) == 0x11223344u, "CPU aperture reads the card ROM after reset");
	require(memory.readMappedU32LE(bmsx::IO_CART_STATUS) == bmsx::CARTRIDGE_STATUS_PRESENT, "status reports the inserted cartridge");
	memory.writeMappedU32LE(bmsx::IO_CART_STATUS, 0u);
	require(memory.readMappedU32LE(bmsx::IO_CART_STATUS) == bmsx::CARTRIDGE_STATUS_PRESENT, "status is read-only");
	bmsx::Span<const bmsx::u8> view;
	require(memory.bindMappedReadView(bmsx::CART_ROM_BASE, 4u, view)
		&& view.data() == rom.data(), "admitted CPU read spans view the card ROM directly");

	CartridgeHarness empty(std::nullopt);
	require(empty.memory.readMappedU32LE(bmsx::IO_CART_STATUS) == 0u, "status reports an empty socket");
}

void testStorageByteCounts() {
	using namespace bmsx;
	const std::array<u8, 7> rom{};
	const std::array<u8, 3> replacement{};
	CartridgeHarness harness(CartridgeCardMedia{rom, std::nullopt, false});
	auto& memory = harness.memory;
	require(memory.readMappedWord(IO_CART_ROM_BYTE_COUNT) == rom.size()
		&& memory.readMappedWord(IO_CART_RAM_BYTE_COUNT) == 0u, "a partial word of fitted ROM is counted exactly");
	memory.cartridgeController().installRom(replacement);
	require(memory.readMappedWord(IO_CART_ROM_BYTE_COUNT) == replacement.size(), "ROM replacement updates the fitted extent");
	memory.writeMappedWord(IO_CART_ROM_BYTE_COUNT, 123u);
	memory.writeMappedWord(IO_CART_RAM_BYTE_COUNT, 123u);
	require(memory.readMappedWord(IO_CART_ROM_BYTE_COUNT) == replacement.size()
		&& memory.readMappedWord(IO_CART_RAM_BYTE_COUNT) == 0u, "writes do not change the fitted extent");

	CartridgeHarness dataOnly(CartridgeCardMedia{std::nullopt, 257u, true});
	require(dataOnly.memory.readMappedWord(IO_CART_ROM_BYTE_COUNT) == 0u
		&& dataOnly.memory.readMappedWord(IO_CART_RAM_BYTE_COUNT) == 257u, "a card without ROM reports only its RAM");

	CartridgeHarness empty(std::nullopt);
	require(empty.memory.readMappedWord(IO_CART_ROM_BYTE_COUNT) == 0u
		&& empty.memory.readMappedWord(IO_CART_RAM_BYTE_COUNT) == 0u, "no storage is reported in the empty socket");
}

void testAbsentSocketFaultsAndHasNoState() {
	CartridgeHarness harness(std::nullopt);
	bmsx::Memory& memory = harness.memory;
	for (const auto address : {bmsx::CART_ROM_BASE, bmsx::CART_RAM_BASE, bmsx::CART_MMIO_BASE}) {
		memory.clearBusFault();
		require(memory.readMappedU32LE(address) == 0u
			&& memory.readIoU32(bmsx::IO_SYS_BUS_FAULT_CODE) == bmsx::BUS_FAULT_UNMAPPED
			&& memory.readIoU32(bmsx::IO_SYS_BUS_FAULT_ADDR) == address, "all data regions on the empty socket are unmapped");
		memory.clearBusFault();
		memory.writeMappedU32LE(address, 0xffffffffu);
		require(memory.readIoU32(bmsx::IO_SYS_BUS_FAULT_CODE) == bmsx::BUS_FAULT_UNMAPPED
			&& memory.readIoU32(bmsx::IO_SYS_BUS_FAULT_ADDR) == address, "absent socket cannot accept a write");
	}
	require(!memory.cartridgeController().captureState().card.has_value(), "absent socket has no synthetic state");
}

void testRamMailboxResetAndRestore() {
	CartridgeHarness harness(bmsx::CartridgeCardMedia{std::nullopt, 16u, true});
	bmsx::Memory& memory = harness.memory;

	memory.writeMappedU32LE(bmsx::CART_RAM_BASE, 0x55556666u);
	memory.writeMappedU32LE(bmsx::CART_MMIO_BASE + bmsx::CARTRIDGE_MAILBOX_DATA_OFFSET, 0x77778888u);
	memory.writeMappedU32LE(
		bmsx::CART_MMIO_BASE + bmsx::CARTRIDGE_MAILBOX_CONTROL_OFFSET,
		0x80000000u | bmsx::CARTRIDGE_MAILBOX_CONTROL_IRQ_TRIGGER | bmsx::CARTRIDGE_MAILBOX_CONTROL_DREQ_READ
	);
	require(
		memory.readMappedU32LE(bmsx::CART_MMIO_BASE + bmsx::CARTRIDGE_MAILBOX_CONTROL_OFFSET)
			== (0x80000000u | bmsx::CARTRIDGE_MAILBOX_CONTROL_DREQ_READ),
		"mailbox control retains representable high bits as a raw word"
	);
	require(
		memory.readMappedU32LE(bmsx::CART_MMIO_BASE + bmsx::CARTRIDGE_MAILBOX_STATUS_OFFSET)
			== bmsx::CARTRIDGE_MAILBOX_STATUS_IRQ_PENDING,
		"the mailbox retains its IRQ source latch"
	);
	require((memory.readMappedU32LE(bmsx::IO_IRQ_FLAGS) & bmsx::IRQ_CARTRIDGE) != 0u, "the mailbox raises the cartridge IRQ line");
	const bmsx::CartridgeControllerState saved = memory.cartridgeController().captureState();

	memory.writeMappedU32LE(bmsx::CART_RAM_BASE, 0u);
	memory.writeMappedU32LE(bmsx::CART_MMIO_BASE + bmsx::CARTRIDGE_MAILBOX_DATA_OFFSET, 0u);
	memory.writeMappedU32LE(bmsx::CART_MMIO_BASE + bmsx::CARTRIDGE_MAILBOX_IRQ_ACK_OFFSET, 1u);
	memory.cartridgeController().restoreState(saved);

	require(memory.readMappedU32LE(bmsx::CART_RAM_BASE) == 0x55556666u, "restore returns card RAM");
	require(memory.readMappedU32LE(bmsx::CART_MMIO_BASE + bmsx::CARTRIDGE_MAILBOX_DATA_OFFSET) == 0x77778888u, "restore returns mailbox data");
	require(
		memory.readMappedU32LE(bmsx::CART_MMIO_BASE + bmsx::CARTRIDGE_MAILBOX_STATUS_OFFSET)
			== bmsx::CARTRIDGE_MAILBOX_STATUS_IRQ_PENDING,
		"restore returns mailbox IRQ state"
	);

	memory.cartridgeController().reset();
	require(memory.readMappedU32LE(bmsx::CART_RAM_BASE) == 0x55556666u, "reset retains cartridge RAM");
	require(memory.readMappedU32LE(bmsx::CART_MMIO_BASE + bmsx::CARTRIDGE_MAILBOX_DATA_OFFSET) == 0u, "reset clears mailbox data");
	require(memory.readMappedU32LE(bmsx::CART_MMIO_BASE + bmsx::CARTRIDGE_MAILBOX_STATUS_OFFSET) == 0u, "reset clears mailbox IRQ state");
}

void testMailboxIrqRaisesOncePerSourceLatchEdge() {
	CartridgeHarness harness(bmsx::CartridgeCardMedia{std::nullopt, std::nullopt, true});
	bmsx::Memory& memory = harness.memory;
	const bmsx::u32 mailboxControl = bmsx::CART_MMIO_BASE + bmsx::CARTRIDGE_MAILBOX_CONTROL_OFFSET;
	const bmsx::u32 mailboxStatus = bmsx::CART_MMIO_BASE + bmsx::CARTRIDGE_MAILBOX_STATUS_OFFSET;
	const bmsx::u32 mailboxAck = bmsx::CART_MMIO_BASE + bmsx::CARTRIDGE_MAILBOX_IRQ_ACK_OFFSET;

	memory.writeMappedU32LE(mailboxControl, bmsx::CARTRIDGE_MAILBOX_CONTROL_IRQ_TRIGGER);
	require((memory.readMappedU32LE(bmsx::IO_IRQ_FLAGS) & bmsx::IRQ_CARTRIDGE) != 0u, "mailbox edge raises the cartridge IRQ");
	require(
		memory.readMappedU32LE(mailboxStatus) == bmsx::CARTRIDGE_MAILBOX_STATUS_IRQ_PENDING,
		"mailbox source latch records the edge");

	memory.writeMappedU32LE(bmsx::IO_IRQ_ACK, bmsx::IRQ_CARTRIDGE);
	require((memory.readMappedU32LE(bmsx::IO_IRQ_FLAGS) & bmsx::IRQ_CARTRIDGE) == 0u, "central IRQ acknowledgement clears the controller flag");
	memory.writeMappedU32LE(mailboxControl, bmsx::CARTRIDGE_MAILBOX_CONTROL_IRQ_TRIGGER);
	require(
		(memory.readMappedU32LE(bmsx::IO_IRQ_FLAGS) & bmsx::IRQ_CARTRIDGE) == 0u,
		"central IRQ acknowledgement does not clear the cartridge source latch");

	memory.writeMappedU32LE(mailboxAck, 1u);
	require(memory.readMappedU32LE(mailboxStatus) == 0u, "local acknowledgement clears the mailbox source latch");
	memory.writeMappedU32LE(mailboxControl, bmsx::CARTRIDGE_MAILBOX_CONTROL_IRQ_TRIGGER);
	require((memory.readMappedU32LE(bmsx::IO_IRQ_FLAGS) & bmsx::IRQ_CARTRIDGE) != 0u, "a new mailbox edge raises the IRQ again");
}

void testDmaCopiesCardRomToCardRamOnTheSharedBus() {
	const std::array<bmsx::u8, 8> rom{{
		0xa4u, 0xa3u, 0xa2u, 0xa1u,
		0xb4u, 0xb3u, 0xb2u, 0xb1u,
	}};
	CartridgeHarness harness(bmsx::CartridgeCardMedia{rom, 16u, true});
	bmsx::Memory& memory = harness.memory;

	memory.writeMappedU32LE(bmsx::IO_DMA0_READ_ADDR, bmsx::CART_ROM_BASE);
	memory.writeMappedU32LE(bmsx::IO_DMA0_WRITE_ADDR, bmsx::CART_RAM_BASE);
	memory.writeMappedU32LE(bmsx::IO_DMA0_TRANSFER_COUNT, 2u);
	memory.writeMappedU32LE(bmsx::IO_DMA0_CONTROL, bmsx::DMA_ROUTE_COPY);
	memory.writeMappedU32LE(bmsx::IO_DMA0_TRIGGER, bmsx::DMA_TRIGGER_START);
	const bmsx::i64 deadline = harness.scheduler.nextDeadline();
	require(deadline == 4, "cartridge read and write serialize on the shared external bus");
	harness.scheduler.advanceTo(deadline);
	harness.dma.onService(deadline);

	require(memory.readMappedU32LE(bmsx::CART_RAM_BASE) == 0xa1a2a3a4u, "DMA copies the first ROM word into card RAM");
	require(memory.readMappedU32LE(bmsx::CART_RAM_BASE + 4u) == 0xb1b2b3b4u, "DMA burst copies the following ROM word");
}

} // namespace

int main() {
	testStatusAndCpuAperture();
	testStorageByteCounts();
	testAbsentSocketFaultsAndHasNoState();
	testRamMailboxResetAndRestore();
	testMailboxIrqRaisesOncePerSourceLatchEdge();
	testDmaCopiesCardRomToCardRamOnTheSharedBus();
	return 0;
}
