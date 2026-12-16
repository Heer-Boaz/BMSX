#include "machine/devices/cartridge/card.h"
#include "machine/devices/cartridge/signals.h"
#include "spec/bmsx/cartridge.h"
#include "spec/bmsx/memory_map.h"

#include <array>
#include <stdexcept>

namespace {

void require(bool condition, const char* message) {
	if (!condition) {
		throw std::runtime_error(message);
	}
}

struct CardFixture {
	std::array<bmsx::u8, 2048> rom{};
	bmsx::CartridgeCard card;

	CardFixture()
		: card(bmsx::CartridgeCardMedia{rom, 2048u, true}) {}
};

void testMailboxRegistersSignalsAndState() {
	CardFixture fixture;
	const bmsx::u32 controlAddress = bmsx::CART_MMIO_BASE
		+ bmsx::CARTRIDGE_MAILBOX_CONTROL_OFFSET;
	const bmsx::u32 statusAddress = bmsx::CART_MMIO_BASE
		+ bmsx::CARTRIDGE_MAILBOX_STATUS_OFFSET;
	fixture.card.writeU32(
		bmsx::CART_MMIO_BASE + bmsx::CARTRIDGE_MAILBOX_DATA_OFFSET,
		0x11223344u
	);
	const auto firstEffects = fixture.card.writeU32(
		controlAddress,
		0x80000000u
			| bmsx::CARTRIDGE_MAILBOX_CONTROL_DREQ_READ
			| bmsx::CARTRIDGE_MAILBOX_CONTROL_IRQ_TRIGGER
	);
	require(
		firstEffects == (bmsx::CARTRIDGE_CARD_EFFECT_DREQ_CHANGED
			| bmsx::CARTRIDGE_CARD_EFFECT_IRQ_EDGE),
		"first control write reports the DREQ transition and IRQ edge"
	);
	require(
		fixture.card.readU32(controlAddress)
			== (0x80000000u | bmsx::CARTRIDGE_MAILBOX_CONTROL_DREQ_READ),
		"mailbox retains raw high control bits but not the IRQ strobe"
	);
	require(fixture.card.readU32(statusAddress) == bmsx::CARTRIDGE_MAILBOX_STATUS_IRQ_PENDING, "mailbox exposes its source latch");
	require(fixture.card.dreqLines() == bmsx::CARTRIDGE_CARD_DREQ_READ, "mailbox exposes its local read request line");
	require(
		fixture.card.writeU32(
			controlAddress,
			bmsx::CARTRIDGE_MAILBOX_CONTROL_DREQ_READ
				| bmsx::CARTRIDGE_MAILBOX_CONTROL_IRQ_TRIGGER
		) == 0u,
		"repeated strobe before local acknowledgement has no second edge"
	);

	fixture.card.writeU32(
		bmsx::CART_MMIO_BASE + bmsx::CARTRIDGE_MAILBOX_IRQ_ACK_OFFSET,
		1u
	);
	require(fixture.card.readU32(statusAddress) == 0u, "local acknowledgement clears the mailbox source latch");
	require(
		fixture.card.writeU32(
			controlAddress,
			bmsx::CARTRIDGE_MAILBOX_CONTROL_DREQ_READ
				| bmsx::CARTRIDGE_MAILBOX_CONTROL_IRQ_TRIGGER
		) == bmsx::CARTRIDGE_CARD_EFFECT_IRQ_EDGE,
		"strobe after local acknowledgement produces a new edge"
	);

	fixture.card.writeU32(bmsx::CART_RAM_BASE, 0xdeadbeefu);
	fixture.card.reset();
	require(fixture.card.readU32(bmsx::CART_RAM_BASE) == 0xdeadbeefu, "reset preserves cartridge RAM");
	require(fixture.card.readU32(bmsx::CART_MMIO_BASE + bmsx::CARTRIDGE_MAILBOX_DATA_OFFSET) == 0u, "reset clears mailbox data");
	require(fixture.card.dreqLines() == 0u, "reset clears mailbox request lines");
}

void testRomOnlyStateHasNoSyntheticDevices() {
	const std::array<bmsx::u8, 0> rom{};
	const bmsx::CartridgeCard card(
		bmsx::CartridgeCardMedia{rom, std::nullopt, false});
	const bmsx::CartridgeCardState state = card.captureState();
	require(!state.ram.has_value(), "ROM-only card has no synthetic RAM");
	require(!state.mailbox.has_value(), "ROM-only card has no synthetic mailbox state");
}

void testCardStorageRequiresTheWholeAccess() {
	using namespace bmsx;
	const std::array<u8, 7> rom{1, 2, 3, 4, 5, 6, 7};
	CartridgeCard card(CartridgeCardMedia{rom, 7u, false});
	require(card.readU32(CART_ROM_BASE) == 0x04030201u && card.readU8(CART_ROM_BASE + 6) == 7u,
		"complete ROM reads and its actual final byte remain visible");
	require(!card.readU8(CART_ROM_BASE + 7) && !card.readU16(CART_ROM_BASE + 6)
		&& !card.readU32(CART_ROM_BASE + 4), "short ROM transfers are absent, not padded");
	require(card.writeU32(CART_ROM_BASE, 0xffffffffu) == 0u
		&& card.readU32(CART_ROM_BASE) == 0x04030201u, "complete ROM store is ignored by the installed device");
	require(!card.writeU8(CART_ROM_BASE + 7, 0) && !card.writeU16(CART_ROM_BASE + 6, 0)
		&& !card.writeU32(CART_ROM_BASE + 4, 0), "stores cannot target missing ROM bytes");
	require(card.writeU8(CART_RAM_BASE + 6, 0x67u) && !card.writeU16(CART_RAM_BASE + 6, 0)
		&& !card.writeU32(CART_RAM_BASE + 4, 0) && card.readU8(CART_RAM_BASE + 6) == 0x67u,
		"rejected RAM stores leave the physically existing byte unchanged");
	require(!card.readU8(CART_RAM_BASE + 7) && !card.readU16(CART_RAM_BASE + 6) && !card.readU32(CART_RAM_BASE + 4),
		"short RAM reads report absent backing");
	require(!card.readU8(CART_MMIO_BASE) && !card.readU16(CART_MMIO_BASE) && !card.readU32(CART_MMIO_BASE)
		&& !card.writeU8(CART_MMIO_BASE, 0) && !card.writeU16(CART_MMIO_BASE, 0) && !card.writeU32(CART_MMIO_BASE, 0),
		"a missing mailbox supplies no transactions");
	CartridgeCard fitted(CartridgeCardMedia{std::nullopt, std::nullopt, true});
	require(fitted.readU32(CART_MMIO_BASE + 0x10u) == 0u
		&& fitted.writeU32(CART_MMIO_BASE + 0x10u, 123u) == 0u, "the fitted device still owns its reserved offsets");
}

void testRamOnlyCardLeavesRomApertureUnbacked() {
	const bmsx::CartridgeCard card(
		bmsx::CartridgeCardMedia{std::nullopt, 16u, false});
	bmsx::Span<const bmsx::u8> view;
	require(!card.readU32(bmsx::CART_ROM_BASE), "RAM-only card leaves the ROM aperture unbacked");
	require(!card.bindRomByteView(bmsx::CART_ROM_BASE, 4u, view), "RAM-only card has no direct ROM byte view");
	require(card.readU32(bmsx::CART_RAM_BASE) == 0u, "RAM-only card still owns its RAM aperture");
}

} // namespace

int main() {
	testMailboxRegistersSignalsAndState();
	testRomOnlyStateHasNoSyntheticDevices();
	testCardStorageRequiresTheWholeAccess();
	testRamOnlyCardLeavesRomApertureUnbacked();
	return 0;
}
