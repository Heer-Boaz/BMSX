#include "controls_view.h"
#include "common/rect.h"
#include "machine/common/numeric.h"
#include <algorithm>

namespace bmsx {
namespace {
using Button = InputControllerGamepadButtonBit;
constexpr u32 kPanelColor = 0xe8070b10u, kColumnColor = 0xff141c28u, kTitleColor = 0xff5bc6ffu, kDeviceColor = 0xffefefefu, kHeldColor = 0xff5bc6ffu;
constexpr u32 kDimColor = 0xff6c6c6cu, kArrowColor = 0xffefefefu;
constexpr i32 kPlayers = INPUT_CONTROLLER_PAD_COUNT;
constexpr i32 kPadding = 6, kGap = 5, kColumnWidth = 57, kColumnStep = 61, kAreaWidth = (kPlayers - 1) * kColumnStep + kColumnWidth;
constexpr i32 kDeviceWidth = 25, kDeviceHeight = 13, kRowHeight = 16, kArrowMargin = 4;
constexpr u32 kLeft = 1u << static_cast<u32>(Button::Left), kRight = 1u << static_cast<u32>(Button::Right);

// What the pointer can be on: a button of the row below, or one of the devices.
constexpr i32 kButtons = 0, kBack = 1, kFirstDevice = 2;

void configureRect(RectRenderSubmission& rect, f32 z, u32 color) {
	rect.kind = RectRenderKind::Fill;
	rect.area.z = z;
	rect.color = color;
	rect.layer = Layer2D::IDE;
}
void placeLabel(GlyphRenderSubmission& label, BFont& font, i32 x, i32 y) {
	label.font = &font;
	label.x = static_cast<f32>(x); label.y = static_cast<f32>(y);
}
}

HostControlsView::HostControlsView(LibretroInput& input) : m_input(input) {
	m_held.fill(AllButtons);
	configureRect(m_panel, 920.0f, kPanelColor);
	configureLabel(m_title, 921.0f, kTitleColor);
	setLabelText(m_title, "CONTROLS");
	for (auto& column : m_columns) configureRect(column, 921.0f, kColumnColor);
	for (size_t index = 0; index < PlayerCount; ++index) {
		configureLabel(m_players[index], 922.0f, kTitleColor);
		setLabelText(m_players[index], "PLAYER " + std::to_string(index + 1));
	}
	for (u8 device = 0; device < PLAYER_DEVICE_COUNT; ++device) {
		auto& [icon, left, right] = m_devices[device];
		icon.imgid = device == PLAYER_DEVICE_KEYBOARD ? "device_keyboard" : "device_gamepad";
		icon.pos.z = 922.0f;
		icon.layer = Layer2D::IDE;
		configureLabel(left, 922.0f, kArrowColor);
		setLabelText(left, "←");
		configureLabel(right, 922.0f, kArrowColor);
		setLabelText(right, "→");
	}
}

void HostControlsView::open() { m_held.fill(AllButtons); }

HostControlsAction HostControlsView::tickInput(HostUiInput& ui) {
	tickDevices(ui);
	const i32 target = m_hovered = ui.pointerValid ? targetAt(ui.pointerX, ui.pointerY) : -1;
	if (ui.pointerJustPressed()) m_dragged = false;
	const bool clicked = ui.activatePointer(target) && !m_dragged;
	for (u8 device = 0; device < PLAYER_DEVICE_COUNT; ++device) {
		if (ui.pointerCapturedBy(kFirstDevice + device) && move(device, playerAt(ui.pointerX))) m_dragged = true;
	}
	if (clicked && target >= kFirstDevice) m_lastDevice = static_cast<u8>(target - kFirstDevice);
	if (ui.buttonJustPressed(Button::B) || (clicked && target == kBack)) return HostControlsAction::Back;
	// Other gamepads have no page here: RetroArch, where they are used, changes their buttons itself.
	if (!m_input.nintendoLetters()) return HostControlsAction::Stay;
	return ui.buttonJustPressed(Button::A) || (clicked && (target == kButtons || target >= kFirstDevice)) ? HostControlsAction::Buttons : HostControlsAction::Stay;
}

u32 HostControlsView::deviceButtons(u8 device, const HostUiInput& ui) const {
	if (device == PLAYER_DEVICE_KEYBOARD) return ui.keyboardButtonsWord();
	const u8 port = device - PLAYER_DEVICE_FIRST_GAMEPAD;
	const i32 x = toSignedWord(m_input.physicalGamepadAxisWord(port, InputControllerGamepadAxis::LeftX));
	return m_input.physicalGamepadButtonsWord(port) | (x <= -0x8000 ? kLeft : 0u) | (x >= 0x8000 ? kRight : 0u);
}

void HostControlsView::tickDevices(const HostUiInput& ui) {
	for (u8 device = 0; device < PLAYER_DEVICE_COUNT; ++device) {
		if (!m_input.playerDeviceConnected(device)) {
			m_held[device] = AllButtons;
			if (m_lastDevice == device) m_lastDevice = PLAYER_DEVICE_KEYBOARD;
			continue;
		}
		const u32 now = deviceButtons(device, ui), before = m_held[device], pressed = now & ~before;
		m_held[device] = now;
		if ((pressed & kLeft) != 0u) move(device, m_input.playerOfDevice(device) - 1);
		if ((pressed & kRight) != 0u) move(device, m_input.playerOfDevice(device) + 1);
		if ((before == AllButtons ? now : pressed) != 0u) m_lastDevice = device;
	}
}

bool HostControlsView::move(u8 device, i32 player) {
	if (player < 0 || player >= kPlayers || player == m_input.playerOfDevice(device)) return false;
	m_input.movePlayerDevice(device, static_cast<u8>(player));
	return true;
}

i32 HostControlsView::playerAt(i32 x) const {
	return std::clamp((x - static_cast<i32>(m_columns[0].area.left)) / kColumnStep, 0, kPlayers - 1);
}

i32 HostControlsView::targetAt(i32 x, i32 y) const {
	const auto inside = [x, y](const RectBounds& area) { return point_in_rect(static_cast<f32>(x), static_cast<f32>(y), area); };
	if (inside(m_back.area())) return kBack;
	if (m_input.nintendoLetters() && inside(m_buttons.area())) return kButtons;
	if (!inside(m_panel.area) || y < m_devicesTop) return -1;
	i32 row = (y - m_devicesTop) / kRowHeight;
	for (u8 device = 0; device < PLAYER_DEVICE_COUNT; ++device) {
		if (m_input.playerDeviceConnected(device) && row-- == 0) return m_input.playerOfDevice(device) == playerAt(x) ? kFirstDevice + device : -1;
	}
	return -1;
}

void HostControlsView::update(const RectBounds& bounds, BFont& font, const HostUiInput& ui) {
	const i32 lineHeight = static_cast<i32>(font.lineHeight());
	i32 deviceCount = 0;
	std::array<bool, PlayerCount> plays{};
	for (u8 device = 0; device < PLAYER_DEVICE_COUNT; ++device) {
		if (!m_input.playerDeviceConnected(device)) continue;
		++deviceCount;
		plays[m_input.playerOfDevice(device)] = true;
	}
	const i32 columnHeight = kGap + lineHeight + deviceCount * kRowHeight + kGap;
	const i32 width = kAreaWidth + 2 * kPadding, height = lineHeight + columnHeight + HostMarkedButton::HEIGHT + 2 * kGap + 2 * kPadding;
	const i32 panelLeft = (static_cast<i32>(bounds.left + bounds.right) - width) >> 1, panelTop = (static_cast<i32>(bounds.top + bounds.bottom) - height) >> 1;
	write_rect_bounds(m_panel.area, panelLeft, panelTop, panelLeft + width, panelTop + height);
	const i32 left = panelLeft + kPadding, columnsTop = panelTop + kPadding + lineHeight + kGap, columnsBottom = columnsTop + columnHeight;
	m_devicesTop = columnsTop + kGap + lineHeight;
	placeLabel(m_title, font, left, panelTop + kPadding);

	m_commandCount = 0;
	queue(m_panel);
	queue(m_title);
	for (size_t index = 0; index < PlayerCount; ++index) {
		const i32 columnLeft = left + static_cast<i32>(index) * kColumnStep;
		auto& player = m_players[index];
		write_rect_bounds(m_columns[index].area, columnLeft, columnsTop, columnLeft + kColumnWidth, columnsBottom);
		player.color = plays[index] ? kTitleColor : kDimColor;
		placeLabel(player, font, columnLeft + ((kColumnWidth - textWidth(font, player.items[0])) >> 1), columnsTop + kGap);
		queue(m_columns[index]);
		queue(player);
	}
	i32 row = 0;
	for (u8 device = 0; device < PLAYER_DEVICE_COUNT; ++device) {
		if (m_input.playerDeviceConnected(device)) queueDevice(device, row++, left, font);
	}
	const i32 rowTop = columnsBottom + kGap;
	const ButtonMark& backMark = ui.buttonMark(Button::B);
	const i32 backLeft = left + kAreaWidth - HostMarkedButton::width(font, backMark, textWidth(font, "BACK"));
	m_back.layoutText(backLeft, rowTop, font, backMark, "BACK", m_hovered == kBack);
	queue(m_back);
	if (!m_input.nintendoLetters()) return;
	const ButtonMark& buttonsMark = ui.buttonMark(Button::A);
	const i32 buttonsLeft = backLeft - kGap - HostMarkedButton::width(font, buttonsMark, textWidth(font, "BUTTONS"));
	m_buttons.layoutText(buttonsLeft, rowTop, font, buttonsMark, "BUTTONS", m_hovered == kButtons);
	queue(m_buttons);
}

// The arrows show where the device can go.
void HostControlsView::queueDevice(u8 device, i32 row, i32 left, BFont& font) {
	auto& [icon, leftArrow, rightArrow] = m_devices[device];
	const i32 player = m_input.playerOfDevice(device);
	const i32 columnLeft = left + player * kColumnStep, top = m_devicesTop + row * kRowHeight + ((kRowHeight - kDeviceHeight + 1) >> 1);
	const u32 held = m_held[device];
	icon.colorize = (held != 0u && held != AllButtons) || m_hovered == kFirstDevice + device ? kHeldColor : kDeviceColor;
	icon.pos.x = static_cast<f32>(columnLeft + ((kColumnWidth - kDeviceWidth) >> 1)); icon.pos.y = static_cast<f32>(top);
	queue(icon);
	const i32 arrowTop = top + ((kDeviceHeight - static_cast<i32>(font.lineHeight()) + 1) >> 1);
	placeLabel(leftArrow, font, columnLeft + kArrowMargin, arrowTop);
	placeLabel(rightArrow, font, columnLeft + kColumnWidth - kArrowMargin - textWidth(font, rightArrow.items[0]), arrowTop);
	if (player > 0) queue(leftArrow);
	if (player < kPlayers - 1) queue(rightArrow);
}

void HostControlsView::queue(const RectRenderSubmission& rect) {
	m_commandKinds[m_commandCount] = Host2DKind::Rect; m_commandRefs[m_commandCount++].rect = &rect;
}
void HostControlsView::queue(const GlyphRenderSubmission& glyphs) {
	m_commandKinds[m_commandCount] = Host2DKind::Glyphs; m_commandRefs[m_commandCount++].glyphs = &glyphs;
}
void HostControlsView::queue(const HostImageRenderSubmission& image) {
	m_commandKinds[m_commandCount] = Host2DKind::Img; m_commandRefs[m_commandCount++].img = &image;
}
void HostControlsView::queue(const HostMarkedButton& button) {
	button.queue(&m_commandKinds[m_commandCount], &m_commandRefs[m_commandCount]);
	m_commandCount += HostMarkedButton::COMMANDS;
}

} // namespace bmsx
