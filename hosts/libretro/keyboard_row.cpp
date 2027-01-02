#include "keyboard_row.h"
#include "host_overlay_menu.h"
#include "input.h"

namespace bmsx {
namespace {
constexpr i32 kWidth = 170;
}

HostKeyboardRow::HostKeyboardRow(HostOverlayMenu& overlay, const LibretroInput& input) : HostMenuRow(22), m_overlay(overlay), m_input(input) {}

void HostKeyboardRow::press() { m_overlay.openKeyboard(); }

void HostKeyboardRow::draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) {
	const i32 tileLeft = left + ((width - kWidth) >> 1);
	canvas.tile(tileLeft, top, kWidth, 22, focused ? MenuColor::Hot : MenuColor::Tile);
	canvas.text("OPEN KEYBOARD", tileLeft + 10, top + 8, MenuColor::Ink);
	canvas.textRight("SELECT+" + gamepadButtonMark(InputControllerGamepadButtonBit::X, m_input.nintendoLetters()).label,
		tileLeft + kWidth - 10, top + 8, MenuColor::Dim);
	if (focused) canvas.ring(tileLeft, top, kWidth, 22);
	canvas.hit(0, tileLeft - 2, top - 4, kWidth + 4, 30);
}

} // namespace bmsx
