#pragma once

#include "common/rect.h"
#include "marked_button.h"
#include <array>

namespace bmsx {

enum class TimelineAction { None = -1, Seek, Playback, Resume, Cancel };

// Published owner state in machine cycles; this view never runs or restores the machine.
struct TimelineState {
	i64 earliestCycles = 0, latestCycles = 0, positionCycles = 0, cpuHz = 1;
	bool seeking = false, playing = false;
	TimelineAction hoveredAction = TimelineAction::None;
};

// The timeline and its buttons: play or pause, continue from here, and back to now.
class HostRewindTimeline final {
public:
	static constexpr i32 HEIGHT = 34;
	HostRewindTimeline();
	TimelineAction selectAt(i32 x, i32 y) const;
	i64 cyclesAt(i32 x) const;
	TimelineState state;
	void update(i32 left, i32 top, i32 right, BFont& font, const ButtonMark& playback, const ButtonMark& resume, const ButtonMark& cancel);
	const Host2DCommandList& frame() const { return renderFrame; }

private:
	RectBounds seekHitRect;
	std::array<RectRenderSubmission, 4> rects;
	GlyphRenderSubmission position;
	std::array<HostMarkedButton, 3> buttons{HostMarkedButton(921.0f), HostMarkedButton(921.0f), HostMarkedButton(921.0f)};
	std::array<Host2DKind, 5 + 3 * HostMarkedButton::COMMANDS> commandKinds;
	std::array<Host2DRef, 5 + 3 * HostMarkedButton::COMMANDS> commandRefs;
	Host2DCommandList renderFrame{commandKinds.data(), commandRefs.data(), commandKinds.size()};
	i64 offsetTenths = -1;
	i32 layoutButton(TimelineAction action, i32 right, i32 top, BFont& font, const ButtonMark& mark, std::string_view text, const std::string& widestText);
};

} // namespace bmsx
