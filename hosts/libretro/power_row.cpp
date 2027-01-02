#include "power_row.h"
#include "host_overlay_menu.h"
#include <cmath>
#include <iterator>

namespace bmsx {
namespace {
constexpr i32 kWidth = 113, kStep = kWidth + 4;
constexpr f64 kHoldMs = 800;
struct PowerAction { const char* icon; const char* label; HostMenuInput action; };
constexpr PowerAction kActions[] = {
	{"menu_reboot", "HOLD TO REBOOT", HostMenuInput::RebootSystem},
	{"menu_exit", "HOLD TO EXIT", HostMenuInput::ExitGame},
};
constexpr i32 kActionCount = static_cast<i32>(std::size(kActions));
}

HostPowerRow::HostPowerRow(HostOverlayMenu& overlay) : HostMenuRow(22), m_overlay(overlay) {}

i32 HostPowerRow::columns() const { return kActionCount; }

void HostPowerRow::enter(i32 column) {
	HostMenuRow::enter(column);
	letGo();
}

void HostPowerRow::move(i32 step) {
	HostMenuRow::move(step);
	letGo();
}

void HostPowerRow::point(i32 column) {
	if (column != this->column) enter(column);
}

void HostPowerRow::letGo() {
	m_pressed = false;
	m_heldSinceMs = -1;
}

void HostPowerRow::press() { m_pressed = true; }

void HostPowerRow::pointerPressed(i32 column, i32) {
	this->column = column;
	press();
}

void HostPowerRow::tick(const HostUiInput&, f64 nowMs, bool held) {
	m_nowMs = nowMs;
	if (!held) letGo();
	else if (m_pressed) {
		m_pressed = false;
		m_heldSinceMs = nowMs;
	} else if (m_heldSinceMs >= 0 && nowMs - m_heldSinceMs >= kHoldMs) m_overlay.finish(kActions[column].action);
}

void HostPowerRow::draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) {
	const i32 firstLeft = left + width - kActionCount * kStep + kStep - kWidth;
	for (i32 index = 0; index < kActionCount; ++index) {
		const i32 tileLeft = firstLeft + index * kStep;
		const bool here = index == column;
		const f64 held = here && m_heldSinceMs >= 0 ? (m_nowMs - m_heldSinceMs) / kHoldMs : 0;
		canvas.tile(tileLeft, top, kWidth, 22, here && (focused || held > 0) ? MenuColor::Hot : MenuColor::Tile);
		if (held > 0) canvas.tile(tileLeft, top, std::max(2, static_cast<i32>(std::lround(kWidth * held))), 22, MenuColor::Gold);
		canvas.iconIn(kActions[index].icon, tileLeft + 3, top, 20, 22, held > 0.2 ? MenuColor::Dark : MenuColor::Ink);
		canvas.text(kActions[index].label, tileLeft + 26, top + 8, held > 0.6 ? MenuColor::Dark : MenuColor::Ink);
		if (here && focused) canvas.ring(tileLeft, top, kWidth, 22);
		canvas.hit(index, tileLeft - 2, top - 4, kWidth + 4, 30);
	}
}

} // namespace bmsx
