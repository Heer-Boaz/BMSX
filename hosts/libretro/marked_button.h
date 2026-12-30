#pragma once

#include "render/host_overlay/commands.h"
#include "render/shared/bmsx_font.h"
#include "render/shared/submissions.h"
#include "ui_input.h"
#include <string_view>

namespace bmsx {

void configureLabel(GlyphRenderSubmission& label, f32 z, u32 color);
void setLabelText(GlyphRenderSubmission& label, std::string_view text);
// The last column of a glyph is the space to the next one.
i32 textWidth(BFont& font, const std::string& text);

// The button of a gamepad or keyboard, as it looks there.
class HostButtonMark final {
public:
	static constexpr size_t COMMANDS = 2;
	// Takes the layers z and z + 1.
	explicit HostButtonMark(f32 z);
	static i32 width(BFont& font, const ButtonMark& mark);
	// In the middle of the height.
	void layout(i32 left, i32 top, i32 height, BFont& font, const ButtonMark& mark);
	void queue(Host2DKind* kinds, Host2DRef* refs) const;

private:
	RectRenderSubmission key;
	HostImageRenderSubmission padButton;
	GlyphRenderSubmission label;
	bool showsKey = false;
};

// A mouse button that shows the pad button or the key that does the same.
class HostMarkedButton final {
public:
	static constexpr i32 HEIGHT = 15;
	static constexpr size_t COMMANDS = 2 + HostButtonMark::COMMANDS;
	// Takes the layers z to z + 2.
	explicit HostMarkedButton(f32 z);
	const RectBounds& area() const { return rect.area; }
	// The icons are square.
	static constexpr i32 ICON_SIZE = 7;
	// For the width of the text, or ICON_SIZE.
	static i32 width(BFont& font, const ButtonMark& mark, i32 contentWidth);
	void layoutText(i32 left, i32 top, BFont& font, const ButtonMark& mark, const std::string& text, bool hovered);
	void layoutIcon(i32 left, i32 top, BFont& font, const ButtonMark& mark, const char* imgid, bool hovered);
	void queue(Host2DKind* kinds, Host2DRef* refs) const;

private:
	RectRenderSubmission rect;
	HostButtonMark mark;
	HostImageRenderSubmission icon;
	GlyphRenderSubmission text;
	bool showsIcon = false;
	// Returns where the text or the icon starts.
	i32 layoutMark(i32 left, i32 top, i32 width, BFont& font, const ButtonMark& mark, bool hovered);
};

} // namespace bmsx
