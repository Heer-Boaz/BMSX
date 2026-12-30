#include "saves_view.h"
#include "common/rect.h"

namespace bmsx {
namespace {
using Button = InputControllerGamepadButtonBit;
constexpr u32 kPanelColor = 0xe8070b10u, kSlotColor = 0xff141c28u, kTitleColor = 0xff5bc6ffu, kSelectedColor = 0xff5bc6ffu, kEmptyColor = 0xff6c6c6cu;
constexpr i32 kPadding = 6, kGap = 5, kRing = 2, kSlotGap = 4, kColumns = 2, kSlots = static_cast<i32>(HostSaves::SLOTS), kRows = kSlots / kColumns;
constexpr i32 kSlotWidth = HostSaves::PICTURE_WIDTH + 2 * kRing, kSlotHeight = HostSaves::PICTURE_HEIGHT + 2 * kRing;
constexpr i32 kAreaWidth = kColumns * kSlotWidth + (kColumns - 1) * kSlotGap, kAreaHeight = kRows * kSlotHeight + (kRows - 1) * kSlotGap;

// What the pointer can be on, after the slots.
constexpr i32 kAccept = kSlots, kBack = kSlots + 1;

struct Texts { const char* title; const char* question; const char* accept; };
// By HostSavesPurpose.
constexpr Texts kTexts[] = {
	{"SAVE", "REPLACE THIS SAVE?", "REPLACE"},
	{"LOAD", "LOAD THIS SAVE?", "LOAD"},
};

void configureRect(RectRenderSubmission& rect, f32 z, u32 color) {
	rect.kind = RectRenderKind::Fill;
	rect.area.z = z;
	rect.color = color;
	rect.layer = Layer2D::IDE;
}
}

HostSavesView::HostSavesView(const HostSaves& saves) : m_saves(saves) {
	configureRect(m_panel, 920.0f, kPanelColor);
	configureLabel(m_title, 921.0f, kTitleColor);
	for (auto& slot : m_slots) configureRect(slot, 921.0f, kSlotColor);
	for (auto& [inside, label] : m_empty) {
		configureRect(inside, 922.0f, kSlotColor);
		configureLabel(label, 923.0f, kEmptyColor);
		setLabelText(label, "EMPTY");
	}
}

void HostSavesView::open(HostSavesPurpose purpose) {
	m_purpose = purpose;
	m_asks = false;
	if (!canChoose()) {
		size_t filled = 0;
		while (filled < HostSaves::SLOTS && m_saves.picture(filled) == nullptr) ++filled;
		m_selected = static_cast<i32>(filled % HostSaves::SLOTS);
	}
	setLabelText(m_title, kTexts[static_cast<size_t>(purpose)].title);
}

HostSavesAction HostSavesView::tickInput(HostUiInput& ui, bool ready) {
	if (m_asks) {
		const ConfirmChoice choice = m_dialog.tickInput(ui);
		if (choice != ConfirmChoice::None) m_asks = false;
		return choice == ConfirmChoice::Accept ? action() : HostSavesAction::Stay;
	}
	const i32 target = m_hovered = ui.pointerValid ? targetAt(ui.pointerX, ui.pointerY) : -1;
	const bool clicked = ui.activatePointer(target);
	if (ui.pointerChanged && target >= 0 && target < kSlots) m_selected = target;
	if (ui.buttonJustPressed(Button::B) || (clicked && target == kBack)) return HostSavesAction::Back;
	if (ui.buttonJustPressed(Button::A) || clicked) return ready ? choose() : HostSavesAction::Stay;
	if (ui.buttonRepeatEdge(Button::Left) || ui.buttonRepeatEdge(Button::Right)) m_selected ^= 1;
	if (ui.buttonRepeatEdge(Button::Up) || ui.buttonRepeatEdge(Button::Down)) m_selected ^= kColumns;
	return HostSavesAction::Stay;
}

// Whatever is lost by it is asked about first.
HostSavesAction HostSavesView::choose() {
	if (m_saves.picture(slot()) == nullptr) return m_purpose == HostSavesPurpose::Save ? HostSavesAction::Save : HostSavesAction::Stay;
	m_asks = true;
	const Texts& texts = kTexts[static_cast<size_t>(m_purpose)];
	m_dialog.ask(texts.question, texts.accept);
	return HostSavesAction::Stay;
}

i32 HostSavesView::targetAt(i32 x, i32 y) const {
	const auto inside = [x, y](const RectBounds& area) { return point_in_rect(static_cast<f32>(x), static_cast<f32>(y), area); };
	if (inside(m_back.area())) return kBack;
	if (canChoose() && inside(m_accept.area())) return kAccept;
	for (i32 slot = 0; slot < kSlots; ++slot) if (inside(m_slots[static_cast<size_t>(slot)].area)) return slot;
	return -1;
}

void HostSavesView::update(const RectBounds& bounds, BFont& font, const HostUiInput& ui) {
	const i32 lineHeight = static_cast<i32>(font.lineHeight());
	const i32 width = kAreaWidth + 2 * kPadding, height = lineHeight + kAreaHeight + HostMarkedButton::HEIGHT + 2 * kGap + 2 * kPadding;
	const i32 panelLeft = (static_cast<i32>(bounds.left + bounds.right) - width) >> 1, panelTop = (static_cast<i32>(bounds.top + bounds.bottom) - height) >> 1;
	write_rect_bounds(m_panel.area, panelLeft, panelTop, panelLeft + width, panelTop + height);
	const i32 left = panelLeft + kPadding, slotsTop = panelTop + kPadding + lineHeight + kGap;
	m_title.font = &font;
	m_title.x = static_cast<f32>(left); m_title.y = static_cast<f32>(panelTop + kPadding);
	m_commandCount = 0;
	queue(m_panel);
	queue(m_title);
	for (i32 slot = 0; slot < kSlots; ++slot) {
		queueSlot(static_cast<size_t>(slot), left + slot % kColumns * (kSlotWidth + kSlotGap), slotsTop + slot / kColumns * (kSlotHeight + kSlotGap), font);
	}
	const i32 rowTop = slotsTop + kAreaHeight + kGap;
	const ButtonMark &backMark = ui.buttonMark(Button::B), &acceptMark = ui.buttonMark(Button::A);
	const i32 backLeft = left + kAreaWidth - HostMarkedButton::width(font, backMark, textWidth(font, "BACK"));
	m_back.layoutText(backLeft, rowTop, font, backMark, "BACK", m_hovered == kBack);
	queue(m_back);
	if (canChoose()) {
		const char* text = kTexts[static_cast<size_t>(m_purpose)].title;
		m_accept.layoutText(backLeft - kGap - HostMarkedButton::width(font, acceptMark, textWidth(font, text)), rowTop, font, acceptMark, text, m_hovered == kAccept);
		queue(m_accept);
	}
	if (m_asks) {
		m_dialog.update(bounds, font, ui);
		m_dialog.queue(&m_commandKinds[m_commandCount], &m_commandRefs[m_commandCount]);
		m_commandCount += HostConfirmDialog::COMMANDS;
	}
}

void HostSavesView::queueSlot(size_t slot, i32 left, i32 top, BFont& font) {
	auto& rect = m_slots[slot];
	write_rect_bounds(rect.area, left, top, left + kSlotWidth, top + kSlotHeight);
	rect.color = slot == this->slot() ? kSelectedColor : kSlotColor;
	queue(rect);
	const i32 right = left + kSlotWidth - kRing, bottom = top + kSlotHeight - kRing;
	if (const HostBitmap* bitmap = m_saves.picture(slot)) {
		auto& picture = m_pictures[slot];
		picture.bitmap = bitmap;
		write_rect_bounds(picture.area, left + kRing, top + kRing, right, bottom);
		m_commandKinds[m_commandCount] = Host2DKind::Bitmap; m_commandRefs[m_commandCount++].bitmap = &picture;
		return;
	}
	auto& [inside, label] = m_empty[slot];
	write_rect_bounds(inside.area, left + kRing, top + kRing, right, bottom);
	queue(inside);
	label.font = &font;
	label.x = static_cast<f32>(left + ((kSlotWidth - textWidth(font, label.items[0])) >> 1));
	label.y = static_cast<f32>(top + ((kSlotHeight - static_cast<i32>(font.lineHeight()) + 1) >> 1));
	queue(label);
}

void HostSavesView::queue(const RectRenderSubmission& rect) {
	m_commandKinds[m_commandCount] = Host2DKind::Rect; m_commandRefs[m_commandCount++].rect = &rect;
}
void HostSavesView::queue(const GlyphRenderSubmission& glyphs) {
	m_commandKinds[m_commandCount] = Host2DKind::Glyphs; m_commandRefs[m_commandCount++].glyphs = &glyphs;
}
void HostSavesView::queue(const HostMarkedButton& button) {
	button.queue(&m_commandKinds[m_commandCount], &m_commandRefs[m_commandCount]);
	m_commandCount += HostMarkedButton::COMMANDS;
}

} // namespace bmsx
