#pragma once

#include "host_keyboard_interaction.h"
#include "common/primitives.h"
#include "gamepad_view.h"
#include "input.h"
#include "pause_menu.h"
#include "ui_input.h"
#include <array>
#include <optional>

namespace bmsx {

class LibretroVideoOutput;
class HostRewind;
class Runtime;
class VideoPresenter;

enum class HostMenuInput : u8 {
	Inactive,
	Active,
	RebootSystem,
	ExitGame,
	SuspendGame,
};

enum class HostMenuExecution : u8 {
	Live,
	Paused,
	Rewind,
};

// Captured on the machine thread when the matching game image is sealed.
struct HostResourceUsage {
	std::array<f64, 2> used;
	std::array<f64, 2> total;
	static HostResourceUsage capture(const Runtime& runtime);
};

// What the host shows over the game, and which of it has the input: the menu, the on-screen keyboard and the meters.
class HostOverlayMenu final {
public:
	enum class Outcome : u8 { Cancel, Accept, Discard, Retain };
	HostOverlayMenu(VideoPresenter& presenter, Runtime& runtime, LibretroInput& input, HostRewind& rewind,
		HostKeyboardInteraction& keyboard, LibretroVideoOutput& output);

	void openKeyboard() { transitionTo(Page::Keyboard); }
	void openRewind();
	// Shows what the buttons of the device do, over the menu.
	void editButtons(u8 device);
	// Closes the menu, and has the host do this.
	void finish(HostMenuInput action);
	// What the player does in the overlay ends, and the game has the input again.
	void dismiss(Outcome outcome = Outcome::Retain) { transitionTo(Page::Closed, outcome); }

	HostMenuExecution executionMode() const;
	bool active() const { return m_page != Page::Closed; }
	HostMenuInput tickInput();

	// Whether there is something to draw while the game runs.
	bool liveOverlayShows() const;
	// Draws what is over the game now. False is nothing.
	bool queueFrameOverlayCommands(const HostResourceUsage& usage);

private:
	enum class Page : u8 {
		Closed,
		Menu,
		// What the buttons of a device do.
		Gamepad,
		Keyboard,
	};
	void transitionTo(Page next, Outcome outcome = Outcome::Cancel);
	void tickGamepadInput();
	void measureFps(f64 currentTimeMs);
	// Whether there are any.
	bool drawMeters(const HostResourceUsage& usage);
	void drawUsage(size_t index, i32 left, i32 top, const HostResourceUsage& usage);

	VideoPresenter& m_presenter;
	LibretroInput& m_input;
	HostRewind& m_rewind;
	HostKeyboardInteraction& m_keyboard;
	HostUiInput m_uiInput;
	HostMenuCanvas m_canvas;
	HostPauseMenu m_pauseMenu;
	HostGamepadView m_gamepadView;
	Font m_tinyFont{FontVariant::Tiny};
	Page m_page = Page::Closed;
	// Whose buttons the page shows.
	u8 m_buttonsDevice = PLAYER_DEVICE_FIRST_GAMEPAD;
	// What the menu ended with in this frame.
	HostMenuInput m_finished = HostMenuInput::Inactive;
	bool m_showFps = false;
	// There is no count in the first second.
	std::string m_fpsText;
	std::optional<u32> m_fpsPicture;
	u32 m_fpsPictures = 0;
	f64 m_fpsPeriodStartMs = 0;
	std::array<i32, 2> m_usagePercents{-1, -1};
	std::array<std::string, 2> m_usageTexts;
};

} // namespace bmsx
