#pragma once

#include "input.h"
#include "menu_row.h"

namespace bmsx {

// The players of the machine, with the devices that play for them. Left and right of a device move that device.
class HostSeatsRow final : public HostMenuRow {
public:
	explicit HostSeatsRow(LibretroInput& input);
	void enter(i32 column) override;
	void move(i32) override {}
	void point(i32) override {}
	void click(i32) override {}
	void pointerPressed(i32 column, i32 x) override;
	void pointerMoved(i32 x) override;
	void tick(const HostUiInput& ui, f64 nowMs, bool held) override;
	void draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) override;

private:
	// What a device holds until it has been read once: one that was held before the player came here does nothing.
	static constexpr u32 AllButtons = 0xffffffffu;
	u32 deviceButtons(u8 device, const HostUiInput& ui) const;
	void seat(u8 device, i32 seat);
	// One above the other, and in two columns when there are more.
	void drawDevices(HostMenuCanvas& canvas, u8 seat, i32 count, i32 left, i32 top);

	LibretroInput& m_input;
	// The one that was used last, and that the pointer moves.
	u8 m_device = PLAYER_DEVICE_FIRST_GAMEPAD;
	// The buttons that are down on each device.
	std::array<u32, PLAYER_DEVICE_COUNT> m_held;
	i32 m_left = 0;
};

} // namespace bmsx
