#pragma once

#include "menu_row.h"
#include <string>

namespace bmsx {

class HostOverlayMenu;
class HostPauseMenu;
class HostRewind;
class Runtime;

// The last minute of the game. Going back in it shows the game alone, with this row under it.
class HostRewindRow final : public HostMenuRow {
public:
	HostRewindRow(HostOverlayMenu& overlay, HostPauseMenu& menu, Runtime& runtime, HostRewind& rewind);
	void move(i32 step) override;
	// Plays from the moment that shows.
	void press() override;
	void point(i32) override {}
	void click(i32 column) override;
	void pointerPressed(i32 column, i32 x) override;
	void pointerMoved(i32 x) override;
	// X plays the recording, and the shoulder buttons go a picture back or on.
	void tick(const HostUiInput& ui, f64 nowMs, bool held) override;
	void soloEnded() override;
	void draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) override;

private:
	HostOverlayMenu& m_overlay;
	HostPauseMenu& m_menu;
	Runtime& m_runtime;
	HostRewind& m_rewind;
	i32 m_trackLeft = 0;
	i32 m_trackWidth = 1;
	// The track as it was where the pointer took it.
	i32 m_draggedLeft = 0;
	i32 m_draggedWidth = 1;
	i64 m_tenths = 0;
	std::string m_position = "NOW";
};

} // namespace bmsx
