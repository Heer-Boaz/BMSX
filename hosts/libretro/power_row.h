#pragma once

#include "menu_row.h"

namespace bmsx {

class HostOverlayMenu;

// What ends the game asks no question, but takes a moment: a press by mistake does nothing.
class HostPowerRow final : public HostMenuRow {
public:
	explicit HostPowerRow(HostOverlayMenu& overlay);
	i32 columns() const override;
	void enter(i32 column) override;
	void move(i32 step) override;
	void press() override;
	void point(i32 column) override;
	void click(i32) override {}
	void pointerPressed(i32 column, i32 x) override;
	void tick(const HostUiInput& ui, f64 nowMs, bool held) override;
	void draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) override;

private:
	void letGo();

	HostOverlayMenu& m_overlay;
	// Since when it is held, or -1.
	f64 m_heldSinceMs = -1;
	// Pressed after the last tick, so that the time starts at the next.
	bool m_pressed = false;
	f64 m_nowMs = 0;
};

} // namespace bmsx
