#pragma once

#include "marked_button.h"
#include <string>

namespace bmsx {

enum class ConfirmChoice { None = -1, Accept, Cancel };

// A question over the menu, answered by one of two buttons.
class HostConfirmDialog final {
public:
	static constexpr size_t COMMANDS = 3 + 2 * HostMarkedButton::COMMANDS;
	ConfirmChoice hoveredChoice = ConfirmChoice::None;
	HostConfirmDialog();
	void ask(std::string_view question, std::string_view acceptText);
	ConfirmChoice selectAt(i32 x, i32 y) const;
	void update(const RectBounds& bounds, BFont& font, const ButtonMark& accept, const ButtonMark& cancel);
	void queue(Host2DKind* kinds, Host2DRef* refs) const;

private:
	std::string acceptText;
	RectRenderSubmission border, panel;
	GlyphRenderSubmission question;
	HostMarkedButton accept{925.0f}, cancel{925.0f};
};

} // namespace bmsx
