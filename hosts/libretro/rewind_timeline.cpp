#include "rewind_timeline.h"
#include <algorithm>
#include <cstdio>
#include <string>

namespace bmsx {
namespace {
enum TimelineRect { Panel, Track, Fill, Cursor };

constexpr u32 kPanelColor = 0xe8070b10u;
constexpr u32 kTrackColor = 0xff46525eu;
constexpr u32 kAccentColor = 0xff5bc6ffu;
constexpr u32 kTextColor = 0xffefefefu;
constexpr std::array<u32, 4> kRectColors{kPanelColor, kTrackColor, kAccentColor, kTextColor};
constexpr i32 kGap = 7;
const std::string kWatch = "WATCH", kPause = "PAUSE", kPlay = "PLAY", kWidestPosition = "-00.0S";
}

HostRewindTimeline::HostRewindTimeline() {
	for (size_t index = 0; index < rects.size(); ++index) {
		auto& rect = rects[index];
		rect.kind = RectRenderKind::Fill;
		rect.area.z = static_cast<f32>(920 + index);
		rect.color = kRectColors[index];
		rect.layer = Layer2D::IDE;
		commandKinds[index] = Host2DKind::Rect;
		commandRefs[index].rect = &rect;
	}
	configureLabel(position, 923.0f, kTextColor);
	commandKinds[rects.size()] = Host2DKind::Glyphs;
	commandRefs[rects.size()].glyphs = &position;
}

TimelineAction HostRewindTimeline::selectAt(i32 x, i32 y) const {
	if (point_in_rect(static_cast<f32>(x), static_cast<f32>(y), seekHitRect)) return TimelineAction::Seek;
	if (point_in_rect(static_cast<f32>(x), static_cast<f32>(y), playback.area())) return TimelineAction::Playback;
	return point_in_rect(static_cast<f32>(x), static_cast<f32>(y), resume.area()) ? TimelineAction::Resume : TimelineAction::None;
}

i64 HostRewindTimeline::cyclesAt(i32 x) const {
	const auto& track = rects[Track].area;
	const i64 offset = std::clamp(x, static_cast<i32>(track.left), static_cast<i32>(track.right)) - static_cast<i32>(track.left);
	return state.earliestCycles + (state.latestCycles - state.earliestCycles) * offset / static_cast<i32>(track.right - track.left);
}

void HostRewindTimeline::update(i32 left, i32 top, i32 right, BFont& font, const ButtonMark& playbackMark, const ButtonMark& resumeMark) {
	const i64 range = state.latestCycles - state.earliestCycles;
	const i64 offsetTenths = (state.latestCycles - state.positionCycles) * 10 / state.cpuHz;
	if (offsetTenths != this->offsetTenths) {
		this->offsetTenths = offsetTenths;
		if (offsetTenths == 0) setLabelText(position, "NOW");
		else {
			char offset[32];
			std::snprintf(offset, sizeof(offset), "-%lld.%lldS", static_cast<long long>(offsetTenths / 10), static_cast<long long>(offsetTenths % 10));
			setLabelText(position, offset);
		}
	}
	const i32 buttonTop = top + PADDING, trackTop = top + (HEIGHT >> 1) - 1;
	// WATCH and PAUSE take the same room, so that the track does not move.
	const i32 playbackWidth = HostMarkedButton::width(font, playbackMark, kWatch), resumeWidth = HostMarkedButton::width(font, resumeMark, kPlay);
	const i32 resumeLeft = right - PADDING - resumeWidth, positionLeft = resumeLeft - kGap - textWidth(font, kWidestPosition);
	const i32 trackLeft = left + PADDING + playbackWidth + kGap, trackRight = positionLeft - kGap;
	write_rect_bounds(rects[Panel].area, left, top, right, top + HEIGHT);
	write_rect_bounds(rects[Track].area, trackLeft, trackTop, trackRight, trackTop + 3);
	write_rect_bounds(seekHitRect, trackLeft - 3, trackTop - 5, trackRight + 3, trackTop + 8);
	const i32 cursor = range == 0 ? trackRight : trackLeft + static_cast<i32>((state.positionCycles - state.earliestCycles) * (trackRight - trackLeft) / range);
	write_rect_bounds(rects[Fill].area, trackLeft, trackTop, cursor, trackTop + 3);
	write_rect_bounds(rects[Cursor].area, cursor - 1, trackTop - 3, cursor + 2, trackTop + 6);
	rects[Cursor].color = state.seeking ? kAccentColor : kTextColor;
	position.font = &font;
	position.x = static_cast<f32>(positionLeft);
	position.y = static_cast<f32>(buttonTop + ((HostMarkedButton::HEIGHT - static_cast<i32>(font.lineHeight()) + 1) >> 1));
	playback.layout(left + PADDING, buttonTop, playbackWidth, font, playbackMark, state.playing ? kPause : kWatch, state.hoveredAction == TimelineAction::Playback);
	resume.layout(resumeLeft, buttonTop, resumeWidth, font, resumeMark, kPlay, state.hoveredAction == TimelineAction::Resume);
	playback.queue(&commandKinds[rects.size() + 1], &commandRefs[rects.size() + 1]);
	resume.queue(&commandKinds[rects.size() + 1 + HostMarkedButton::COMMANDS], &commandRefs[rects.size() + 1 + HostMarkedButton::COMMANDS]);
}
} // namespace bmsx
