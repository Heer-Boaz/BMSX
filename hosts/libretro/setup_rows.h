#pragma once

#include "input.h"
#include "menu_row.h"
#include <functional>
#include <span>
#include <vector>

namespace bmsx {

class HostOverlayMenu;
class HostPauseMenu;
struct HostMenuPage;

// Something the player can set to one of some values.
struct HostMenuChoice {
	std::span<const char* const> values;
	// The core option with which the frontend remembers a switch for the next game, or nullptr.
	const char* setting;
	std::function<i32()> getIndex;
	std::function<void(i32)> setIndex;
};

struct HostMenuSwitch : HostMenuChoice {
	const char* icon;
	const char* label;
};

// One of some values: left and right go along them.
class HostChoiceRow final : public HostMenuRow {
public:
	// `solo`: it changes the picture of the game, which then shows alone.
	HostChoiceRow(HostPauseMenu& menu, const char* icon, const char* label, HostMenuChoice choice, bool solo);
	void move(i32 step) override;
	void press() override;
	void point(i32) override {}
	void click(i32 column) override { choose(column); }
	void draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) override;

private:
	void choose(i32 index);
	HostPauseMenu& m_menu;
	const char* const m_icon;
	const char* const m_label;
	const HostMenuChoice m_choice;
	const bool m_solo;
};

// What the buttons of the gamepad and the keys do in the game.
class HostButtonsRow final : public HostMenuRow {
public:
	HostButtonsRow(HostOverlayMenu& overlay, LibretroInput& input);
	i32 columns() const override { return static_cast<i32>(m_doors.size()); }
	void press() override;
	void draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) override;

private:
	void findDoors();
	HostOverlayMenu& m_overlay;
	LibretroInput& m_input;
	// The gamepad that was used last.
	u8 m_gamepad = PLAYER_DEVICE_FIRST_GAMEPAD;
	// What leads to a page: the gamepad, and the keyboard when there is one.
	std::vector<u8> m_doors;
};

// The way to everything about the picture.
class HostPictureRow final : public HostMenuRow {
public:
	HostPictureRow(HostPauseMenu& menu, HostMenuPage& page);
	void press() override;
	void draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) override;

private:
	HostPauseMenu& m_menu;
	HostMenuPage& m_page;
};

// The filter off or on, and next to ON the page with its effects. Going to or from that page changes nothing.
class HostCrtRow final : public HostMenuRow {
public:
	HostCrtRow(HostPauseMenu& menu, const HostMenuChoice& filter, HostMenuPage& effects);
	void enter(i32) override { m_atDoor = false; }
	void move(i32 step) override;
	void press() override;
	void point(i32) override {}
	void click(i32 column) override;
	void draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) override;

private:
	void openDoor();
	void choose(i32 index);
	HostPauseMenu& m_menu;
	const HostMenuChoice& m_filter;
	HostMenuPage& m_effects;
	bool m_atDoor = false;
};

// Tiles that A turns on and off.
class HostEffectsRow final : public HostMenuRow {
public:
	// While `master` is off the others do nothing, but can still be set.
	HostEffectsRow(HostPauseMenu& menu, std::span<const HostMenuSwitch> switches, const HostMenuSwitch& master);
	i32 columns() const override { return static_cast<i32>(m_switches.size()); }
	void press() override;
	void draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) override;

private:
	HostPauseMenu& m_menu;
	const std::span<const HostMenuSwitch> m_switches;
	const HostMenuSwitch& m_master;
};

// What the host itself can show over the game.
class HostMetersRow final : public HostMenuRow {
public:
	HostMetersRow(HostPauseMenu& menu, std::span<const HostMenuSwitch> meters);
	i32 columns() const override { return static_cast<i32>(m_meters.size()); }
	void press() override;
	void draw(HostMenuCanvas& canvas, i32 left, i32 top, i32 width, bool focused) override;

private:
	HostPauseMenu& m_menu;
	const std::span<const HostMenuSwitch> m_meters;
};

} // namespace bmsx
