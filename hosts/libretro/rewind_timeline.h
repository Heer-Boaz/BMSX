#pragma once

#include "common/rect.h"
#include "marked_button.h"
#include <array>

namespace bmsx {

enum class TimelineAction { None = -1, Seek, Playback, Resume };

// Published owner state in machine cycles; this view never runs or restores the machine.
struct TimelineState {
	i64 earliestCycles = 0, latestCycles = 0, positionCycles = 0, cpuHz = 1;
	bool seeking = false, playing = false;
	TimelineAction hoveredAction = TimelineAction::None;
};

// One row: play or pause the recording, the timeline, and resume the game from here.
class HostRewindTimeline final {
public:
	static constexpr i32 PADDING = 3;
	static constexpr i32 HEIGHT = HostMarkedButton::HEIGHT + 2 * PADDING;
	HostRewindTimeline();
	TimelineAction selectAt(i32 x, i32 y) const;
	i64 cyclesAt(i32 x) const;
	TimelineState state;
	void update(i32 left, i32 top, i32 right, BFont& font, const ButtonMark& playbackMark, const ButtonMark& resumeMark);
	const Host2DCommandList& frame() const { return renderFrame; }

private:
	RectBounds seekHitRect;
	std::array<RectRenderSubmission, 4> rects;
	GlyphRenderSubmission position;
	HostMarkedButton playback{921.0f}, resume{921.0f};
	std::array<Host2DKind, 5 + 2 * HostMarkedButton::COMMANDS> commandKinds;
	std::array<Host2DRef, 5 + 2 * HostMarkedButton::COMMANDS> commandRefs;
	Host2DCommandList renderFrame{commandKinds.data(), commandRefs.data(), commandKinds.size()};
	i64 offsetTenths = -1;
};

} // namespace bmsx
