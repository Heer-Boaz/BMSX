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
constexpr i32 kButtonGap = 5;
const std::string kPlay = "PLAY", kPause = "PAUSE", kContinue = "CONTINUE HERE", kBack = "BACK TO NOW";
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
	for (size_t index = 0; index < buttons.size(); ++index) {
		if (point_in_rect(static_cast<f32>(x), static_cast<f32>(y), buttons[index].area())) {
			return static_cast<TimelineAction>(static_cast<size_t>(TimelineAction::Playback) + index);
		}
	}
	return TimelineAction::None;
}

i64 HostRewindTimeline::cyclesAt(i32 x) const {
	const auto& track = rects[Track].area;
	const i64 offset = std::clamp(x, static_cast<i32>(track.left), static_cast<i32>(track.right)) - static_cast<i32>(track.left);
	return state.earliestCycles + (state.latestCycles - state.earliestCycles) * offset / static_cast<i32>(track.right - track.left);
}

void HostRewindTimeline::update(i32 left, i32 top, i32 right, BFont& font, const ButtonMark& playback, const ButtonMark& resume, const ButtonMark& cancel) {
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
	const i32 trackLeft = left + 6, trackRight = right - 6, trackTop = top + 7;
	write_rect_bounds(rects[Panel].area, left, top, right, top + HEIGHT);
	write_rect_bounds(rects[Track].area, trackLeft, trackTop, trackRight, trackTop + 3);
	write_rect_bounds(seekHitRect, trackLeft - 3, trackTop - 3, trackRight + 3, trackTop + 6);
	const i32 cursor = range == 0 ? trackRight : trackLeft + static_cast<i32>((state.positionCycles - state.earliestCycles) * (trackRight - trackLeft) / range);
	write_rect_bounds(rects[Fill].area, trackLeft, trackTop, cursor, trackTop + 3);
	write_rect_bounds(rects[Cursor].area, cursor - 1, trackTop - 3, cursor + 2, trackTop + 6);
	rects[Cursor].color = state.seeking ? kAccentColor : kTextColor;
	const i32 buttonTop = trackTop + 8;
	position.font = &font;
	position.x = static_cast<f32>(trackLeft);
	position.y = static_cast<f32>(buttonTop + ((HostMarkedButton::HEIGHT - static_cast<i32>(font.lineHeight()) + 1) >> 1));
	i32 buttonLeft = layoutButton(TimelineAction::Cancel, trackRight, buttonTop, font, cancel, kBack, kBack);
	buttonLeft = layoutButton(TimelineAction::Resume, buttonLeft - kButtonGap, buttonTop, font, resume, kContinue, kContinue);
	// PLAY and PAUSE take the same room, so that the button does not move under the pointer.
	layoutButton(TimelineAction::Playback, buttonLeft - kButtonGap, buttonTop, font, playback, state.playing ? kPause : kPlay, kPause);
}

i32 HostRewindTimeline::layoutButton(TimelineAction action, i32 right, i32 top, BFont& font, const ButtonMark& mark, std::string_view text, const std::string& widestText) {
	const size_t index = static_cast<size_t>(action) - static_cast<size_t>(TimelineAction::Playback);
	const i32 width = HostMarkedButton::width(font, mark, widestText), left = right - width;
	const size_t command = rects.size() + 1 + index * HostMarkedButton::COMMANDS;
	buttons[index].layout(left, top, width, font, mark, text, state.hoveredAction == action);
	buttons[index].queue(&commandKinds[command], &commandRefs[command]);
	return left;
}
} // namespace bmsx
