#pragma once

#include "common/primitives.h"
#include "host_keyboard_interaction.h"
#include "rewind_timeline.h"
#include "confirm_dialog.h"
#include "gamepad_view.h"
#include "input.h"
#include "ui_input.h"
#include "machine/devices/input/contracts.h"
#include "render/host_overlay/commands.h"
#include "render/shared/submissions.h"
#include <array>
#include <cstddef>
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
	PlayerDevice,
	PlayerButtons,
	ShowUsageGizmo,
	CrtPost,
	CrtNoise,
	CrtColorBleed,
	CrtScanlines,
	CrtBlur,
	CrtGlow,
	CrtFringing,
	CrtAperture,
	DeviceQuantize,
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
	// The device of PlayerDevice, or the player of PlayerButtons.
	u8 index = 0u;
	// The switch this option is a part of: it has no effect while that is off, but can still be set.
	const HostMenuOptionDef* master = nullptr;
};

// Captured by the machine owner; live overlays never inspect the running Runtime.
struct HostResourceUsage {
	std::array<f64, 3> used;
	std::array<f64, 3> total;
	static HostResourceUsage capture(const Runtime& runtime);
};

class HostOverlayMenu {
	enum class Page : u8 {
		Closed,
		Options,
		Gamepad,
		Keyboard,
		Rewind,
	};
	enum class MenuPage : u8 {
		Root,
		Display,
		Crt,
		Controls,
	};
public:
	enum class Outcome { Cancel, Accept, Discard, Retain };
	HostOverlayMenu(LibretroInput& input, HostKeyboardInteraction& keyboard, LibretroVideoOutput& output);
	HostMenuInput tickInput(Runtime& runtime, VideoPresenter& presenter, HostRewind& rewind, f64 currentTimeMs);
	void resetInputState(HostRewind& rewind);
	void dismiss(HostRewind& rewind, Outcome outcome = Outcome::Retain);
	void openRewind(HostRewind& rewind);
	void queueRenderCommands(Runtime& runtime, VideoPresenter& presenter, HostRewind& rewind);
	bool queueFrameOverlayCommands(Runtime& runtime, VideoPresenter& presenter, HostRewind& rewind, f64 hostFps);
	bool livePresentationRequired(const VideoPresenter& presenter) const;
	void queueLiveOverlayCommands(VideoPresenter& presenter, f64 hostFps, const HostResourceUsage& usage);
	bool active() const { return m_page != Page::Closed; }
	HostMenuExecution executionMode() const;

private:
	static constexpr size_t MenuPageCount = 4;
	// The controls page is the longest: the devices, the buttons of each player and BACK.
	static constexpr size_t OptionCapacity = PLAYER_DEVICE_COUNT + INPUT_CONTROLLER_PAD_COUNT + 1;
	static constexpr i32 UsageBarCount = 3;
	static constexpr size_t CommandCapacity = 128;

	void clearRenderCommands(VideoPresenter& presenter);
	void publishRenderCommands(VideoPresenter& presenter);
	void queueCommand(Host2DKind kind, Host2DRef ref);
	void transitionTo(Page next, HostRewind& rewind, Outcome outcome = Outcome::Cancel);
	HostMenuInput tickGamepadInput(HostRewind& rewind);
	HostMenuInput tickTimelineInput(Runtime& runtime, HostRewind& rewind);
	HostMenuInput handleInput(Runtime& runtime, VideoPresenter& presenter, HostRewind& rewind);
	std::span<const HostMenuOptionDef> pageOptions() const;
	void rebuildControls(HostMenuOptionDef selected);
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
	void layoutUsageGizmo(const RectBounds& bounds);
	bool tickPointerInput();
	i32 selectPointerTargetAt(i32 x, i32 y);
	LibretroInput& m_input;
	HostUiInput uiInput;

	HostRewindTimeline timeline;
	HostGamepadView m_gamepadView;
	u8 m_remapPlayer = 0u;
	Font m_tinyFont{FontVariant::Tiny};
	Page m_page = Page::Closed;
	HostKeyboardInteraction& m_keyboard;
	LibretroVideoOutput& m_output;
	bool m_showFps = false;
	MenuPage m_menuPage = MenuPage::Root;
	std::array<i32, MenuPageCount> m_selected{};
	std::array<HostMenuOptionDef, OptionCapacity> m_controlsOptions{};
	size_t m_controlsOptionCount = 0;
	u32 m_playerDeviceRevision = 0;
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
	std::array<i32, UsageBarCount> m_usagePercentCode;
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
	std::string m_fpsText;
	i32 m_fpsTextTenths = -1;
	f32 m_fpsTextWidth = 0;
};

} // namespace bmsx
