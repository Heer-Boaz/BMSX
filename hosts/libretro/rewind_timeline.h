#pragma once

#include "common/rect.h"
#include "render/host_overlay/commands.h"
#include "render/shared/bmsx_font.h"
#include "render/shared/submissions.h"
#include <array>

namespace bmsx {

enum class TimelineAction { None = -1, Seek, Resume, Cancel };

// Published owner state in machine cycles; this view never runs or restores the machine.
struct TimelineState {
	i64 earliestCycles = 0, latestCycles = 0, positionCycles = 0, cpuHz = 1;
	bool seeking = false;
	TimelineAction hoveredAction = TimelineAction::None;
};

// The timeline and its two mouse buttons: play on from here, and back to now.
class HostRewindTimeline final {
public:
	static constexpr i32 HEIGHT = 32;
	HostRewindTimeline();
	TimelineAction selectAt(i32 x, i32 y) const;
	i64 cyclesAt(i32 x) const;
	TimelineState state;
	void update(i32 left, i32 top, i32 right, BFont& font);
	const Host2DCommandList& frame() const { return renderFrame; }

private:
	RectBounds seekHitRect;
	std::array<RectRenderSubmission, 6> rects;
	std::array<HostImageRenderSubmission, 2> icons;
	GlyphRenderSubmission position;
	std::array<Host2DKind, 9> commandKinds;
	std::array<Host2DRef, 9> commandRefs;
	Host2DCommandList renderFrame{commandKinds.data(), commandRefs.data(), commandKinds.size()};
	i64 offsetTenths = -1;
};

} // namespace bmsx
