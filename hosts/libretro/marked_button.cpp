#include "marked_button.h"
#include "common/rect.h"

namespace bmsx {
namespace {
constexpr i32 kPadding = 3, kPadButtonSize = 11, kKeyPadding = 2;
constexpr u32 kButtonColor = 0xff46525eu;
constexpr u32 kHoveredColor = 0xff5bc6ffu;
constexpr u32 kTextColor = 0xffefefefu;
constexpr u32 kHoveredTextColor = 0xff070b10u;

void configureRect(RectRenderSubmission& rect, f32 z) {
	rect.kind = RectRenderKind::Fill;
	rect.area.z = z;
	rect.color = kButtonColor;
	rect.layer = Layer2D::IDE;
}

}

void configureLabel(GlyphRenderSubmission& label, f32 z, u32 color) {
	label.items.emplace_back();
	label.items[0].reserve(32);
	label.z = z;
	label.color = color;
	label.layer = Layer2D::IDE;
}

void setLabelText(GlyphRenderSubmission& label, std::string_view text) {
	label.items[0] = text; label.item_end = static_cast<i32>(text.size());
}

i32 textWidth(BFont& font, const std::string& text) { return static_cast<i32>(font.measure(text)) - 1; }

HostButtonMark::HostButtonMark(f32 z) {
	configureRect(key, z);
	padButton.imgid = "pad_button";
	padButton.pos.z = z;
	padButton.layer = Layer2D::IDE;
	configureLabel(label, z + 1.0f, kTextColor);
}

i32 HostButtonMark::width(BFont& font, const ButtonMark& mark) {
	return mark.key ? textWidth(font, mark.label) + 2 * kKeyPadding : kPadButtonSize;
}

void HostButtonMark::layout(i32 left, i32 top, i32 height, BFont& font, const ButtonMark& mark) {
	const i32 markWidth = width(font, mark), lineHeight = static_cast<i32>(font.lineHeight());
	const i32 textTop = top + ((height - lineHeight + 1) >> 1);
	showsKey = mark.key;
	if (mark.key) {
		write_rect_bounds(key.area, left, textTop - kKeyPadding, left + markWidth, textTop + lineHeight + kKeyPadding - 1);
		key.color = mark.color;
	} else {
		padButton.pos.x = static_cast<f32>(left); padButton.pos.y = static_cast<f32>(top + ((height - kPadButtonSize) >> 1));
		padButton.colorize = mark.color;
	}
	setLabelText(label, mark.label);
	label.font = &font;
	label.color = mark.labelColor;
	label.x = static_cast<f32>(left + ((markWidth - textWidth(font, mark.label)) >> 1)); label.y = static_cast<f32>(textTop);
}

void HostButtonMark::queue(Host2DKind* kinds, Host2DRef* refs) const {
	if (showsKey) { kinds[0] = Host2DKind::Rect; refs[0].rect = &key; }
	else { kinds[0] = Host2DKind::Img; refs[0].img = &padButton; }
	kinds[1] = Host2DKind::Glyphs; refs[1].glyphs = &label;
}

HostMarkedButton::HostMarkedButton(f32 z) : mark(z + 1.0f) {
	configureRect(rect, z);
	icon.pos.z = z + 2.0f;
	icon.layer = Layer2D::IDE;
	configureLabel(text, z + 2.0f, kTextColor);
}

i32 HostMarkedButton::width(BFont& font, const ButtonMark& mark, i32 contentWidth) {
	return HostButtonMark::width(font, mark) + contentWidth + 3 * kPadding;
}

void HostMarkedButton::layoutText(i32 left, i32 top, BFont& font, const ButtonMark& mark, const std::string& text, bool hovered) {
	const i32 contentLeft = layoutMark(left, top, width(font, mark, textWidth(font, text)), font, mark, hovered);
	showsIcon = false;
	setLabelText(this->text, text);
	this->text.font = &font;
	this->text.color = hovered ? kHoveredTextColor : kTextColor;
	this->text.x = static_cast<f32>(contentLeft); this->text.y = static_cast<f32>(top + ((HEIGHT - static_cast<i32>(font.lineHeight()) + 1) >> 1));
}

void HostMarkedButton::layoutIcon(i32 left, i32 top, BFont& font, const ButtonMark& mark, const char* imgid, bool hovered) {
	const i32 contentLeft = layoutMark(left, top, width(font, mark, ICON_SIZE), font, mark, hovered);
	showsIcon = true;
	icon.imgid = imgid;
	icon.colorize = hovered ? kHoveredTextColor : kTextColor;
	icon.pos.x = static_cast<f32>(contentLeft); icon.pos.y = static_cast<f32>(top + (HEIGHT - ICON_SIZE) / 2);
}

i32 HostMarkedButton::layoutMark(i32 left, i32 top, i32 width, BFont& font, const ButtonMark& mark, bool hovered) {
	write_rect_bounds(rect.area, left, top, left + width, top + HEIGHT);
	rect.color = hovered ? kHoveredColor : kButtonColor;
	this->mark.layout(left + kPadding, top, HEIGHT, font, mark);
	return left + HostButtonMark::width(font, mark) + 2 * kPadding;
}

void HostMarkedButton::queue(Host2DKind* kinds, Host2DRef* refs) const {
	kinds[0] = Host2DKind::Rect; refs[0].rect = &rect;
	mark.queue(kinds + 1, refs + 1);
	if (showsIcon) { kinds[3] = Host2DKind::Img; refs[3].img = &icon; }
	else { kinds[3] = Host2DKind::Glyphs; refs[3].glyphs = &text; }
}
} // namespace bmsx
