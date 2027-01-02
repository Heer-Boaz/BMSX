#pragma once

#include "menu_canvas.h"
#include "menu_row.h"
#include "setup_rows.h"
#include <memory>

namespace bmsx {

class HostOverlayMenu;
class HostRewind;
class HostUiInput;
class LibretroVideoOutput;
class Runtime;
class VideoPresenter;

// Rows that take the place of the bar.
struct HostMenuPage {
	const char* title;
	i32 rowGap;
	// Where B leads; nullptr is the bar.
	HostMenuPage* parent;
	std::vector<std::unique_ptr<HostMenuRow>> rows{};
	// The row that opened it.
	i32 parentRow = 0;
};

// The menu over the stopped game: a bar of places along the bottom, and above it the rows of the place where the player is.
// B goes one step back: from a row to the bar, and along the bar to PLAY.
class HostPauseMenu final {
public:
	HostPauseMenu(VideoPresenter& presenter, Runtime& runtime, LibretroInput& input, HostRewind& rewind, HostOverlayMenu& overlay,
		HostUiInput& ui, LibretroVideoOutput& output, std::vector<HostMenuSwitch> meters);

	// Sets it, and has the frontend remember it for the next game.
	void choose(const HostMenuChoice& choice, i32 index);

	// Only the row where the player is shows, so that they can see what it does to the game.
	bool solo() const { return m_solo; }
	void setSolo(bool solo);
	// The recording shows, rather than the stopped game.
	bool rewinding() const { return m_solo && m_page == nullptr && m_place == 0; }
	bool showsPlay() const { return m_page == nullptr && !m_solo && m_place == 0; }

	// Where the menu starts: PLAY, so that the button that opened it also leads back.
	void reset();
	void openRewind();
	void openPage(HostMenuPage& page, i32 column);

	void tickInput(const HostMenuCanvas& canvas, f64 nowMs);
	void draw(HostMenuCanvas& canvas);
	// In the corner that the menu leaves free.
	void drawLogo(HostMenuCanvas& canvas) const;

private:
	static constexpr i32 kOnBar = -1;
	// A place on the bar at the bottom, with the rows that stand above it while the player is there.
	struct Place {
		const char* icon;
		const char* label;
		// Of the label: what is left of the bar is divided among the places.
		i32 width;
		// What A does here at once, rather than going to the rows; not every place has one.
		std::function<void()> run;
		std::vector<std::unique_ptr<HostMenuRow>> rows{};
	};

	std::span<const std::unique_ptr<HostMenuRow>> rows() const { return m_page == nullptr ? m_places[m_place].rows : m_page->rows; }
	HostMenuRow& currentRow() const { return *rows()[static_cast<size_t>(m_row)]; }
	void goTo(i32 row, i32 column);
	void tickPointer(i32 target, i32 captured, bool clicked);
	void pressA();
	void back();
	void moveAlong(i32 step);
	void moveUp();
	void moveDown();
	void moveTo(i32 row);
	void drawSolo(HostMenuCanvas& canvas, i32 left, i32 bottom);
	void drawPage(HostMenuCanvas& canvas, i32 left, i32 bottom);
	void drawBar(HostMenuCanvas& canvas, i32 left, i32 bottom);
	void drawRow(HostMenuCanvas& canvas, i32 row, i32 left, i32 top, i32 width);

	HostUiInput& m_ui;
	LibretroVideoOutput& m_output;
	const std::vector<HostMenuSwitch> m_meters;
	// The filter itself, and its effects.
	std::vector<HostMenuSwitch> m_crt;
	HostMenuPage m_picturePage{"PICTURE", 2, nullptr};
	HostMenuPage m_effectsPage{"CRT EFFECTS", 0, &m_picturePage};
	std::vector<Place> m_places;
	size_t m_place = 0;
	// Null while the bar shows.
	HostMenuPage* m_page = nullptr;
	i32 m_row = kOnBar;
	bool m_solo = false;
	// Who presses what they see needs no ring to know where they are.
	bool m_showsFocus = true;
};

} // namespace bmsx
