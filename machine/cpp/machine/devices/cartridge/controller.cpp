#include "machine/devices/cartridge/controller.h"

#include "machine/devices/cartridge/signals.h"
#include "machine/devices/dma/controller.h"
#include "machine/devices/irq/controller.h"
#include "machine/memory/memory.h"
#include "spec/bmsx/io.h"
#include "spec/bmsx/memory_map.h"

#include <algorithm>

namespace bmsx {

CartridgeController::CartridgeController(const std::optional<CartridgeCardMedia>& media) {
	if (media) m_card.emplace(*media);
}

void CartridgeController::connect(Memory& memory, IrqController& irq, DmaController& dma) {
	m_irq = &irq;
	m_dma = &dma;
	memory.mapIoRead(IO_CART_STATUS, this, &CartridgeController::readStatusThunk);
	memory.mapIoRead(IO_CART_ROM_BYTE_COUNT, this, &CartridgeController::readRomByteCountThunk);
	memory.mapIoRead(IO_CART_RAM_BYTE_COUNT, this, &CartridgeController::readRamByteCountThunk);
	memory.mapIoRead(IO_CART_FAULT, this, &CartridgeController::readImageFaultThunk);
	memory.mapIoRead(IO_CART_FAULT_ADDRESS, this, &CartridgeController::readImageFaultAddressThunk);
}

void CartridgeController::reset() {
	if (m_card) m_card->reset();
	m_imageFault = CARTRIDGE_FAULT_NONE;
	m_imageFaultAddress = 0u;
	publishDreqLines();
}

CartridgeControllerState CartridgeController::captureState(CartridgeControllerState storage) const {
	storage.imageFault = m_imageFault;
	storage.imageFaultAddress = m_imageFaultAddress;
	if (!m_card) return storage;
	if (!storage.card) storage.card.emplace();
	storage.card = m_card->captureState(std::move(*storage.card));
	return storage;
}

void CartridgeController::restoreState(const CartridgeControllerState& state) {
	if (m_card.has_value() != state.card.has_value()) {
		throw BMSX_RUNTIME_ERROR("Cartridge state does not match the occupied physical socket.");
	}
	if (m_card) m_card->restoreState(*state.card);
	m_imageFault = state.imageFault;
	m_imageFaultAddress = state.imageFaultAddress;
	publishDreqLines();
}

void CartridgeController::routeCardEffects(u32 effects) {
	if ((effects & CARTRIDGE_CARD_EFFECT_IRQ_EDGE) != 0u) m_irq->raise(IRQ_CARTRIDGE);
	if ((effects & CARTRIDGE_CARD_EFFECT_DREQ_CHANGED) != 0u) publishDreqLines();
}

bool CartridgeController::isReadableRange(u32 address, size_t length) const {
	if (!m_card) return false;
	if (address >= CART_MMIO_BASE) return length <= CART_BUS_END - address && m_card->hasMailbox();
	Span<const u8> bytes;
	return m_card->bindMappedReadView(address, length, bytes);
}

void CartridgeController::publishDreqLines() {
	const u32 lines = m_card ? m_card->dreqLines() : 0u;
	const u32 write = (lines & CARTRIDGE_CARD_DREQ_WRITE) != 0u ? CARTRIDGE_DMA_BURST_WORD_CAPACITY : 0u;
	const u32 read = (lines & CARTRIDGE_CARD_DREQ_READ) != 0u ? CARTRIDGE_DMA_BURST_WORD_CAPACITY : 0u;
	m_dma->setEndpointRequests(DmaEndpoint::CartridgeWrite, write, DmaEndpoint::CartridgeRead, read);
}

u32 CartridgeController::readRomByteCountThunk(void* context, u32, MappedBusSignals) {
	const auto* rom = static_cast<const CartridgeController*>(context)->romStorage();
	return rom ? static_cast<u32>(rom->size()) : 0u;
}

u32 CartridgeController::readRamByteCountThunk(void* context, u32, MappedBusSignals) {
	return static_cast<u32>(static_cast<const CartridgeController*>(context)->ramByteCount());
}

u32 CartridgeController::readStatusThunk(void* context, u32, MappedBusSignals) {
	return static_cast<const CartridgeController*>(context)->m_card ? CARTRIDGE_STATUS_PRESENT : 0u;
}

u32 CartridgeController::readImageFaultThunk(void* context, u32, MappedBusSignals) {
	return static_cast<const CartridgeController*>(context)->m_imageFault;
}

u32 CartridgeController::readImageFaultAddressThunk(void* context, u32, MappedBusSignals) {
	return static_cast<const CartridgeController*>(context)->m_imageFaultAddress;
}

} // namespace bmsx
