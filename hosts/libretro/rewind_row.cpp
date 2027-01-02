#include "rewind_row.h"
#include "host_overlay_menu.h"
#include "machine/runtime/runtime.h"
#include "rewind.h"
#include <cmath>

namespace bmsx {
namespace {
using Button = InputControllerGamepadButtonBit;
constexpr i32 kTrack = 0, kPlay = 1;
constexpr i32 kPlayWidth = 46;
}

HostRewindRow::HostRewindRow(HostOverlayMenu& overlay, HostPauseMenu& menu, Runtime& runtime, HostRewind& rewind)
	: HostMenuRow(26), m_overlay(overlay), m_menu(menu), m_runtime(runtime), m_rewind(rewind) {}

void HostRewindRow::move(i32 step) {
	if (!m_rewind.available() || (!m_menu.solo() && step > 0)) return;
	m_menu.setSolo(true);
	m_rewind.seekTo(m_rewind.positionCycles() + step * m_runtime.timing.cpuHz);
}

void HostRewindRow::press() {
	if (!m_rewind.available()) return;
	if (!m_menu.solo()) m_menu.setSolo(true);
	else m_overlay.dismiss(HostOverlayMenu::Outcome::Accept);
}

void HostRewindRow::click(i32 column) {
	if (column == kPlay) press();
}

void HostRewindRow::pointerPressed(i32 column, i32 x) {
	if (column != kTrack || !m_rewind.available()) return;
	m_menu.setSolo(true);
	m_draggedLeft = m_trackLeft;
	m_draggedWidth = m_trackWidth;
	pointerMoved(x);
}

void HostRewindRow::pointerMoved(i32 x) {
	if (!m_menu.solo()) return;
	const i64 earliest = m_runtime.history.earliestCycles(), latest = m_runtime.history.latestCycles();
	m_rewind.seekTo(earliest + (latest - earliest) * std::clamp(x - m_draggedLeft, 0, m_draggedWidth) / m_draggedWidth);
}

void HostRewindRow::tick(const HostUiInput& ui, f64, bool) {
	if (!m_menu.solo()) return;
	if (ui.buttonJustPressed(Button::X)) {
		m_rewind.togglePlayback();
		return;
	}
	const bool back = ui.buttonRepeatEdge(Button::LeftBumper), on = ui.buttonRepeatEdge(Button::RightBumper);
	if (back == on || m_rewind.seeking() || m_rewind.playing()) return;
	const i32 direction = back ? -1 : 1;
	if (m_rewind.frameStepCycles(direction) != m_rewind.positionCycles()) m_rewind.stepFrame(direction);
}

void HostRewindRow::soloEnded() { m_rewind.returnToPresent(); }

void HostRewindRow::draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) {
	const bool solo = m_menu.solo(), available = m_rewind.available();
	const i64 position = m_rewind.positionCycles(), earliest = m_runtime.history.earliestCycles(), latest = m_runtime.history.latestCycles();
	canvas.icon("menu_rewind", left + 2, top + 5, !available ? MenuColor::Off : focused ? MenuColor::Gold : MenuColor::Ink);
	const i32 trackLeft = m_trackLeft = left + (solo ? 26 : 68);
	const i32 trackWidth = m_trackWidth = left + width - trackLeft - (solo ? kPlayWidth + 6 : 30);
	canvas.fill(trackLeft, top + 11, trackWidth, 4, MenuColor::Track);
	if (available) {
		const i64 range = latest - earliest;
		const bool gold = focused || solo;
		const i32 played = range == 0 ? trackWidth : static_cast<i32>(std::lround(static_cast<f64>(trackWidth) * (position - earliest) / range));
		canvas.fill(trackLeft, top + 11, played, 4, gold ? MenuColor::Gold : MenuColor::Silver);
		canvas.fill(trackLeft, top + 14, played, 1, gold ? MenuColor::GoldEdge : MenuColor::SilverEdge);
		canvas.tile(trackLeft + played - 3, top + 5, 7, 16, MenuColor::Ink);
	}
	canvas.hit(kTrack, trackLeft - 8, top - 2, trackWidth + 16, 30);
	if (!solo) {
		canvas.text("REWIND", left + 24, top + 10, !available ? MenuColor::Off : focused ? MenuColor::Ink : MenuColor::Label);
		canvas.textRight("NOW", left + width - 2, top + 10, available ? MenuColor::Dim : MenuColor::Off);
		if (focused) canvas.ring(left, top + 1, width, 24);
		return;
	}
	const i64 tenths = (latest - position) * 10 / m_runtime.timing.cpuHz;
	if (tenths != m_tenths) {
		m_tenths = tenths;
		m_position = tenths == 0 ? "NOW" : "-" + std::to_string(tenths / 10) + (tenths % 10 == 0 ? "" : "." + std::to_string(tenths % 10)) + " S";
	}
	canvas.text(m_position, trackLeft, top - 6, MenuColor::Ink);
	const i32 playLeft = left + width - kPlayWidth;
	canvas.tile(playLeft, top + 2, kPlayWidth, 22, MenuColor::Gold);
	canvas.textIn("PLAY", playLeft, top + 9, kPlayWidth, MenuColor::Dark);
	canvas.hit(kPlay, playLeft - 2, top - 2, kPlayWidth + 4, 30);
}

} // namespace bmsx
