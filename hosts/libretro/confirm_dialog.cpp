#include "confirm_dialog.h"
#include "common/rect.h"
#include <algorithm>

namespace bmsx {
namespace {
using Button = InputControllerGamepadButtonBit;
constexpr i32 kPadding = 8, kGap = 6;
const std::string kCancelText = "CANCEL";

void configureRect(RectRenderSubmission& rect, f32 z, u32 color) {
	rect.kind = RectRenderKind::Fill;
	rect.area.z = z;
	rect.color = color;
	rect.layer = Layer2D::IDE;
}
}

HostConfirmDialog::HostConfirmDialog() {
	configureRect(border, 923.0f, 0xff5bc6ffu);
	configureRect(panel, 924.0f, 0xff070b10u);
	configureLabel(question, 925.0f, 0xffefefefu);
}

void HostConfirmDialog::ask(std::string_view question, std::string_view acceptText) {
	setLabelText(this->question, question);
	this->acceptText = acceptText;
	hoveredChoice = ConfirmChoice::None;
}

ConfirmChoice HostConfirmDialog::tickInput(HostUiInput& ui) {
	hoveredChoice = ui.pointerValid ? selectAt(ui.pointerX, ui.pointerY) : ConfirmChoice::None;
	if (ui.activatePointer(static_cast<i32>(hoveredChoice))) return hoveredChoice;
	return ui.buttonJustPressed(Button::B) ? ConfirmChoice::Cancel : ui.buttonJustPressed(Button::A) ? ConfirmChoice::Accept : ConfirmChoice::None;
}

ConfirmChoice HostConfirmDialog::selectAt(i32 x, i32 y) const {
	if (point_in_rect(static_cast<f32>(x), static_cast<f32>(y), accept.area())) return ConfirmChoice::Accept;
	return point_in_rect(static_cast<f32>(x), static_cast<f32>(y), cancel.area()) ? ConfirmChoice::Cancel : ConfirmChoice::None;
}

void HostConfirmDialog::update(const RectBounds& bounds, BFont& font, const HostUiInput& ui) {
	const ButtonMark &acceptMark = ui.buttonMark(Button::A), &cancelMark = ui.buttonMark(Button::B);
	const i32 questionWidth = textWidth(font, question.items[0]);
	const i32 acceptWidth = HostMarkedButton::width(font, acceptMark, textWidth(font, acceptText)), cancelWidth = HostMarkedButton::width(font, cancelMark, textWidth(font, kCancelText));
	const i32 buttonsWidth = acceptWidth + kGap + cancelWidth;
	const i32 width = std::max(questionWidth, buttonsWidth) + 2 * kPadding;
	const i32 height = static_cast<i32>(font.lineHeight()) + kGap + HostMarkedButton::HEIGHT + 2 * kPadding;
	const i32 left = (static_cast<i32>(bounds.left + bounds.right) - width) >> 1, top = (static_cast<i32>(bounds.top + bounds.bottom) - height) >> 1;
	write_rect_bounds(border.area, left - 1, top - 1, left + width + 1, top + height + 1);
	write_rect_bounds(panel.area, left, top, left + width, top + height);
	question.font = &font;
	question.x = static_cast<f32>(left + ((width - questionWidth) >> 1)); question.y = static_cast<f32>(top + kPadding);
	const i32 buttonLeft = left + ((width - buttonsWidth) >> 1), buttonTop = top + height - kPadding - HostMarkedButton::HEIGHT;
	accept.layoutText(buttonLeft, buttonTop, font, acceptMark, acceptText, hoveredChoice == ConfirmChoice::Accept);
	cancel.layoutText(buttonLeft + acceptWidth + kGap, buttonTop, font, cancelMark, kCancelText, hoveredChoice == ConfirmChoice::Cancel);
}

void HostConfirmDialog::queue(Host2DKind* kinds, Host2DRef* refs) const {
	kinds[0] = Host2DKind::Rect; refs[0].rect = &border;
	kinds[1] = Host2DKind::Rect; refs[1].rect = &panel;
	kinds[2] = Host2DKind::Glyphs; refs[2].glyphs = &question;
	accept.queue(kinds + 3, refs + 3);
	cancel.queue(kinds + 3 + HostMarkedButton::COMMANDS, refs + 3 + HostMarkedButton::COMMANDS);
}
} // namespace bmsx
