#pragma once

#include "render/host_overlay/commands.h"
#include "render/host_overlay/overlay_queue.h"
#include "render/shared/bitmap_font.h"
#include "render/shared/submissions.h"
#include <deque>
#include <string>
#include <vector>

namespace bmsx {

namespace MenuColor {
constexpr u32 Ink = 0xfff4f6ffu;
constexpr u32 Label = 0xffdfe5fbu;
constexpr u32 Dim = 0xffa3aedeu;
constexpr u32 Off = 0xff6672b4u;
// Where the player is.
constexpr u32 Gold = 0xffffc23cu;
constexpr u32 GoldEdge = 0xffe07a18u;
// A value that is on.
constexpr u32 Silver = 0xffc8d2f4u;
constexpr u32 SilverEdge = 0xff7f8cc8u;
constexpr u32 Dark = 0xff0a0d2cu;
constexpr u32 Tile = 0xff3148b8u;
constexpr u32 Hot = 0xff5a78f0u;
constexpr u32 Row = 0xff2a3ea8u;
constexpr u32 Empty = 0xff1c2a80u;
// A value that is on, but does nothing now.
constexpr u32 Idle = 0xff5a68b0u;
constexpr u32 Track = 0xff101650u;
}

// What the menu looks like, drawn anew for every picture: the materials, and where the pointer can press them.
// All of it comes from the host's atlas, flat colours too, so that a renderer draws it in one go.
class HostMenuCanvas final {
public:
	// The row that is drawn: what it marks for the pointer belongs to it.
	i32 row = 0;
	f64 timeMs = 0;

	static i32 target(i32 row, i32 column) { return row * kRowTargets + column; }
	// Of no target, -1, no row.
	static i32 rowOf(i32 target) { return target < 0 ? -1 : target / kRowTargets; }
	static i32 columnOf(i32 target) { return target % kRowTargets; }

	void begin(i32 width, i32 height, BFont& font, f64 timeMs);
	HostOverlayFrame frame() const { return {m_width, m_height, m_commandKinds.data(), m_commandRefs.data(), m_commandKinds.size()}; }

	// Of what lies over each other, the last one marked is pressed.
	void hit(i32 column, i32 left, i32 top, i32 width, i32 height);
	i32 targetAt(i32 x, i32 y) const;

	void fill(i32 left, i32 top, i32 width, i32 height, u32 color);
	void icon(const char* imgid, i32 left, i32 top, u32 color);
	// In the middle of a space.
	void iconIn(const char* imgid, i32 left, i32 top, i32 width, i32 height, u32 color);
	void text(const std::string& text, i32 left, i32 top, u32 color);
	// In the middle of a width.
	void textIn(const std::string& text, i32 left, i32 top, i32 width, u32 color);
	void textRight(const std::string& text, i32 right, i32 top, u32 color);
	i32 textWidth(const std::string& text) const { return static_cast<i32>(m_font->measure(text)); }

	// A raised plate of one colour, lit from above.
	void tile(i32 left, i32 top, i32 width, i32 height, u32 color);
	// Around what the player is on.
	void ring(i32 left, i32 top, i32 width, i32 height);
	// From here to the bottom of the screen; the game shows through it.
	void window(i32 top);
	void bar(i32 top);

private:
	// Columns that a row can have, and with it the distance between the targets of two rows.
	static constexpr i32 kRowTargets = 16;
	struct Hit { i32 target, left, top, right, bottom; };

	void image(const char* imgid, i32 left, i32 top, f32 scaleX, f32 scaleY, u32 color);
	void label(const std::string& text, i32 left, i32 top, u32 color);

	BFont* m_font = nullptr;
	i32 m_width = 0;
	i32 m_height = 0;
	// The commands point into these, which grow without moving what they hold.
	std::deque<HostImageRenderSubmission> m_images;
	std::deque<GlyphRenderSubmission> m_labels;
	size_t m_imageCount = 0;
	size_t m_labelCount = 0;
	std::vector<Hit> m_hits;
	std::vector<Host2DKind> m_commandKinds;
	std::vector<Host2DRef> m_commandRefs;
};

} // namespace bmsx
