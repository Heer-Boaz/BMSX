#include "rewind_timeline.h"
#include "render/host_overlay/atlas.h"
#include <algorithm>
#include <cstdio>

namespace bmsx {
namespace {
enum TimelineRect { Panel, Track, Fill, Cursor, Buttons };

constexpr std::array<const char*, 2> kButtonIcons{"timeline_continue", "timeline_now"};
constexpr i32 kButtonWidth = 23, kButtonHeight = 13, kButtonGap = 5;

constexpr u32 kPanelColor = 0xe8070b10u;
constexpr u32 kTrackColor = 0xff46525eu;
constexpr u32 kAccentColor = 0xff5bc6ffu;
constexpr u32 kTextColor = 0xffefefefu;
constexpr u32 kButtonColor = 0xff46525eu;
constexpr u32 kHoveredIconColor = 0xff070b10u;
constexpr std::array<u32, 6> kRectColors{kPanelColor, kTrackColor, kAccentColor, kTextColor, kButtonColor, kButtonColor};
}

HostRewindTimeline::HostRewindTimeline() {
	size_t command = 0;
	for (size_t index = 0; index < rects.size(); ++index) {
		auto& rect = rects[index];
		rect.kind = RectRenderKind::Fill;
		rect.area.z = static_cast<f32>(920 + std::min<size_t>(index, 3));
		rect.color = kRectColors[index];
		rect.layer = Layer2D::IDE;
		commandKinds[command] = Host2DKind::Rect;
		commandRefs[command++].rect = &rect;
	}
	for (size_t index = 0; index < icons.size(); ++index) {
		auto& icon = icons[index];
		icon.imgid = kButtonIcons[index];
		icon.pos.z = 924.0f;
		icon.colorize = kTextColor;
		icon.layer = Layer2D::IDE;
		commandKinds[command] = Host2DKind::Img;
		commandRefs[command++].img = &icon;
	}
	position.items.emplace_back();
	position.items[0].reserve(32);
	position.z = 924.0f;
	position.color = kTextColor;
	position.layer = Layer2D::IDE;
	commandKinds[command] = Host2DKind::Glyphs;
	commandRefs[command].glyphs = &position;
}

TimelineAction HostRewindTimeline::selectAt(i32 x, i32 y) const {
	if (point_in_rect(static_cast<f32>(x), static_cast<f32>(y), seekHitRect)) return TimelineAction::Seek;
	for (size_t index = 0; index < icons.size(); ++index) {
		if (point_in_rect(static_cast<f32>(x), static_cast<f32>(y), rects[Buttons + index].area)) {
			return static_cast<TimelineAction>(static_cast<size_t>(TimelineAction::Resume) + index);
		}
	}
	return TimelineAction::None;
}

i64 HostRewindTimeline::cyclesAt(i32 x) const {
	const auto& track = rects[Track].area;
	const i64 offset = std::clamp(x, static_cast<i32>(track.left), static_cast<i32>(track.right)) - static_cast<i32>(track.left);
	return state.earliestCycles + (state.latestCycles - state.earliestCycles) * offset / static_cast<i32>(track.right - track.left);
}

void HostRewindTimeline::update(i32 left, i32 top, i32 right, BFont& font) {
	const i64 range = state.latestCycles - state.earliestCycles;
	const i64 offsetTenths = (state.latestCycles - state.positionCycles) * 10 / state.cpuHz;
	if (offsetTenths != this->offsetTenths) {
		this->offsetTenths = offsetTenths;
		auto& text = position.items[0];
		if (offsetTenths == 0) text = "NOW";
		else {
			char offset[32];
			std::snprintf(offset, sizeof(offset), "-%lld.%lldS", static_cast<long long>(offsetTenths / 10), static_cast<long long>(offsetTenths % 10));
			text = offset;
		}
		position.item_end = static_cast<i32>(text.size());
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
	i32 buttonLeft = trackRight - static_cast<i32>(icons.size()) * (kButtonWidth + kButtonGap) + kButtonGap;
	for (size_t index = 0; index < icons.size(); ++index) {
		auto& button = rects[Buttons + index];
		auto& icon = icons[index];
		const auto& image = hostSystemAtlasImage(icon.imgid);
		const bool hovered = static_cast<size_t>(state.hoveredAction) == static_cast<size_t>(TimelineAction::Resume) + index;
		write_rect_bounds(button.area, buttonLeft, buttonTop, buttonLeft + kButtonWidth, buttonTop + kButtonHeight);
		button.color = hovered ? kAccentColor : kButtonColor;
		icon.pos.x = static_cast<f32>(buttonLeft + (kButtonWidth - static_cast<i32>(image.width)) / 2);
		icon.pos.y = static_cast<f32>(buttonTop + (kButtonHeight - static_cast<i32>(image.height)) / 2);
		icon.colorize = hovered ? kHoveredIconColor : kTextColor;
		buttonLeft += kButtonWidth + kButtonGap;
	}
	position.font = &font;
	position.x = static_cast<f32>(trackLeft);
	position.y = static_cast<f32>(buttonTop + ((kButtonHeight - static_cast<i32>(font.lineHeight())) >> 1));
}
} // namespace bmsx
