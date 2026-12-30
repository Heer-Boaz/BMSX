#pragma once

#include "marked_button.h"
#include <string>

namespace bmsx {

enum class ConfirmChoice { None = -1, Accept, Cancel };

// A question over the menu, answered by one of two buttons.
class HostConfirmDialog final {
public:
	static constexpr size_t COMMANDS = 3 + 2 * HostMarkedButton::COMMANDS;
	HostConfirmDialog();
	void ask(std::string_view question, std::string_view acceptText);
	// While the dialog asks, what is under it gets no input.
	ConfirmChoice tickInput(HostUiInput& ui);
	void update(const RectBounds& bounds, BFont& font, const HostUiInput& ui);
	void queue(Host2DKind* kinds, Host2DRef* refs) const;

private:
	ConfirmChoice selectAt(i32 x, i32 y) const;
	ConfirmChoice hoveredChoice = ConfirmChoice::None;
	std::string acceptText;
	RectRenderSubmission border, panel;
	GlyphRenderSubmission question;
	HostMarkedButton accept{925.0f}, cancel{925.0f};
};

} // namespace bmsx
