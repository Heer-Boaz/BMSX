#pragma once

#include "machine/devices/cartridge/card.h"
#include "machine/devices/cartridge/contracts.h"
#include "machine/memory/bus_signals.h"
#include "machine/memory/mapped_page.h"
#include "spec/bmsx/cartridge.h"

#include <optional>
#include <span>

namespace bmsx {

class DmaController;
class IrqController;
class Memory;

class CartridgeController {
public:
	explicit CartridgeController(const std::optional<CartridgeCardMedia>& media);

	void connect(Memory& memory, IrqController& irq, DmaController& dma);
	void installRom(std::span<const u8> rom);
	const Span<const u8>* romStorage() const {
		return m_card ? m_card->romStorage() : nullptr;
	}
	// The CPU data aperture; the pointer and length are derived, never saved.
	const Span<const u8>& cpuRomStorage() const { return m_cpuRom; }
	void attachMappedPageInvalidator(MappedPageInvalidator& invalidator);
	void detachMappedPageInvalidator();
	void clearMappedPageWriteWatches();
	void bindMappedPage(u32 address, MappedPageBinding& out);
	size_t ramByteCount() const {
		return m_card ? m_card->ramByteCount() : 0u;
	}
	void reset();
	// Reset's verdict on the inserted cart's execution image.
	void latchImageFault(u32 fault, u32 address) {
		m_imageFault = fault;
		m_imageFaultAddress = address;
	}

	CartridgeControllerState captureState(CartridgeControllerState storage = {}) const;
	void restoreState(const CartridgeControllerState& state);

	std::optional<u32> readU8(u32 address) const {
		return m_card ? m_card->readU8(address) : std::nullopt;
	}
	std::optional<u32> readU16(u32 address) const {
		return m_card ? m_card->readU16(address) : std::nullopt;
	}
	std::optional<u32> readU32(u32 address) const {
		return m_card ? m_card->readU32(address) : std::nullopt;
	}
	bool writeU8(u32 address, u8 value) {
		return m_card && m_card->writeU8(address, value);
	}
	bool writeU16(u32 address, u32 value) {
		return m_card && m_card->writeU16(address, value);
	}
	bool writeU32(u32 address, u32 value) {
		if (!m_card) return false;
		const auto effects = m_card->writeU32(address, value);
		if (!effects) return false;
		if (*effects != 0u) routeCardEffects(*effects);
		return true;
	}
	bool isReadableRange(u32 address, size_t length) const;
	bool bindRomByteView(u32 address, size_t length, Span<const u8>& out) const {
		return m_card && m_card->bindRomByteView(address, length, out);
	}
	bool bindMappedReadView(u32 address, size_t length, Span<const u8>& out) const {
		return m_card && m_card->bindMappedReadView(address, length, out);
	}

private:
	static u32 readStatusThunk(void* context, u32 address, MappedBusSignals busSignals);
	static u32 readRomByteCountThunk(void* context, u32 address, MappedBusSignals busSignals);
	static u32 readRamByteCountThunk(void* context, u32 address, MappedBusSignals busSignals);
	static u32 readImageFaultThunk(void* context, u32 address, MappedBusSignals busSignals);
	static u32 readImageFaultAddressThunk(void* context, u32 address, MappedBusSignals busSignals);

	void bindCpuRom();
	void routeCardEffects(u32 effects);
	void publishDreqLines();

	std::optional<CartridgeCard> m_card;
	Span<const u8> m_cpuRom;
	IrqController* m_irq;
	DmaController* m_dma;
	// Latched by reset's image validation (CARTRIDGE_FAULT_*).
	u32 m_imageFault = CARTRIDGE_FAULT_NONE;
	u32 m_imageFaultAddress = 0;
};

} // namespace bmsx
