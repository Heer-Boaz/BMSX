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

// A mouse button that shows the pad button or the key that does the same.
class HostMarkedButton final {
public:
	static constexpr i32 HEIGHT = 15;
	static constexpr size_t COMMANDS = 4;
	// Takes the layers z to z + 2.
	explicit HostMarkedButton(f32 z);
	const RectBounds& area() const { return rect.area; }
	static i32 width(BFont& font, const ButtonMark& mark, const std::string& text);
	void layout(i32 left, i32 top, i32 width, BFont& font, const ButtonMark& mark, std::string_view text, bool hovered);
	void queue(Host2DKind* kinds, Host2DRef* refs) const;

private:
	RectRenderSubmission rect, key;
	HostImageRenderSubmission padButton;
	GlyphRenderSubmission label, text;
	bool showsKey = false;
};

} // namespace bmsx
