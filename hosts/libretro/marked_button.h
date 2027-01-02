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

} // namespace bmsx
