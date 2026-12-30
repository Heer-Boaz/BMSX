#include "host_on_screen_keyboard.h"
#include "common/rect.h"
#include "render/shared/bitmap_font.h"
#include "render/host_overlay/atlas.h"
#include "render/host_overlay/overlay_queue.h"
#include "render/video_presenter.h"
#include <algorithm>
#include <optional>

namespace bmsx {
namespace {
constexpr const char* kTitle = "KEYBOARD";
constexpr const char* kWith = "+";
constexpr const char* kPage = "PAGE";
constexpr const char* kClose = "CLOSE";
constexpr i32 kUnitWidth = 13;
constexpr i32 kKeyGap = 1;
constexpr i32 kRowGap = 2;
constexpr i32 kPanelPadding = 4;
constexpr i32 kTitleGap = 3;
constexpr i32 kHeaderHeight = 12;
constexpr i32 kMarkGap = 2;
constexpr i32 kHintGap = 6;
constexpr u32 kPanelColor = 0xc00a0e14u;
constexpr u32 kKeyColor = 0x80bccbdbu;
constexpr u32 kSelectedKeyColor = 0xff7eb4d9u;
constexpr u32 kPressedKeyColor = 0xffffe09au;
constexpr u32 kShadowColor = 0xff080c12u;
constexpr u32 kTextColor = 0xffefefefu;
constexpr u32 kTitleColor = 0xff5bc6ffu;
using Button = InputControllerGamepadButtonBit;
// The keys that a gamepad button presses show that button.
struct KeycapIcon { i16 target; const char* image; std::optional<Button> button = std::nullopt; };
constexpr std::array<KeycapIcon, HostOnScreenKeyboard::IconCount> kKeycapIcons{{
	{ON_SCREEN_KEY_INDEX_BY_USAGE[hid_key_usage::Backspace], "keyboard_backspace", Button::X},
	{ON_SCREEN_KEY_INDEX_BY_USAGE[hid_key_usage::Tab], "keyboard_tab"},
	{ON_SCREEN_KEY_INDEX_BY_USAGE[hid_key_usage::CapsLock], "keyboard_caps_lock"},
	{ON_SCREEN_KEY_INDEX_BY_USAGE[hid_key_usage::Enter], "keyboard_enter", Button::Start},
	{ON_SCREEN_KEY_INDEX_BY_USAGE[hid_key_usage::ShiftLeft], "keyboard_shift", Button::Y},
	{ON_SCREEN_KEY_INDEX_BY_USAGE[hid_key_usage::Space], "keyboard_space", Button::B},
	{ON_SCREEN_KEY_INDEX_BY_USAGE[hid_key_usage::ArrowLeft], "keyboard_arrow_left", Button::LeftBumper},
	{ON_SCREEN_KEY_INDEX_BY_USAGE[hid_key_usage::ArrowDown], "keyboard_arrow_down"},
	{ON_SCREEN_KEY_INDEX_BY_USAGE[hid_key_usage::ArrowUp], "keyboard_arrow_up"},
	{ON_SCREEN_KEY_INDEX_BY_USAGE[hid_key_usage::ArrowRight], "keyboard_arrow_right", Button::RightBumper},
	{ON_SCREEN_KEYBOARD_POSITION_TARGET, "keyboard_dock_bottom"},
}};

} // namespace

HostOnScreenKeyboard::HostOnScreenKeyboard(OnScreenKeyboard& model) : m_model(model) {
	m_panel_rect.kind = RectRenderKind::Fill;
	m_panel_rect.color = kPanelColor;
	m_panel_rect.layer = Layer2D::IDE;
	configureLabel(m_title_glyphs, 922.0f, kTitleColor);
	configureLabel(m_title_shadow, 921.0f, kShadowColor);
	setLabelText(m_title_glyphs, kTitle);
	setLabelText(m_title_shadow, kTitle);
	configureLabel(m_with_glyphs, 922.0f, kTextColor);
	configureLabel(m_page_glyphs, 922.0f, kTextColor);
	configureLabel(m_close_glyphs, 922.0f, kTextColor);
	setLabelText(m_with_glyphs, kWith);
	setLabelText(m_page_glyphs, kPage);
	setLabelText(m_close_glyphs, kClose);
	m_key_marks.reserve(kKeycapIcons.size());
	m_renderedShift = model.shiftActive();
	m_key_icon_indices.fill(-1);
	for (size_t index = 0; index < kKeycapIcons.size(); ++index) {
		const auto& definition = kKeycapIcons[index];
		m_key_icon_indices[static_cast<size_t>(definition.target)] = static_cast<i16>(index);
		auto& icon = m_key_icons[index];
		icon.imgid = definition.image;
		icon.pos.z = 922.0f;
		icon.colorize = kTextColor;
		icon.layer = Layer2D::IDE;
		m_key_icon_shadows[index] = icon;
		m_key_icon_shadows[index].pos.z = 921.0f;
		m_key_icon_shadows[index].colorize = kShadowColor;
		m_key_marks.emplace_back(922.0f);
	}
	for (size_t index = 0u; index < ON_SCREEN_KEYBOARD_TARGET_COUNT; index += 1u) {
		RectRenderSubmission& rect = m_key_rects[index];
		rect.kind = RectRenderKind::Rect;
		rect.color = kKeyColor;
		rect.layer = Layer2D::IDE;
		if (m_key_icon_indices[index] >= 0) continue;
		GlyphRenderSubmission& glyphs = m_key_glyphs[index];
		glyphs.items.emplace_back(m_model.label(static_cast<i16>(index)));
		glyphs.item_end = static_cast<i32>(glyphs.items[0].size());
		glyphs.z = 922.0f;
		glyphs.color = kTextColor;
		glyphs.layer = Layer2D::IDE;
		m_key_shadows[index] = glyphs;
		m_key_shadows[index].color = kShadowColor;
		m_key_shadows[index].z = 921.0f;
	}
}

void HostOnScreenKeyboard::setNintendoLetters(bool nintendo) {
	m_nintendoLetters = nintendo;
	m_layout_width = -1;
}

void HostOnScreenKeyboard::togglePosition() {
	m_bottomDocked = !m_bottomDocked;
	m_layout_width = -1;
}

i16 HostOnScreenKeyboard::hitTestAt(i32 x, i32 y) const {
	for (const auto& row : m_publishedRows) for (i16 key : row.keys) {
		if (point_in_rect(static_cast<f32>(x), static_cast<f32>(y), m_key_rects[static_cast<size_t>(key)].area)) {
			return key;
		}
	}
	return -1;
}
void HostOnScreenKeyboard::queueRenderCommands(VideoPresenter& presenter) {
	if (m_model.page() != m_renderedPage || !m_pageRendered) {
		m_renderedPage = m_model.page(); m_pageRendered = true; m_layout_width = -1;
	}
	if (m_model.shiftActive() != m_renderedShift) {
		m_renderedShift = m_model.shiftActive();
		for (size_t key = 0; key < m_key_glyphs.size(); ++key) {
			if (m_key_icon_indices[key] >= 0) continue;
			auto& glyphs = m_key_glyphs[key]; glyphs.items[0] = m_model.label(static_cast<i16>(key)); glyphs.item_end = static_cast<i32>(glyphs.items[0].size());
			m_key_shadows[key].items[0] = glyphs.items[0];
			m_key_shadows[key].item_end = glyphs.item_end;
		}
		m_layout_width = -1;
	}
	const auto& bounds = presenter.visibleViewportBounds;
	const f32 width = bounds.right - bounds.left;
	if (m_layout_left != bounds.left || m_layout_top != bounds.top || m_layout_bottom != bounds.bottom
		|| m_layout_width != width || m_layout_font != presenter.default_font) {
		m_layout_left = bounds.left; m_layout_top = bounds.top; m_layout_bottom = bounds.bottom;
		m_layout_width = width; m_layout_font = presenter.default_font; layoutKeys(presenter);
	}
	m_publishedRows = m_model.rows();
	if (!presenter.presentToBackbuffer) return;
	if (m_model.revision() != m_renderedRevision) { m_renderedRevision = m_model.revision(); updateKeyColors(); }
	presenter.hostOverlayQueue.clearHostMenuFrame();
	presenter.hostOverlayQueue.publishHostMenuFrame(HostOverlayFrame{
		static_cast<i32>(presenter.displayedViewportSize.x), static_cast<i32>(presenter.displayedViewportSize.y),
		m_command_kinds.data(), m_command_refs.data(), m_commandCount});
}
void HostOnScreenKeyboard::rebuildCommands() {
	m_command_kinds[0] = Host2DKind::Rect; m_command_refs[0] = Host2DRef{.rect = &m_panel_rect};
	m_command_kinds[1] = Host2DKind::Glyphs; m_command_refs[1] = Host2DRef{.glyphs = &m_title_shadow};
	m_command_kinds[2] = Host2DKind::Glyphs; m_command_refs[2] = Host2DRef{.glyphs = &m_title_glyphs};
	m_command_kinds[3] = Host2DKind::Glyphs; m_command_refs[3] = Host2DRef{.glyphs = &m_with_glyphs};
	m_command_kinds[4] = Host2DKind::Glyphs; m_command_refs[4] = Host2DRef{.glyphs = &m_page_glyphs};
	m_command_kinds[5] = Host2DKind::Glyphs; m_command_refs[5] = Host2DRef{.glyphs = &m_close_glyphs};
	m_select_mark.queue(&m_command_kinds[6], &m_command_refs[6]);
	m_page_mark.queue(&m_command_kinds[6 + HostButtonMark::COMMANDS], &m_command_refs[6 + HostButtonMark::COMMANDS]);
	m_close_mark.queue(&m_command_kinds[6 + 2 * HostButtonMark::COMMANDS], &m_command_refs[6 + 2 * HostButtonMark::COMMANDS]);
	size_t command = HeaderCommands;
	for (const auto& row : m_model.rows()) for (i16 key : row.keys) {
		m_command_kinds[command] = Host2DKind::Rect; m_command_refs[command++] = Host2DRef{.rect = &m_key_rects[static_cast<size_t>(key)]};
		const i16 icon = m_key_icon_indices[static_cast<size_t>(key)];
		if (icon >= 0) {
			m_command_kinds[command] = Host2DKind::Img; m_command_refs[command++] = Host2DRef{.img = &m_key_icon_shadows[static_cast<size_t>(icon)]};
			m_command_kinds[command] = Host2DKind::Img; m_command_refs[command++] = Host2DRef{.img = &m_key_icons[static_cast<size_t>(icon)]};
			if (kKeycapIcons[static_cast<size_t>(icon)].button) {
				m_key_marks[static_cast<size_t>(icon)].queue(&m_command_kinds[command], &m_command_refs[command]);
				command += HostButtonMark::COMMANDS;
			}
		} else {
			m_command_kinds[command] = Host2DKind::Glyphs; m_command_refs[command++] = Host2DRef{.glyphs = &m_key_shadows[static_cast<size_t>(key)]};
			m_command_kinds[command] = Host2DKind::Glyphs; m_command_refs[command++] = Host2DRef{.glyphs = &m_key_glyphs[static_cast<size_t>(key)]};
		}
	}
	m_commandCount = command;
}
void HostOnScreenKeyboard::updateKeyColors() {
	for (const auto& row : m_model.rows()) for (i16 key : row.keys) {
		const bool pressed = m_model.isKeyHighlighted(key);
		const bool selected = key == m_model.selectedKey();
		m_key_rects[static_cast<size_t>(key)].color = pressed ? kPressedKeyColor : selected ? kSelectedKeyColor : kKeyColor;
		const u32 foreground = pressed ? kPressedKeyColor : selected ? kSelectedKeyColor : kTextColor;
		const i16 icon = m_key_icon_indices[static_cast<size_t>(key)];
		if (icon >= 0) m_key_icons[static_cast<size_t>(icon)].colorize = foreground;
		else m_key_glyphs[static_cast<size_t>(key)].color = foreground;
	}
}
void HostOnScreenKeyboard::layoutKeys(VideoPresenter& presenter) {
	BFont* font = presenter.default_font;
	const auto& bounds = presenter.visibleViewportBounds;
	const f32 viewportWidth = bounds.right - bounds.left;
	const i32 lineHeight = font->lineHeight() > 10 ? 10 : font->lineHeight();
	const i32 keyHeight = lineHeight + 4;
	const auto pageRows = m_model.rows();
	f32 maxUnits = 0;
	for (const auto& row : pageRows) maxUnits = std::max(maxUnits, row.units);
	const i32 unitWidth = std::min(kUnitWidth, static_cast<i32>((viewportWidth - kPanelPadding * 2 + kKeyGap) / maxUnits) - kKeyGap);
	const f32 keyboardWidth = maxUnits * (unitWidth + kKeyGap) - kKeyGap;
	const i32 keysHeight = static_cast<i32>(pageRows.size()) * keyHeight
		+ (static_cast<i32>(pageRows.size()) - 1) * kRowGap;
	const f32 panelWidth = keyboardWidth + kPanelPadding * 2;
	const i32 panelHeight = kPanelPadding * 2 + kHeaderHeight + kTitleGap + keysHeight;
	const f32 left = bounds.left + static_cast<i32>((viewportWidth - panelWidth) / 2);
	const f32 top = m_bottomDocked ? bounds.bottom - kPanelPadding - panelHeight : bounds.top + kPanelPadding;
	m_panel_rect.area = RectBounds{
		static_cast<f32>(left),
		static_cast<f32>(top),
		static_cast<f32>(left + panelWidth),
		static_cast<f32>(top + panelHeight),
		920.0f,
	};
	layoutHeader(static_cast<i32>(left) + kPanelPadding, static_cast<i32>(top) + kPanelPadding, static_cast<i32>(left + kPanelPadding + keyboardWidth), *font);
	const f32 keyTop = top + kPanelPadding + kHeaderHeight + kTitleGap;
	for (size_t rowIndex = 0u; rowIndex < pageRows.size(); rowIndex += 1u) {
		const auto& row = pageRows[rowIndex];
		const f32 rowWidth = row.units * (unitWidth + kKeyGap) - kKeyGap;
		const f32 rowLeft = bounds.left + static_cast<i32>((viewportWidth - rowWidth) / 2);
		const f32 keyY = keyTop + static_cast<i32>(rowIndex) * (keyHeight + kRowGap);
		for (size_t column = 0; column < row.keys.size(); ++column) {
			const i16 index = row.keys[column];
			const size_t offset = static_cast<size_t>(index);
			const f32 keyLeft = rowLeft + row.starts[column] * (unitWidth + kKeyGap);
			const f32 width = row.spans[column] * (unitWidth + kKeyGap) - kKeyGap;
			m_key_rects[offset].area = RectBounds{
				static_cast<f32>(keyLeft),
				static_cast<f32>(keyY),
				static_cast<f32>(keyLeft + width),
				static_cast<f32>(keyY + keyHeight),
				921.0f,
			};
			const i16 iconIndex = m_key_icon_indices[offset];
			if (iconIndex >= 0) {
				auto& icon = m_key_icons[static_cast<size_t>(iconIndex)];
				auto& shadow = m_key_icon_shadows[static_cast<size_t>(iconIndex)];
				const auto& image = hostSystemAtlasImage(icon.imgid);
				const auto button = kKeycapIcons[static_cast<size_t>(iconIndex)].button;
				const ButtonMark* const mark = button ? &gamepadButtonMark(*button, m_nintendoLetters) : nullptr;
				const i32 markWidth = mark == nullptr ? 0 : HostButtonMark::width(m_mark_font, *mark) + kMarkGap;
				const f32 contentLeft = keyLeft + static_cast<i32>((width - markWidth - image.width) / 2);
				if (mark != nullptr) m_key_marks[static_cast<size_t>(iconIndex)].layout(static_cast<i32>(contentLeft), static_cast<i32>(keyY), keyHeight, m_mark_font, *mark);
				icon.pos.x = contentLeft + markWidth;
				icon.pos.y = keyY + (keyHeight - image.height) / 2;
				shadow.pos.x = icon.pos.x + 1;
				shadow.pos.y = icon.pos.y + 1;
				if (index == ON_SCREEN_KEYBOARD_POSITION_TARGET) {
					icon.flip.flip_v = m_bottomDocked;
					shadow.flip.flip_v = m_bottomDocked;
				}
				continue;
			}
			GlyphRenderSubmission& glyphs = m_key_glyphs[offset];
			glyphs.font = font;
			glyphs.x = static_cast<f32>(
				keyLeft + static_cast<i32>((width - font->measure(glyphs.items[0])) / 2));
			glyphs.y = static_cast<f32>(keyY + (keyHeight - lineHeight) / 2);
			m_key_shadows[offset].font = font;
			m_key_shadows[offset].x = glyphs.x + 1;
			m_key_shadows[offset].y = glyphs.y + 1;
		}
	}
	rebuildCommands();
}

// The title on the left, and on the right the buttons that no key shows.
void HostOnScreenKeyboard::layoutHeader(i32 left, i32 top, i32 right, BFont& font) {
	const i32 textTop = top + ((kHeaderHeight - static_cast<i32>(font.lineHeight()) + 1) >> 1);
	i32 x = right;
	const auto placeText = [&](GlyphRenderSubmission& glyphs) {
		x -= textWidth(font, glyphs.items[0]);
		glyphs.font = &font; glyphs.x = static_cast<f32>(x); glyphs.y = static_cast<f32>(textTop);
		x -= kMarkGap;
	};
	const auto placeMark = [&](HostButtonMark& mark, Button button) {
		const ButtonMark& look = gamepadButtonMark(button, m_nintendoLetters);
		x -= HostButtonMark::width(m_mark_font, look);
		mark.layout(x, top, kHeaderHeight, m_mark_font, look);
		x -= kMarkGap;
	};
	placeText(m_close_glyphs);
	placeMark(m_close_mark, Button::X);
	x -= kHintGap;
	placeText(m_page_glyphs);
	placeMark(m_page_mark, Button::Y);
	placeText(m_with_glyphs);
	placeMark(m_select_mark, Button::Select);
	m_title_glyphs.font = m_title_shadow.font = &font;
	m_title_glyphs.x = static_cast<f32>(left); m_title_glyphs.y = static_cast<f32>(textTop);
	m_title_shadow.x = static_cast<f32>(left + 1); m_title_shadow.y = static_cast<f32>(textTop + 1);
}

} // namespace bmsx
