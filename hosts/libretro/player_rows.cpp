#include "player_rows.h"
#include "machine/common/numeric.h"
#include "menu_canvas.h"
#include "ui_input.h"

namespace bmsx {
namespace {
using Button = InputControllerGamepadButtonBit;
constexpr i32 kSeats = INPUT_CONTROLLER_PAD_COUNT, kSeatWidth = 54, kSeatHeight = 40, kSeatStep = 58;
constexpr std::array<const char*, kSeats> kSeatLabels{"P1", "P2", "P3", "P4"};
// The devices of a seat share this part of it.
constexpr i32 kDevicesTop = 12, kDevicesHeight = 26;
// What the pointer can take: after the seats, every device.
constexpr i32 kFirstDevice = kSeats;
constexpr u32 kLeft = 1u << static_cast<u32>(Button::Left), kRight = 1u << static_cast<u32>(Button::Right);
}

HostSeatsRow::HostSeatsRow(LibretroInput& input) : HostMenuRow(42), m_input(input) { m_held.fill(AllButtons); }

void HostSeatsRow::enter(i32) { m_held.fill(AllButtons); }

void HostSeatsRow::pointerPressed(i32 column, i32 x) {
	if (column >= kFirstDevice) m_device = static_cast<u8>(column - kFirstDevice);
	else pointerMoved(x);
}

void HostSeatsRow::pointerMoved(i32 x) { seat(m_device, std::clamp((x - m_left) / kSeatStep, 0, kSeats - 1)); }

u32 HostSeatsRow::deviceButtons(u8 device, const HostUiInput& ui) const {
	if (device == PLAYER_DEVICE_KEYBOARD) return ui.keyboardButtonsWord();
	const u8 port = device - PLAYER_DEVICE_FIRST_GAMEPAD;
	const i32 x = toSignedWord(m_input.physicalGamepadAxisWord(port, InputControllerGamepadAxis::LeftX));
	return m_input.physicalGamepadButtonsWord(port) | (x <= -0x8000 ? kLeft : 0u) | (x >= 0x8000 ? kRight : 0u);
}

void HostSeatsRow::tick(const HostUiInput& ui, f64, bool) {
	for (u8 device = 0; device < PLAYER_DEVICE_COUNT; ++device) {
		if (!m_input.playerDeviceConnected(device)) {
			m_held[device] = AllButtons;
			continue;
		}
		const u32 now = deviceButtons(device, ui), before = m_held[device], pressed = now & ~before;
		m_held[device] = now;
		if ((before == AllButtons ? now : pressed) != 0u) m_device = device;
		if ((pressed & kLeft) != 0u) seat(device, m_input.playerOfDevice(device) - 1);
		if ((pressed & kRight) != 0u) seat(device, m_input.playerOfDevice(device) + 1);
	}
}

void HostSeatsRow::seat(u8 device, i32 seat) {
	if (seat >= 0 && seat < kSeats && seat != m_input.playerOfDevice(device)) m_input.movePlayerDevice(device, static_cast<u8>(seat));
}

void HostSeatsRow::draw(HostMenuCanvas& canvas, i32 left, i32 top, i32, bool focused) {
	m_left = left;
	const i32 deviceSeat = m_input.playerOfDevice(m_device);
	for (u8 seat = 0; seat < kSeats; ++seat) {
		const i32 seatLeft = left + seat * kSeatStep;
		const bool here = focused && deviceSeat == seat;
		i32 count = 0;
		for (u8 device = 0; device < PLAYER_DEVICE_COUNT; ++device) count += m_input.playerDeviceConnected(device) && m_input.playerOfDevice(device) == seat;
		canvas.tile(seatLeft, top, kSeatWidth, kSeatHeight, here ? MenuColor::Hot : MenuColor::Tile);
		canvas.textIn(kSeatLabels[seat], seatLeft, top + 4, kSeatWidth, count > 0 ? MenuColor::Ink : MenuColor::Off);
		canvas.hit(seat, seatLeft - 2, top - 2, kSeatWidth + 4, kSeatHeight + 4);
		if (count > 0) drawDevices(canvas, seat, count, seatLeft, top + kDevicesTop);
		if (!here) continue;
		canvas.ring(seatLeft, top, kSeatWidth, kSeatHeight);
		if (seat > 0) canvas.text("←", seatLeft + 2, top + 4, MenuColor::Ink);
		if (seat < kSeats - 1) canvas.text("→", seatLeft + kSeatWidth - 7, top + 4, MenuColor::Ink);
	}
}

void HostSeatsRow::drawDevices(HostMenuCanvas& canvas, u8 seat, i32 count, i32 left, i32 top) {
	const i32 columns = count > 2 ? 2 : 1, rows = (count + columns - 1) / columns;
	const i32 width = kSeatWidth / columns, height = kDevicesHeight / rows;
	i32 at = 0;
	for (u8 device = 0; device < PLAYER_DEVICE_COUNT; ++device) {
		if (!m_input.playerDeviceConnected(device) || m_input.playerOfDevice(device) != seat) continue;
		const i32 x = left + at % columns * width, y = top + at / columns * height;
		canvas.iconIn(device == PLAYER_DEVICE_KEYBOARD ? "device_keyboard" : "device_gamepad", x, y, width, height, device == m_device ? MenuColor::Gold : MenuColor::Ink);
		canvas.hit(kFirstDevice + device, x, y, width, height);
		++at;
	}
}

} // namespace bmsx
