#include "setup_rows.h"
#include "host_overlay_menu.h"

namespace bmsx {
namespace {
// Where the values of a row start, after its icon and its name.
constexpr i32 kValuesLeft = 80;

void drawName(HostMenuCanvas& canvas, const char* icon, const char* label, i32 left, i32 top, i32 width, i32 height, bool focused) {
	if (focused) canvas.tile(left, top, width, height, MenuColor::Row);
	canvas.iconIn(icon, left, top, 26, height, focused ? MenuColor::Gold : MenuColor::Ink);
	canvas.text(label, left + 28, top + ((height - 8) >> 1), focused ? MenuColor::Ink : MenuColor::Label);
}

void drawValue(HostMenuCanvas& canvas, const char* label, i32 left, i32 top, i32 width, bool on, bool focused) {
	canvas.tile(left, top + 1, width, 18, !on ? MenuColor::Tile : focused ? MenuColor::Gold : MenuColor::Silver);
	canvas.textIn(label, left, top + 6, width, on ? MenuColor::Dark : MenuColor::Dim);
}

// Leads to a page of its own.
void drawDoor(HostMenuCanvas& canvas, const char* label, i32 left, i32 top, i32 width, bool focused) {
	canvas.tile(left, top + 1, width, 18, focused ? MenuColor::Hot : MenuColor::Tile);
	canvas.text(label, left + 6, top + 6, MenuColor::Ink);
	canvas.textRight("→", left + width - 5, top + 6, MenuColor::Ink);
	if (focused) canvas.ring(left, top + 1, width, 18);
}
}

HostChoiceRow::HostChoiceRow(HostPauseMenu& menu, const char* icon, const char* label, HostMenuChoice choice, bool solo)
	: HostMenuRow(20), m_menu(menu), m_icon(icon), m_label(label), m_choice(std::move(choice)), m_solo(solo) {}

void HostChoiceRow::move(i32 step) {
	const i32 next = m_choice.getIndex() + step;
	if (next >= 0 && next < static_cast<i32>(m_choice.values.size())) choose(next);
}

void HostChoiceRow::press() {
	if (m_choice.values.size() == 2) choose(1 - m_choice.getIndex());
}

void HostChoiceRow::choose(i32 index) {
	m_menu.choose(m_choice, index);
	if (m_solo) m_menu.setSolo(true);
}

void HostChoiceRow::draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) {
	const i32 count = static_cast<i32>(m_choice.values.size()), step = (width - kValuesLeft) / count, index = m_choice.getIndex();
	drawName(canvas, m_icon, m_label, left, top, width, 20, focused);
	for (i32 value = 0; value < count; ++value) {
		const i32 valueLeft = left + kValuesLeft + value * step;
		drawValue(canvas, m_choice.values[static_cast<size_t>(value)], valueLeft, top, step - 2, value == index, focused);
		canvas.hit(value, valueLeft, top - 1, step, 22);
	}
}

HostButtonsRow::HostButtonsRow(HostOverlayMenu& overlay, LibretroInput& input) : HostMenuRow(20), m_overlay(overlay), m_input(input) { findDoors(); }

void HostButtonsRow::press() { m_overlay.editButtons(m_doors[static_cast<size_t>(column)]); }

void HostButtonsRow::findDoors() {
	for (u8 port = 0; port < INPUT_CONTROLLER_PAD_COUNT; ++port) {
		if (m_input.physicalGamepadButtonsWord(port) != 0u) m_gamepad = PLAYER_DEVICE_FIRST_GAMEPAD + port;
	}
	m_doors.clear();
	m_doors.push_back(m_gamepad);
	if (m_input.playerDeviceConnected(PLAYER_DEVICE_KEYBOARD)) m_doors.push_back(PLAYER_DEVICE_KEYBOARD);
}

void HostButtonsRow::draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) {
	findDoors();
	const i32 step = (width - kValuesLeft) / columns();
	drawName(canvas, "device_gamepad", "BUTTONS", left, top, width, 20, focused);
	for (i32 column = 0; column < columns(); ++column) {
		const i32 cellLeft = left + kValuesLeft + column * step;
		drawDoor(canvas, m_doors[static_cast<size_t>(column)] == PLAYER_DEVICE_KEYBOARD ? "KEYBOARD" : "GAMEPAD", cellLeft, top, step - 2, focused && this->column == column);
		canvas.hit(column, cellLeft, top - 1, step, 22);
	}
}

HostPictureRow::HostPictureRow(HostPauseMenu& menu, HostMenuPage& page) : HostMenuRow(20), m_menu(menu), m_page(page) {}

void HostPictureRow::press() { m_menu.openPage(m_page, 0); }

void HostPictureRow::draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) {
	canvas.tile(left, top, width, 20, focused ? MenuColor::Hot : MenuColor::Tile);
	canvas.iconIn("menu_display", left, top, 26, 20, focused ? MenuColor::Gold : MenuColor::Ink);
	canvas.text("PICTURE", left + 28, top + 6, MenuColor::Ink);
	canvas.textRight("CRT  OVERSCAN", left + width - 18, top + 6, MenuColor::Dim);
	canvas.textRight("→", left + width - 5, top + 6, MenuColor::Ink);
	if (focused) canvas.ring(left, top, width, 20);
	canvas.hit(0, left - 2, top - 1, width + 4, 22);
}

namespace {
constexpr i32 kCrtOff = 0, kCrtOn = 1, kCrtEffects = 2;
}

HostCrtRow::HostCrtRow(HostPauseMenu& menu, const HostMenuChoice& filter, HostMenuPage& effects)
	: HostMenuRow(20), m_menu(menu), m_filter(filter), m_effects(effects) {}

void HostCrtRow::move(i32 step) {
	const i32 index = m_filter.getIndex();
	if (m_atDoor) m_atDoor = step > 0;
	else if (step > 0 && index == kCrtOn) openDoor();
	else if (index + step == kCrtOff || index + step == kCrtOn) choose(index + step);
}

void HostCrtRow::press() {
	// The filter itself comes first there, and was just set here.
	if (m_atDoor) m_menu.openPage(m_effects, 1);
	else choose(1 - m_filter.getIndex());
}

void HostCrtRow::click(i32 column) {
	if (column == kCrtEffects) {
		openDoor();
		press();
	} else {
		m_atDoor = false;
		choose(column);
	}
}

void HostCrtRow::openDoor() {
	m_atDoor = true;
	m_menu.setSolo(false);
}

void HostCrtRow::choose(i32 index) {
	m_menu.choose(m_filter, index);
	m_menu.setSolo(true);
}

void HostCrtRow::draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) {
	// Alone, the row stands beside the button that brings the others back.
	const bool solo = m_menu.solo();
	const i32 valueLeft = left + (solo ? 52 : kValuesLeft), step = solo ? 32 : 36, doorLeft = valueLeft + 2 * step;
	drawName(canvas, "menu_crt", "CRT", left, top, width, 20, focused);
	for (i32 value = kCrtOff; value <= kCrtOn; ++value) {
		drawValue(canvas, m_filter.values[static_cast<size_t>(value)], valueLeft + value * step, top, step - 2, m_filter.getIndex() == value, focused && !m_atDoor);
		canvas.hit(value, valueLeft + value * step, top - 1, step, 22);
	}
	drawDoor(canvas, "EFFECTS", doorLeft, top, left + width - 2 - doorLeft, focused && m_atDoor);
	canvas.hit(kCrtEffects, doorLeft, top - 1, left + width - doorLeft, 22);
}

HostEffectsRow::HostEffectsRow(HostPauseMenu& menu, std::span<const HostMenuSwitch> switches, const HostMenuSwitch& master)
	: HostMenuRow(33), m_menu(menu), m_switches(switches), m_master(master) {}

void HostEffectsRow::press() {
	const HostMenuSwitch& pressed = m_switches[static_cast<size_t>(column)];
	m_menu.choose(pressed, 1 - pressed.getIndex());
}

void HostEffectsRow::draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) {
	constexpr i32 gap = 4;
	const i32 tileWidth = (width - 3 * gap) / 4;
	for (i32 index = 0; index < columns(); ++index) {
		const HostMenuSwitch& shown = m_switches[static_cast<size_t>(index)];
		const i32 tileLeft = left + index * (tileWidth + gap);
		const bool on = shown.getIndex() != 0, idle = &shown != &m_master && m_master.getIndex() == 0;
		const u32 color = on && !idle ? MenuColor::Dark : MenuColor::Dim;
		canvas.tile(tileLeft, top, tileWidth, 30, !on ? MenuColor::Empty : idle ? MenuColor::Idle : MenuColor::Silver);
		canvas.iconIn(shown.icon, tileLeft, top + 1, tileWidth, 18, color);
		canvas.textIn(shown.label, tileLeft, top + 20, tileWidth, color);
		if (focused && column == index) canvas.ring(tileLeft, top, tileWidth, 30);
		canvas.hit(index, tileLeft - 2, top - 1, tileWidth + 4, 33);
	}
}

HostMetersRow::HostMetersRow(HostPauseMenu& menu, std::span<const HostMenuSwitch> meters) : HostMenuRow(20), m_menu(menu), m_meters(meters) {}

void HostMetersRow::press() {
	const HostMenuSwitch& pressed = m_meters[static_cast<size_t>(column)];
	m_menu.choose(pressed, 1 - pressed.getIndex());
}

void HostMetersRow::draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) {
	const i32 step = (width - kValuesLeft) / columns();
	canvas.iconIn("menu_fps", left, top, 26, 20, MenuColor::Dim);
	canvas.text("SHOW", left + 28, top + 6, MenuColor::Dim);
	for (i32 index = 0; index < columns(); ++index) {
		const HostMenuSwitch& meter = m_meters[static_cast<size_t>(index)];
		const i32 tileLeft = left + kValuesLeft + index * step;
		const bool on = meter.getIndex() != 0;
		canvas.tile(tileLeft, top + 1, step - 2, 18, on ? MenuColor::Silver : MenuColor::Empty);
		canvas.textIn(meter.label, tileLeft, top + 6, step - 2, on ? MenuColor::Dark : MenuColor::Dim);
		if (focused && column == index) canvas.ring(tileLeft, top + 1, step - 2, 18);
		canvas.hit(index, tileLeft, top - 1, step, 22);
	}
}

} // namespace bmsx
