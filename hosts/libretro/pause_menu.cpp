#include "pause_menu.h"
#include "host_overlay_menu.h"
#include "keyboard_row.h"
#include "player_rows.h"
#include "power_row.h"
#include "render/video_presenter.h"
#include "rewind_row.h"
#include "video_output.h"
#include <cmath>

namespace bmsx {
namespace {
using Button = InputControllerGamepadButtonBit;
// What the widest picture, of 256 pixels, has inside the edge that a television hides.
constexpr i32 kContentWidth = 230;
constexpr f64 kSafeFraction = 0.05;
constexpr i32 kBarHeight = 33;
constexpr i32 kPageTitleHeight = 24, kCancelSize = 24, kSoloContentLeft = 30;

// The targets of the pointer that belong to no row.
constexpr i32 kBarRow = 8, kBackRow = 9;
// The column of kBackRow for the game above rows that take the place of the bar.
constexpr i32 kGame = 1;

constexpr const char* kSwitchValues[] = {"OFF", "ON"};
constexpr const char* kOverscanValues[] = {"OFF", "2.5%", "5%"};
static_assert(std::size(kOverscanValues) == std::size(PICTURE_MODES));
struct CrtSwitch { const char* icon; const char* label; const char* setting; bool VideoPresenter::* flag; };
constexpr CrtSwitch kCrtSwitches[] = {
	{"menu_crt", "CRT", CRT_OPTION, &VideoPresenter::crt_postprocessing_enabled},
	{"menu_noise", "NOISE", CRT_NOISE_OPTION, &VideoPresenter::applyNoise},
	{"menu_bleed", "BLEED", CRT_COLOR_BLEED_OPTION, &VideoPresenter::applyColorBleed},
	{"menu_scanlines", "SCANLINE", CRT_SCANLINES_OPTION, &VideoPresenter::applyScanlines},
	{"menu_blur", "BLUR", CRT_BLUR_OPTION, &VideoPresenter::applyBlur},
	{"menu_glow", "GLOW", CRT_GLOW_OPTION, &VideoPresenter::applyGlow},
	{"menu_fringing", "FRINGING", CRT_FRINGING_OPTION, &VideoPresenter::applyFringing},
	{"menu_aperture", "APERTURE", CRT_APERTURE_OPTION, &VideoPresenter::applyAperture},
};
constexpr size_t kEffectsPerRow = 4;

i32 safeInset(i32 height) { return static_cast<i32>(std::lround(height * kSafeFraction)); }
}

HostPauseMenu::HostPauseMenu(VideoPresenter& presenter, Runtime& runtime, LibretroInput& input, HostRewind& rewind, HostOverlayMenu& overlay,
	HostUiInput& ui, LibretroVideoOutput& output, std::vector<HostMenuSwitch> meters)
	: m_ui(ui), m_output(output), m_meters(std::move(meters)) {
	for (const auto& [icon, label, setting, flag] : kCrtSwitches) {
		m_crt.push_back({{kSwitchValues, setting, [&presenter, flag] { return presenter.*flag ? 1 : 0; },
			[&presenter, flag](i32 index) { presenter.*flag = index != 0; }}, icon, label});
	}
	const std::span<const HostMenuSwitch> crt(m_crt);
	m_effectsPage.rows.push_back(std::make_unique<HostEffectsRow>(*this, crt.first(kEffectsPerRow), crt[0]));
	m_effectsPage.rows.push_back(std::make_unique<HostEffectsRow>(*this, crt.subspan(kEffectsPerRow), crt[0]));
	m_picturePage.rows.push_back(std::make_unique<HostCrtRow>(*this, crt[0], m_effectsPage));
	m_picturePage.rows.push_back(std::make_unique<HostChoiceRow>(*this, "menu_overscan", "OVERSCAN",
		HostMenuChoice{kOverscanValues, nullptr, [&output] { return output.picture(); }, [&output](i32 index) { output.selectPicture(index); }}, true));
	m_picturePage.rows.push_back(std::make_unique<HostMetersRow>(*this, m_meters));

	m_places.push_back({"menu_continue", "PLAY", 24, [&overlay] { overlay.dismiss(HostOverlayMenu::Outcome::Cancel); }});
	m_places.back().rows.push_back(std::make_unique<HostRewindRow>(overlay, *this, runtime, rewind));
	m_places.push_back({"device_keyboard", "KEYBOARD", 48, [&overlay] { overlay.openKeyboard(); }});
	m_places.back().rows.push_back(std::make_unique<HostKeyboardRow>(overlay, input));
	m_places.push_back({"menu_players", "PLAYERS", 42, nullptr});
	m_places.back().rows.push_back(std::make_unique<HostSeatsRow>(input));
	m_places.push_back({"menu_setup", "SETUP", 30, nullptr});
	// Other gamepads have no page here: RetroArch, where they are used, changes their buttons itself.
	if (input.nintendoLetters()) m_places.back().rows.push_back(std::make_unique<HostButtonsRow>(overlay, input));
	m_places.back().rows.push_back(std::make_unique<HostPictureRow>(*this, m_picturePage));
	m_places.push_back({"menu_power", "POWER", 30, nullptr});
	m_places.back().rows.push_back(std::make_unique<HostPowerRow>(overlay));
}

void HostPauseMenu::choose(const HostMenuChoice& choice, i32 index) {
	choice.setIndex(index);
	if (choice.setting != nullptr) m_output.setOption(choice.setting, index == 0 ? OPTION_OFF : OPTION_ON);
}

void HostPauseMenu::setSolo(bool solo) {
	if (solo == m_solo) return;
	m_solo = solo;
	if (!solo) currentRow().soloEnded();
}

void HostPauseMenu::reset() {
	m_solo = false;
	m_page = nullptr;
	m_place = 0;
	m_row = kOnBar;
	m_showsFocus = true;
}

void HostPauseMenu::openRewind() {
	reset();
	goTo(0, 0);
	m_solo = true;
}

void HostPauseMenu::openPage(HostMenuPage& page, i32 column) {
	setSolo(false);
	page.parentRow = m_row;
	m_page = &page;
	goTo(0, column);
}

void HostPauseMenu::goTo(i32 row, i32 column) {
	m_row = row;
	currentRow().enter(column);
}

void HostPauseMenu::tickInput(const HostMenuCanvas& canvas, f64 nowMs) {
	const i32 target = m_ui.pointerValid ? canvas.targetAt(m_ui.pointerX, m_ui.pointerY) : -1;
	const bool clicked = m_ui.activatePointer(target);
	const i32 captured = m_ui.pointerCapture();
	if (m_row != kOnBar) {
		const bool held = m_ui.buttonPressed(Button::A) || (captured == target && HostMenuCanvas::rowOf(target) == m_row);
		currentRow().tick(m_ui, nowMs, held);
	}
	if (m_ui.pointerChanged) tickPointer(target, captured, clicked);
	if (m_ui.pressedButtonsWord() != 0u) m_showsFocus = true;
	if (m_ui.buttonJustPressed(Button::B)) back();
	else if (m_ui.buttonJustPressed(Button::A)) pressA();
	else if (m_ui.buttonRepeatEdge(Button::Left)) moveAlong(-1);
	else if (m_ui.buttonRepeatEdge(Button::Right)) moveAlong(1);
	else if (m_ui.buttonRepeatEdge(Button::Up)) moveUp();
	else if (m_ui.buttonRepeatEdge(Button::Down)) moveDown();
}

void HostPauseMenu::tickPointer(i32 target, i32 captured, bool clicked) {
	const i32 row = HostMenuCanvas::rowOf(target), column = HostMenuCanvas::columnOf(target);
	const bool onRow = target >= 0 && row < kBarRow;
	if (m_ui.pointerJustPressed()) {
		m_showsFocus = false;
		if (!onRow) return;
		if (m_row != row) goTo(row, column);
		currentRow().pointerPressed(column, m_ui.pointerX);
	} else if (captured >= 0) {
		if (HostMenuCanvas::rowOf(captured) == m_row) currentRow().pointerMoved(m_ui.pointerX);
	} else if (clicked) {
		if (row == kBackRow) back();
		else if (row == kBarRow) {
			m_place = static_cast<size_t>(column);
			m_row = kOnBar;
			if (const auto& run = m_places[m_place].run) run();
		} else currentRow().click(column);
	} else if (onRow && !m_ui.pointerJustReleased()) {
		// A mouse shows where it is, as the buttons do.
		m_showsFocus = true;
		if (m_row != row) goTo(row, column);
		currentRow().point(column);
	}
}

void HostPauseMenu::pressA() {
	if (m_row != kOnBar) currentRow().press();
	else if (const auto& run = m_places[m_place].run) run();
	else goTo(0, 0);
}

void HostPauseMenu::back() {
	if (m_solo) setSolo(false);
	else if (m_page != nullptr) {
		m_row = m_page->parentRow;
		m_page = m_page->parent;
	} else if (m_row == kOnBar) m_place = 0;
	else m_row = kOnBar;
}

void HostPauseMenu::moveAlong(i32 step) {
	if (m_row != kOnBar) currentRow().move(step);
	else m_place = (m_place + m_places.size() + static_cast<size_t>(step)) % m_places.size();
}

void HostPauseMenu::moveUp() {
	if (m_row == kOnBar) goTo(static_cast<i32>(rows().size()) - 1, 0);
	else moveTo(m_row - 1);
}

void HostPauseMenu::moveDown() {
	if (m_row != kOnBar) moveTo(m_row + 1);
}

void HostPauseMenu::moveTo(i32 row) {
	// Up and down do not throw away the moment that the player went back to.
	if (rewinding()) return;
	setSolo(false);
	if (row >= 0 && row < static_cast<i32>(rows().size())) goTo(row, currentRow().column);
	else if (row >= 0 && m_page == nullptr) m_row = kOnBar;
}

void HostPauseMenu::draw(HostMenuCanvas& canvas) {
	const HostOverlayFrame frame = canvas.frame();
	const i32 left = (frame.logicalWidth - kContentWidth) >> 1, bottom = frame.logicalHeight - safeInset(frame.logicalHeight);
	if (m_solo) drawSolo(canvas, left, bottom);
	else if (m_page != nullptr) drawPage(canvas, left, bottom);
	else drawBar(canvas, left, bottom);
}

void HostPauseMenu::drawLogo(HostMenuCanvas& canvas) const {
	const HostOverlayFrame frame = canvas.frame();
	canvas.icon("menu_logo", (frame.logicalWidth - kContentWidth) >> 1, safeInset(frame.logicalHeight), MenuColor::Ink);
}

void HostPauseMenu::drawSolo(HostMenuCanvas& canvas, i32 left, i32 bottom) {
	const i32 height = currentRow().height, top = bottom - height - 2, cancelTop = top + ((height - kCancelSize) >> 1);
	// The moment that shows is written over the rail.
	const i32 windowTop = top - (rewinding() ? 11 : 5);
	canvas.window(windowTop);
	canvas.row = kBackRow;
	canvas.hit(kGame, 0, 0, canvas.frame().logicalWidth, windowTop);
	canvas.tile(left, cancelTop, kCancelSize, kCancelSize, MenuColor::Tile);
	canvas.iconIn("menu_cancel", left, cancelTop, kCancelSize, kCancelSize, MenuColor::Ink);
	canvas.hit(0, left - 6, cancelTop - 6, kCancelSize + 10, kCancelSize + 16);
	drawRow(canvas, m_row, left + kSoloContentLeft, top, kContentWidth - kSoloContentLeft);
}

void HostPauseMenu::drawPage(HostMenuCanvas& canvas, i32 left, i32 bottom) {
	i32 top = bottom - kPageTitleHeight;
	for (const auto& row : rows()) top -= row->height + m_page->rowGap;
	canvas.window(top);
	canvas.row = kBackRow;
	canvas.hit(kGame, 0, 0, canvas.frame().logicalWidth, top);
	canvas.tile(left, top + 4, 20, 16, MenuColor::Tile);
	canvas.iconIn("menu_cancel", left, top + 4, 20, 16, MenuColor::Ink);
	canvas.hit(0, left - 8, top - 4, 40, 26);
	canvas.text(m_page->title, left + 28, top + 9, MenuColor::Ink);
	top += kPageTitleHeight;
	for (size_t row = 0; row < rows().size(); ++row) {
		drawRow(canvas, static_cast<i32>(row), left, top, kContentWidth);
		top += rows()[row]->height + m_page->rowGap;
	}
}

void HostPauseMenu::drawBar(HostMenuCanvas& canvas, i32 left, i32 bottom) {
	const i32 barTop = bottom - kBarHeight;
	i32 top = barTop - 8;
	for (const auto& row : rows()) top -= row->height + 2;
	canvas.window(top);
	canvas.bar(barTop);
	top += 6;
	for (size_t row = 0; row < rows().size(); ++row) {
		drawRow(canvas, static_cast<i32>(row), left, top, kContentWidth);
		top += rows()[row]->height + 2;
	}
	canvas.row = kBarRow;
	i32 labels = 0;
	for (const Place& place : m_places) labels += place.width;
	const f64 gap = static_cast<f64>(kContentWidth - labels) / static_cast<f64>(m_places.size());
	f64 placeLeft = left;
	for (size_t index = 0; index < m_places.size(); ++index) {
		const Place& place = m_places[index];
		const f64 width = place.width + gap;
		const i32 x = static_cast<i32>(std::lround(placeLeft)), tileWidth = static_cast<i32>(std::lround(placeLeft + width)) - x;
		const bool here = index == m_place;
		const u32 color = here ? MenuColor::Gold : MenuColor::Ink;
		if (here) canvas.tile(x + 1, barTop + 1, tileWidth - 2, 31, MenuColor::Tile);
		canvas.iconIn(place.icon, x, barTop + 2, tileWidth, 19, color);
		canvas.textIn(place.label, x, barTop + 22, tileWidth, color);
		if (here && m_row == kOnBar && m_showsFocus) canvas.ring(x + 2, barTop + 2, tileWidth - 4, 29);
		canvas.hit(static_cast<i32>(index), x, barTop - 2, tileWidth, canvas.frame().logicalHeight - barTop + 2);
		placeLeft += width;
	}
}

void HostPauseMenu::drawRow(HostMenuCanvas& canvas, i32 row, i32 left, i32 top, i32 width) {
	canvas.row = row;
	rows()[static_cast<size_t>(row)]->draw(canvas, left, top, width, m_showsFocus && row == m_row);
}

} // namespace bmsx
