#pragma once

#include "common/primitives.h"
#include "host_keyboard_interaction.h"
#include "rewind_timeline.h"
#include "confirm_dialog.h"
#include "controls_view.h"
#include "gamepad_view.h"
#include "input.h"
#include "saves_view.h"
#include "ui_input.h"
#include "machine/devices/input/contracts.h"
#include "render/host_overlay/commands.h"
#include "render/shared/submissions.h"
#include <array>
#include <cstddef>
#include <optional>
#include <span>
#include <string>

namespace bmsx {

class Runtime;
class VideoPresenter;
class LibretroVideoOutput;
class HostRewind;

enum class HostMenuInput : u8 {
	Inactive,
	Active,
	RebootCart,
	ExitGame,
	SuspendGame,
	SaveGame,
	LoadGame,
};

// Derived from the current page; guest execution state never owns UI pause.
enum class HostMenuExecution : u8 {
	Live,
	Paused,
	Rewind,
};

enum class HostMenuOptionId : i32 {
	DisplayPage,
	CrtPage,
	ControlsPage,
	Back,
	Continue,
	Save,
	Load,
	ShowUsageGizmo,
	CrtPost,
	CrtNoise,
	CrtColorBleed,
	CrtScanlines,
	CrtBlur,
	CrtGlow,
	CrtFringing,
	CrtAperture,
	Picture,
	HostShowFps,
	OnScreenKeyboard,
	Rewind,
	RebootCart,
	ExitGame,
};

struct HostMenuOptionDef {
	HostMenuOptionId id;
	const char* label;
	const char* const* values;
	i32 valueCount;
	// The core option under which the frontend remembers a switch for the next game.
	const char* setting = nullptr;
	// The switch this option is a part of: it has no effect while that is off, but can still be set.
	const HostMenuOptionDef* master = nullptr;
};

// Captured by the machine owner; live overlays never inspect the running Runtime.
struct HostResourceUsage {
	std::array<f64, 2> used;
	std::array<f64, 2> total;
	static HostResourceUsage capture(const Runtime& runtime);
};

class HostOverlayMenu {
	enum class Page : u8 {
		Closed,
		Options,
		Controls,
		Gamepad,
		Saves,
		Keyboard,
		Rewind,
	};
	enum class MenuPage : u8 {
		Root,
		Display,
		Crt,
	};
public:
	enum class Outcome { Cancel, Accept, Discard, Retain };
	// Without saves where the frontend has its own.
	HostOverlayMenu(LibretroInput& input, HostKeyboardInteraction& keyboard, LibretroVideoOutput& output, const HostSaves* saves);
	HostMenuInput tickInput(Runtime& runtime, VideoPresenter& presenter, HostRewind& rewind, f64 currentTimeMs);
	void resetInputState(HostRewind& rewind);
	void dismiss(HostRewind& rewind, Outcome outcome = Outcome::Retain);
	void openRewind(HostRewind& rewind);
	void queueRenderCommands(Runtime& runtime, VideoPresenter& presenter, HostRewind& rewind);
	bool queueFrameOverlayCommands(Runtime& runtime, VideoPresenter& presenter, HostRewind& rewind);
	bool livePresentationRequired(const VideoPresenter& presenter) const;
	void queueLiveOverlayCommands(VideoPresenter& presenter, const HostResourceUsage& usage);
	bool active() const { return m_page != Page::Closed; }
	HostMenuExecution executionMode() const;
	// Of HostMenuInput::SaveGame and LoadGame.
	size_t saveSlot() const { return m_savesView->slot(); }

private:
	static constexpr size_t MenuPageCount = 3;
	static constexpr size_t OptionCapacity = 9;
	static constexpr size_t UsageBarCount = 2;
	static constexpr size_t CommandCapacity = 128;

	void clearRenderCommands(VideoPresenter& presenter);
	void publishRenderCommands(VideoPresenter& presenter, const Host2DCommandList& commands);
	void queueCommand(Host2DKind kind, Host2DRef ref);
	void transitionTo(Page next, HostRewind& rewind, Outcome outcome = Outcome::Cancel);
	HostMenuInput tickControlsInput(HostRewind& rewind);
	HostMenuInput tickGamepadInput(HostRewind& rewind);
	HostMenuInput tickSavesInput(HostRewind& rewind);
	HostMenuInput tickTimelineInput(Runtime& runtime, HostRewind& rewind);
	HostMenuInput handleInput(Runtime& runtime, VideoPresenter& presenter, HostRewind& rewind);
	std::span<const HostMenuOptionDef> pageOptions() const;
	void select(i32 index);
	void ask(HostMenuInput action, std::string_view question, std::string_view acceptText);
	HostMenuInput tickConfirmInput(HostRewind& rewind);
	void moveSelection(i32 direction);
	void changeSelected(VideoPresenter& presenter, i32 direction);
	i32 optionIndex(const VideoPresenter& presenter, const HostMenuOptionDef& option) const;
	void setOptionIndex(VideoPresenter& presenter, const HostMenuOptionDef& option, i32 value);
	static MenuPage parentPage(MenuPage page) { return page == MenuPage::Crt ? MenuPage::Display : MenuPage::Root; }
	void openPage(MenuPage page, HostRewind& rewind);
	void showPage(MenuPage page, HostRewind& rewind);
	HostMenuInput activateSelected(VideoPresenter& presenter, HostRewind& rewind);
	void rebuildText(VideoPresenter& presenter);
	void measureFps(const VideoPresenter& presenter, f64 currentTimeMs);
	void queueMeters(const VideoPresenter& presenter, const HostResourceUsage& usage);
	void queueUsageBar(size_t index, f64 used, f64 total, BFont* font);
	void layoutUsageGizmo(const RectBounds& bounds);
	bool tickPointerInput();
	i32 selectPointerTargetAt(i32 x, i32 y);
	LibretroInput& m_input;
	HostUiInput uiInput;

	HostRewindTimeline timeline;
	HostControlsView m_controlsView;
	HostGamepadView m_gamepadView;
	std::optional<HostSavesView> m_savesView;
	// Whose buttons the page shows.
	u8 m_buttonsDevice = PLAYER_DEVICE_KEYBOARD;
	Font m_tinyFont{FontVariant::Tiny};
	Page m_page = Page::Closed;
	HostKeyboardInteraction& m_keyboard;
	LibretroVideoOutput& m_output;
	bool m_showFps = false;
	MenuPage m_menuPage = MenuPage::Root;
	std::array<i32, MenuPageCount> m_selected{};
	// The action that the dialog asks about, and Inactive while it is closed.
	HostMenuInput m_askedAction = HostMenuInput::Inactive;
	HostConfirmDialog m_confirmDialog;
	bool m_dirtyText = true;
	i32 m_layoutPicture = -1;
	std::array<std::string, OptionCapacity> m_lineText;
	RectRenderSubmission m_panelRect;
	RectRenderSubmission m_highlightRect;
	GlyphRenderSubmission m_titleGlyphs;
	GlyphRenderSubmission m_fpsGlyphs;
	RectRenderSubmission m_usagePanelRect;
	f32 m_usageOriginLeft = -1;
	f32 m_usageOriginTop = -1;
	std::array<RectRenderSubmission, UsageBarCount> m_usageBarBackgrounds;
	std::array<RectRenderSubmission, UsageBarCount> m_usageBarFills;
	std::array<GlyphRenderSubmission, UsageBarCount> m_usageLabels;
	std::array<GlyphRenderSubmission, UsageBarCount> m_usagePercents;
	std::array<i32, UsageBarCount> m_usagePercentShown;
	std::array<GlyphRenderSubmission, OptionCapacity> m_optionGlyphs;
	std::array<Host2DKind, CommandCapacity> m_commandKinds;
	std::array<Host2DRef, CommandCapacity> m_commandRefs;
	RectBounds m_optionHitRect;
	f32 m_optionLineHeight = 0;
	i32 m_optionFirstRow = 0;
	i32 m_optionVisibleRows = 0;
	BFont* m_layoutFont = nullptr;
	f32 m_optionTextWidth = 0;
	f32 m_titleTextWidth = 0;
	size_t m_commandCount = 0;
	f32 m_fpsTextWidth = 0;
	std::optional<u32> m_fpsPicture;
	u32 m_fpsPictures = 0;
	f64 m_fpsPeriodStartMs = 0;
};

} // namespace bmsx
