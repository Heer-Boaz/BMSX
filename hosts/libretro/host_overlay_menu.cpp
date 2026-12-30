#include "host_overlay_menu.h"

#include "common/compiler.h"
#include "common/rect.h"
#include "hid_keys.h"
#include "key_names.h"
#include "rewind.h"
#include "video_output.h"
#include "render/shared/bitmap_font.h"
#include "machine/runtime/runtime.h"
#include "render/video_presenter.h"
#include "render/host_overlay/overlay_queue.h"
#include "spec/bmsx/memory_map.h"
#include <array>
#include <algorithm>
#include <cmath>
#include <span>

namespace bmsx {

namespace {

constexpr const char* kToggleValues[] = {"OFF", "ON"};
constexpr const char* kPictureValues[] = {
	PICTURE_MODES[0].option.label, PICTURE_MODES[1].option.label, PICTURE_MODES[2].option.label,
};
constexpr f64 kFpsPeriodMs = 1000.0;
constexpr const char* kPartIndent = "  ";
constexpr i32 kUsageLabelWidth = 28;
constexpr i32 kUsageBarWidth = 54;
constexpr i32 kUsageBarHeight = 5;
constexpr i32 kUsageX = 8;
constexpr i32 kUsageBarX = kUsageX + kUsageLabelWidth;
constexpr i32 kUsageY = 8;
constexpr f32 kUsageZ = 9000.0f;
constexpr i32 kUsagePanelWidth = 112;
constexpr i32 kUsagePanelHeight = 25;
constexpr i32 kUsageRowHeight = 10;
constexpr std::array<const char*, 2> kUsageLabels{"CPU", "RAM"};

constexpr u32 keyboardHostShortcutTargets = (1u << static_cast<u32>(InputControllerGamepadButtonBit::X))
	| (1u << static_cast<u32>(InputControllerGamepadButtonBit::Start));

constexpr u32 menuKeyboardButtons = (1u << static_cast<u32>(InputControllerGamepadButtonBit::Up))
	| (1u << static_cast<u32>(InputControllerGamepadButtonBit::Down))
	| (1u << static_cast<u32>(InputControllerGamepadButtonBit::Left))
	| (1u << static_cast<u32>(InputControllerGamepadButtonBit::Right))
	| (1u << static_cast<u32>(InputControllerGamepadButtonBit::A))
	| (1u << static_cast<u32>(InputControllerGamepadButtonBit::B))
	| (1u << static_cast<u32>(InputControllerGamepadButtonBit::X))
	| (1u << static_cast<u32>(InputControllerGamepadButtonBit::LeftBumper))
	| (1u << static_cast<u32>(InputControllerGamepadButtonBit::RightBumper));

constexpr u32 onScreenKeyboardButtons = (1u << static_cast<u32>(InputControllerGamepadButtonBit::Up))
	| (1u << static_cast<u32>(InputControllerGamepadButtonBit::Down))
	| (1u << static_cast<u32>(InputControllerGamepadButtonBit::Left))
	| (1u << static_cast<u32>(InputControllerGamepadButtonBit::Right))
	| (1u << static_cast<u32>(InputControllerGamepadButtonBit::A));

constexpr u32 kPanelColor = 0xcc070707u;
constexpr u32 kHighlightColor = 0xdb1e3f60u;
constexpr u32 kTextColor = 0xffefefefu;
constexpr u32 kDimColor = 0xffb2b2b2u;
constexpr u32 kOffColor = 0xff6c6c6cu;
constexpr u32 kTitleColor = 0xff5bc6ffu;
constexpr u32 kUsagePanelColor = 0xff000000u;
constexpr u32 kUsageTextColor = 0xffffffffu;
constexpr u32 kUsageDimColor = 0xffd0d0d0u;
constexpr u32 kUsageOkColor = 0xff04d413u;
constexpr u32 kUsageWarnColor = 0xffe2d204u;
constexpr u32 kUsageDangerColor = 0xffff5134u;

// Up and down choose a row, left and right change its value, A does what it says and B leaves a page.
// CONTINUE, or the shortcut that opened the menu, goes back to the game.
constexpr HostMenuOptionDef kRootOptions[] = {
	{HostMenuOptionId::Continue, "CONTINUE", nullptr, 0},
	{HostMenuOptionId::Save, "SAVE…", nullptr, 0},
	{HostMenuOptionId::Load, "LOAD…", nullptr, 0},
	{HostMenuOptionId::Rewind, "REWIND", nullptr, 0},
	{HostMenuOptionId::OnScreenKeyboard, "ON-SCREEN KEYBOARD", nullptr, 0},
	{HostMenuOptionId::ControlsPage, "CONTROLS…", nullptr, 0},
	{HostMenuOptionId::DisplayPage, "DISPLAY…", nullptr, 0},
	{HostMenuOptionId::RebootCart, "RESTART GAME", nullptr, 0},
	{HostMenuOptionId::ExitGame, "EXIT GAME", nullptr, 0},
};
// Without SAVE and LOAD.
constexpr auto kRootOptionsWithoutSaves = [] {
	std::array<HostMenuOptionDef, std::size(kRootOptions) - 2> options{};
	options[0] = kRootOptions[0];
	std::copy(std::begin(kRootOptions) + 3, std::end(kRootOptions), options.begin() + 1);
	return options;
}();
constexpr HostMenuOptionDef kDisplayOptions[] = {
	{HostMenuOptionId::Picture, "PICTURE", kPictureValues, std::size(kPictureValues)},
	{HostMenuOptionId::CrtPage, "CRT FILTER…", nullptr, 0},
	{HostMenuOptionId::HostShowFps, "SHOW FPS", kToggleValues, 2},
	{HostMenuOptionId::ShowUsageGizmo, "SHOW USAGE", kToggleValues, 2},
	{HostMenuOptionId::Back, "BACK", nullptr, 0},
};
constexpr HostMenuOptionDef kCrtFilterOption{HostMenuOptionId::CrtPost, "FILTER", kToggleValues, 2, CRT_OPTION};
constexpr HostMenuOptionDef kCrtOptions[] = {
	kCrtFilterOption,
	{HostMenuOptionId::CrtNoise, "NOISE", kToggleValues, 2, CRT_NOISE_OPTION, &kCrtFilterOption},
	{HostMenuOptionId::CrtColorBleed, "COLOR BLEED", kToggleValues, 2, CRT_COLOR_BLEED_OPTION, &kCrtFilterOption},
	{HostMenuOptionId::CrtScanlines, "SCANLINES", kToggleValues, 2, CRT_SCANLINES_OPTION, &kCrtFilterOption},
	{HostMenuOptionId::CrtBlur, "BLUR", kToggleValues, 2, CRT_BLUR_OPTION, &kCrtFilterOption},
	{HostMenuOptionId::CrtGlow, "GLOW", kToggleValues, 2, CRT_GLOW_OPTION, &kCrtFilterOption},
	{HostMenuOptionId::CrtFringing, "FRINGING", kToggleValues, 2, CRT_FRINGING_OPTION, &kCrtFilterOption},
	{HostMenuOptionId::CrtAperture, "APERTURE", kToggleValues, 2, CRT_APERTURE_OPTION, &kCrtFilterOption},
	{HostMenuOptionId::Back, "BACK", nullptr, 0},
};

struct HostMenuPageDef {
	const char* title;
	std::span<const HostMenuOptionDef> options;
};

// Indexed by HostOverlayMenu::MenuPage.
constexpr std::array<HostMenuPageDef, 3> kMenuPages{{
	{"BMSX", kRootOptions},
	{"DISPLAY", kDisplayOptions},
	{"CRT FILTER", kCrtOptions},
}};

i32 boolIndex(bool value) {
	return value ? 1 : 0;
}

bool boolFromIndex(i32 index) {
	return index != 0;
}

void configureRect(RectRenderSubmission& submission, u32 color) {
	submission.kind = RectRenderKind::Fill;
	submission.color = color;
	submission.layer = Layer2D::IDE;
}

void configureGlyphs(GlyphRenderSubmission& submission, const char* text, u32 color) {
	submission.items.clear();
	submission.items.emplace_back(text);
	submission.item_start = 0;
	submission.item_end = static_cast<i32>(submission.items[0].size());
	submission.z = 922.0f;
	submission.color = color;
	submission.layer = Layer2D::IDE;
}

u32 usageColor(i32 percent) {
	if (percent >= 90) return kUsageDangerColor;
	if (percent >= 70) return kUsageWarnColor;
	return kUsageOkColor;
}

} // namespace

HostOverlayMenu::HostOverlayMenu(LibretroInput& input, HostKeyboardInteraction& keyboard, LibretroVideoOutput& output, const HostSaves* saves)
	: m_input(input), uiInput(input), m_controlsView(input), m_keyboard(keyboard), m_output(output) {
	if (saves != nullptr) m_savesView.emplace(*saves);
	static_assert(kMenuPages.size() == MenuPageCount);
	static_assert(std::max({std::size(kRootOptions), std::size(kDisplayOptions), std::size(kCrtOptions)}) <= OptionCapacity);
	configureRect(m_panelRect, kPanelColor);
	configureRect(m_highlightRect, kHighlightColor);
	configureRect(m_usagePanelRect, kUsagePanelColor);
	m_usagePanelRect.area = RectBounds{
		static_cast<f32>(kUsageX - 4),
		static_cast<f32>(kUsageY - 4),
		static_cast<f32>(kUsageX - 4 + kUsagePanelWidth),
		static_cast<f32>(kUsageY - 4 + kUsagePanelHeight),
		kUsageZ
	};
	configureGlyphs(m_titleGlyphs, "", kTitleColor);
	configureGlyphs(m_fpsGlyphs, "", kTitleColor);
	m_fpsGlyphs.has_background_color = true;
	m_fpsGlyphs.background_color = kUsagePanelColor;
	for (GlyphRenderSubmission& items : m_optionGlyphs) {
		configureGlyphs(items, "", kTextColor);
	}
	m_usagePercentShown.fill(-1);
	for (size_t index = 0; index < UsageBarCount; ++index) {
		const i32 rowY = kUsageY + static_cast<i32>(index) * kUsageRowHeight;
		RectRenderSubmission& background = m_usageBarBackgrounds[index];
		RectRenderSubmission& fill = m_usageBarFills[index];
		configureRect(background, kUsageDimColor);
		configureRect(fill, kUsageOkColor);
		background.area = RectBounds{
			static_cast<f32>(kUsageBarX),
			static_cast<f32>(rowY + 1),
			static_cast<f32>(kUsageBarX + kUsageBarWidth),
			static_cast<f32>(rowY + 1 + kUsageBarHeight),
			kUsageZ + 1.0f
		};
		fill.area = RectBounds{
			static_cast<f32>(kUsageBarX),
			static_cast<f32>(rowY + 1),
			static_cast<f32>(kUsageBarX),
			static_cast<f32>(rowY + 1 + kUsageBarHeight),
			kUsageZ + 2.0f
		};
		GlyphRenderSubmission& label = m_usageLabels[index];
		GlyphRenderSubmission& percent = m_usagePercents[index];
		configureGlyphs(label, kUsageLabels[index], kUsageDimColor);
		configureGlyphs(percent, "", kUsageTextColor);
		label.x = static_cast<f32>(kUsageX);
		label.y = static_cast<f32>(rowY + 1);
		label.z = kUsageZ + 3.0f;
		percent.x = static_cast<f32>(kUsageBarX + kUsageBarWidth + 1);
		percent.y = static_cast<f32>(rowY + 1);
		percent.z = kUsageZ + 3.0f;
	}
}

void HostOverlayMenu::clearRenderCommands(VideoPresenter& presenter) {
	m_commandCount = 0;
	presenter.hostOverlayQueue.clearHostMenuFrame();
}

void HostOverlayMenu::publishRenderCommands(VideoPresenter& presenter, const Host2DCommandList& commands) {
	presenter.hostOverlayQueue.publishHostMenuFrame(HostOverlayFrame{
		static_cast<i32>(presenter.displayedViewportSize.x), static_cast<i32>(presenter.displayedViewportSize.y),
		commands.commandKinds, commands.commandRefs, commands.commandCount});
}

void HostOverlayMenu::queueCommand(Host2DKind kind, Host2DRef ref) {
	m_commandKinds[m_commandCount] = kind;
	m_commandRefs[m_commandCount] = ref;
	m_commandCount += 1;
}

HostMenuExecution HostOverlayMenu::executionMode() const {
	switch (m_page) {
		case Page::Closed:
		case Page::Keyboard: return HostMenuExecution::Live;
		case Page::Rewind: return HostMenuExecution::Rewind;
		case Page::Options:
		case Page::Controls:
		case Page::Gamepad:
		case Page::Saves: return HostMenuExecution::Paused;
	}
	BMSX_UNREACHABLE();
}

HostMenuInput HostOverlayMenu::tickInput(Runtime& runtime, VideoPresenter& presenter, HostRewind& rewind, f64 currentTimeMs) {
	if (m_input.hostMenuShortcutAction() == HostMenuShortcutAction::ExitGame) {
		return HostMenuInput::SuspendGame;
	} else if (m_input.hostMenuShortcutAction() == HostMenuShortcutAction::Rewind) {
		if (m_page != Page::Rewind && rewind.available()) transitionTo(Page::Rewind, rewind);
	} else if (m_input.hostShortcutJustPressed(InputControllerGamepadButtonBit::X)) {
		transitionTo(m_page == Page::Keyboard ? Page::Closed : Page::Keyboard, rewind);
	} else if (m_input.hostMenuShortcutAction() == HostMenuShortcutAction::Menu) {
		transitionTo(m_page == Page::Closed ? Page::Options : Page::Closed, rewind);
	}
	measureFps(presenter, currentTimeMs);
	uiInput.update(currentTimeMs);
	HostMenuInput result;
	if (m_page == Page::Keyboard) {
		m_keyboard.tickInput(uiInput, m_input, currentTimeMs);
		result = HostMenuInput::Inactive;
	} else {
		result = handleInput(runtime, presenter, rewind);
	}
	uiInput.consume();
	return result;
}

// Counts the new pictures of the game; a paused game keeps its last count.
void HostOverlayMenu::measureFps(const VideoPresenter& presenter, f64 currentTimeMs) {
	const auto picture = presenter.gameFrameSequence();
	const f64 elapsedMs = currentTimeMs - m_fpsPeriodStartMs;
	if (picture != m_fpsPicture) ++m_fpsPictures;
	m_fpsPicture = picture;
	const bool paused = executionMode() == HostMenuExecution::Paused;
	if (!paused && elapsedMs < kFpsPeriodMs) return;
	if (!paused) {
		BFont* const font = presenter.default_font;
		std::string& text = m_fpsGlyphs.items[0];
		text = std::to_string(std::lround(m_fpsPictures * 1000.0 / elapsedMs)) + " FPS";
		m_fpsGlyphs.item_end = static_cast<i32>(text.size());
		m_fpsGlyphs.font = font;
		m_fpsTextWidth = font->measure(text);
	}
	m_fpsPictures = 0;
	m_fpsPeriodStartMs = currentTimeMs;
}

HostMenuInput HostOverlayMenu::handleInput(Runtime& runtime, VideoPresenter& presenter, HostRewind& rewind) {
	if (m_page == Page::Closed) return HostMenuInput::Inactive;
	if (m_page == Page::Rewind) return tickTimelineInput(runtime, rewind);
	if (m_page == Page::Controls) return tickControlsInput(rewind);
	if (m_page == Page::Gamepad) return tickGamepadInput(rewind);
	if (m_page == Page::Saves) return tickSavesInput(rewind);
	if (m_askedAction != HostMenuInput::Inactive) return tickConfirmInput(rewind);
	const bool pointerActivated = tickPointerInput();
	if (uiInput.buttonJustPressed(InputControllerGamepadButtonBit::B)) {
		if (m_menuPage != MenuPage::Root) showPage(parentPage(m_menuPage), rewind);
		return HostMenuInput::Active;
	}
	if (pointerActivated) return activateSelected(presenter, rewind);
	if (uiInput.buttonRepeatEdge(InputControllerGamepadButtonBit::Up)) moveSelection(-1);
	if (uiInput.buttonRepeatEdge(InputControllerGamepadButtonBit::Down)) moveSelection(1);
	// A change is one press: a held direction must not run through the values.
	if (uiInput.buttonJustPressed(InputControllerGamepadButtonBit::Left)) changeSelected(presenter, -1);
	if (uiInput.buttonJustPressed(InputControllerGamepadButtonBit::Right)) changeSelected(presenter, 1);
	return uiInput.buttonJustPressed(InputControllerGamepadButtonBit::A) ? activateSelected(presenter, rewind) : HostMenuInput::Active;
}

HostMenuInput HostOverlayMenu::tickControlsInput(HostRewind& rewind) {
	switch (m_controlsView.tickInput(uiInput)) {
		case HostControlsAction::Stay: break;
		case HostControlsAction::Back: transitionTo(Page::Options, rewind); break;
		case HostControlsAction::Buttons:
			m_buttonsDevice = m_controlsView.buttonsDevice();
			if (m_buttonsDevice == PLAYER_DEVICE_KEYBOARD) m_gamepadView.open(m_input.keyboardRemap);
			else m_gamepadView.open(m_input.gamepadRemaps[m_buttonsDevice - PLAYER_DEVICE_FIRST_GAMEPAD]);
			transitionTo(Page::Gamepad, rewind);
	}
	return HostMenuInput::Active;
}

HostMenuInput HostOverlayMenu::tickGamepadInput(HostRewind& rewind) {
	using Button = InputControllerGamepadButtonBit;
	const i32 target = uiInput.pointerValid ? m_gamepadView.targetAt(uiInput.pointerX, uiInput.pointerY) : -1;
	const bool clicked = uiInput.activatePointer(target);
	if (uiInput.pointerChanged && target >= 0) m_gamepadView.select(target);
	bool stays = true;
	if (m_gamepadView.asksKey()) {
		const i32 usage = m_input.physicalUsageJustPressed();
		if (clicked || usage == hid_key_usage::Escape || uiInput.gamepadButtonJustPressed(Button::A) || uiInput.gamepadButtonJustPressed(Button::B)) m_gamepadView.goBack();
		else if (usage >= 0 && KEY_NAMES[static_cast<size_t>(usage)] != nullptr) m_gamepadView.assignKey(static_cast<u8>(usage));
	} else if (uiInput.buttonJustPressed(Button::B)) stays = m_gamepadView.goBack();
	else if (uiInput.buttonJustPressed(Button::A) || clicked) stays = m_gamepadView.activate();
	else if (uiInput.buttonRepeatEdge(Button::Up)) m_gamepadView.move(0, -1);
	else if (uiInput.buttonRepeatEdge(Button::Down)) m_gamepadView.move(0, 1);
	else if (uiInput.buttonRepeatEdge(Button::Left)) m_gamepadView.move(-1, 0);
	else if (uiInput.buttonRepeatEdge(Button::Right)) m_gamepadView.move(1, 0);
	if (!stays) {
		m_controlsView.open();
		transitionTo(Page::Controls, rewind);
	}
	return HostMenuInput::Active;
}

HostMenuInput HostOverlayMenu::tickSavesInput(HostRewind& rewind) {
	switch (m_savesView->tickInput(uiInput, !rewind.active)) {
		case HostSavesAction::Stay: break;
		case HostSavesAction::Back: transitionTo(Page::Options, rewind); break;
		case HostSavesAction::Save: return HostMenuInput::SaveGame;
		case HostSavesAction::Load: transitionTo(Page::Closed, rewind); return HostMenuInput::LoadGame;
	}
	return HostMenuInput::Active;
}

HostMenuInput HostOverlayMenu::tickTimelineInput(Runtime& runtime, HostRewind& rewind) {
	const TimelineAction pointerTarget = uiInput.pointerValid
		? timeline.selectAt(uiInput.pointerX, uiInput.pointerY) : TimelineAction::None;
	const TimelineAction pointerAction = uiInput.activatePointer(static_cast<i32>(pointerTarget)) ? pointerTarget : TimelineAction::None;
	timeline.state.hoveredAction = uiInput.pointerCapturedBy(static_cast<i32>(TimelineAction::Seek)) ? TimelineAction::Seek : pointerTarget;
	if (uiInput.buttonJustPressed(InputControllerGamepadButtonBit::B)) {
		transitionTo(Page::Options, rewind);
		return HostMenuInput::Active;
	}
	if (uiInput.buttonJustPressed(InputControllerGamepadButtonBit::A) || pointerAction == TimelineAction::Resume) {
		transitionTo(Page::Closed, rewind, Outcome::Accept);
		return HostMenuInput::Inactive;
	}
	if (uiInput.buttonJustPressed(InputControllerGamepadButtonBit::X) || pointerAction == TimelineAction::Playback) {
		rewind.togglePlayback();
	} else if (pointerAction == TimelineAction::Seek || (uiInput.pointerChanged && uiInput.pointerCapturedBy(static_cast<i32>(TimelineAction::Seek)))) {
		rewind.seekTo(timeline.cyclesAt(uiInput.pointerX));
	} else {
		const bool leftBumper = uiInput.buttonRepeatEdge(InputControllerGamepadButtonBit::LeftBumper);
		const bool rightBumper = uiInput.buttonRepeatEdge(InputControllerGamepadButtonBit::RightBumper);
		const bool left = uiInput.buttonRepeatEdge(InputControllerGamepadButtonBit::Left);
		const bool right = uiInput.buttonRepeatEdge(InputControllerGamepadButtonBit::Right);
		if (leftBumper != rightBumper && !rewind.seeking() && !rewind.playing()) {
			const i32 direction = leftBumper ? -1 : 1;
			if (rewind.frameStepCycles(direction) != rewind.positionCycles()) rewind.stepFrame(direction);
		} else if (left != right) {
			rewind.seekTo(std::clamp(rewind.positionCycles() + (left ? -1 : 1) * runtime.timing.cpuHz,
				runtime.history.earliestCycles(), runtime.history.latestCycles()));
		}
	}
	return HostMenuInput::Active;
}

void HostOverlayMenu::resetInputState(HostRewind& rewind) {
	transitionTo(Page::Closed, rewind, Outcome::Discard);
}

void HostOverlayMenu::queueRenderCommands(Runtime& runtime, VideoPresenter& presenter, HostRewind& rewind) {
	if (m_page == Page::Keyboard) {
		m_keyboard.view.queueRenderCommands(presenter);
		return;
	}
	if (m_page == Page::Rewind) {
		auto& state = timeline.state;
		state.earliestCycles = runtime.history.earliestCycles(); state.latestCycles = runtime.history.latestCycles();
		state.positionCycles = rewind.positionCycles(); state.cpuHz = runtime.timing.cpuHz;
		state.seeking = rewind.seeking(); state.playing = rewind.playing();
		const auto& bounds = presenter.visibleViewportBounds;
		timeline.update(static_cast<i32>(bounds.left + 6), static_cast<i32>(bounds.bottom) - HostRewindTimeline::HEIGHT - 6,
			static_cast<i32>(bounds.right) - 6, m_tinyFont, uiInput.buttonMark(InputControllerGamepadButtonBit::X),
			uiInput.buttonMark(InputControllerGamepadButtonBit::A));
		if (presenter.presentToBackbuffer) publishRenderCommands(presenter, timeline.frame());
		return;
	}
	if (m_page == Page::Controls) {
		m_controlsView.update(presenter.visibleViewportBounds, *presenter.default_font, uiInput);
		if (presenter.presentToBackbuffer) publishRenderCommands(presenter, m_controlsView.frame());
		return;
	}
	if (m_page == Page::Gamepad) {
		m_gamepadView.update(presenter.visibleViewportBounds, *presenter.default_font, m_tinyFont, m_buttonsDevice == PLAYER_DEVICE_KEYBOARD
			? m_input.physicalPadButtonsWord() : m_input.physicalGamepadButtonsWord(m_buttonsDevice - PLAYER_DEVICE_FIRST_GAMEPAD));
		if (presenter.presentToBackbuffer) publishRenderCommands(presenter, m_gamepadView.frame());
		return;
	}
	if (m_page == Page::Saves) {
		m_savesView->update(presenter.visibleViewportBounds, *presenter.default_font, uiInput);
		if (presenter.presentToBackbuffer) publishRenderCommands(presenter, m_savesView->frame());
		return;
	}
	clearRenderCommands(presenter);
	const Host2DKind rectKind = Host2DKind::Rect;
	const Host2DKind itemsKind = Host2DKind::Glyphs;
	const char* const title = kMenuPages[static_cast<size_t>(m_menuPage)].title;
	const auto options = pageOptions();
	const i32 selected = m_selected[static_cast<size_t>(m_menuPage)];
	const bool textWasDirty = m_dirtyText || m_layoutPicture != m_output.picture();
	if (textWasDirty) {
		m_layoutPicture = m_output.picture();
		rebuildText(presenter);
	}
	BFont* font = presenter.default_font;
	const bool fontChanged = m_layoutFont != font;
	if (textWasDirty || fontChanged) {
		m_layoutFont = font;
		m_optionTextWidth = 0;
		for (size_t index = 0; index < options.size(); ++index) {
			m_optionTextWidth = std::max(m_optionTextWidth, font->measure(m_lineText[index]));
		}
	}
	const f32 lineHeight = font->lineHeight() + 2;
	const i32 padding = 4;
	const f32 titleHeight = lineHeight;
	const i32 titleGap = 4;
	const i32 topBezel = 2;
	const auto& bounds = presenter.visibleViewportBounds;
	const i32 visibleRows = std::min(static_cast<i32>(options.size()),
		static_cast<i32>((bounds.bottom - bounds.top - titleHeight - titleGap - padding * 2 - topBezel) / lineHeight));
	i32 firstRow = std::min(m_optionFirstRow, static_cast<i32>(options.size()) - visibleRows);
	if (selected < firstRow) firstRow = selected;
	else if (selected >= firstRow + visibleRows) firstRow = selected - visibleRows + 1;
	if (textWasDirty || fontChanged || firstRow != m_optionFirstRow || visibleRows != m_optionVisibleRows) {
		m_titleGlyphs.items[0] = visibleRows == static_cast<i32>(options.size()) ? std::string(title)
			: std::string(title) + " [" + std::to_string(firstRow + 1) + "-" + std::to_string(firstRow + visibleRows)
				+ "/" + std::to_string(options.size()) + "]";
		m_titleGlyphs.item_end = static_cast<i32>(m_titleGlyphs.items[0].size());
		m_titleTextWidth = font->measure(m_titleGlyphs.items[0]);
	}
	m_optionFirstRow = firstRow;
	m_optionVisibleRows = visibleRows;
	const f32 boxWidth = std::max(m_optionTextWidth, m_titleTextWidth) + padding * 2;
	const f32 boxHeight = visibleRows * lineHeight + padding * 2;
	const f32 totalHeight = titleHeight + titleGap + boxHeight;
	const f32 left = (bounds.left + bounds.right - boxWidth) / 2;
	const f32 top = (bounds.top + bounds.bottom - totalHeight - topBezel) / 2 + topBezel;
	const f32 boxTop = top + titleHeight + titleGap;
	m_optionHitRect = RectBounds{
		static_cast<f32>(left),
		static_cast<f32>(boxTop + padding),
		static_cast<f32>(left + boxWidth),
		static_cast<f32>(boxTop + padding + visibleRows * lineHeight),
		0.0f,
	};
	m_optionLineHeight = lineHeight;
	if (m_askedAction != HostMenuInput::Inactive) {
		m_confirmDialog.update(bounds, *font, uiInput);
	}
	// Input uses the layout on the next poll, even if this frame is hidden.
	if (!presenter.presentToBackbuffer) return;
	m_panelRect.area = RectBounds{left, top - topBezel, left + boxWidth, boxTop + boxHeight, 920.0f};
	queueMeters(presenter, HostResourceUsage::capture(runtime));
	queueCommand(rectKind, Host2DRef{.rect = &m_panelRect});
	m_titleGlyphs.font = font;
	m_titleGlyphs.x = static_cast<f32>(left + padding);
	m_titleGlyphs.y = static_cast<f32>(top);
	queueCommand(itemsKind, Host2DRef{.glyphs = &m_titleGlyphs});
	for (i32 row = 0; row < visibleRows; row += 1) {
		const i32 index = firstRow + row;
		const f32 y = boxTop + padding + row * lineHeight;
		if (index == selected) {
			m_highlightRect.area = RectBounds{static_cast<f32>(left), static_cast<f32>(y - 2), static_cast<f32>(left + boxWidth), static_cast<f32>(y + lineHeight - 2), 921.0f};
			queueCommand(rectKind, Host2DRef{.rect = &m_highlightRect});
		}
		GlyphRenderSubmission& items = m_optionGlyphs[static_cast<size_t>(index)];
		items.font = font;
		items.x = static_cast<f32>(left + padding);
		items.y = static_cast<f32>(y);
		const HostMenuOptionDef* master = pageOptions()[static_cast<size_t>(index)].master;
		const bool off = master != nullptr && optionIndex(presenter, *master) == 0;
		items.color = off ? kOffColor : index == selected ? kTextColor : kDimColor;
		queueCommand(itemsKind, Host2DRef{.glyphs = &items});
	}
	if (m_askedAction != HostMenuInput::Inactive) {
		m_confirmDialog.queue(&m_commandKinds[m_commandCount], &m_commandRefs[m_commandCount]);
		m_commandCount += HostConfirmDialog::COMMANDS;
	}
	publishRenderCommands(presenter, {m_commandKinds.data(), m_commandRefs.data(), m_commandCount});
}

bool HostOverlayMenu::queueFrameOverlayCommands(Runtime& runtime, VideoPresenter& presenter, HostRewind& rewind) {
	if (m_page != Page::Closed) {
		queueRenderCommands(runtime, presenter, rewind);
		return true;
	}
	// A held presentation still advances the frame clock. Only a visible
	// overlay should demand a scanout page from the frontend.
	if (!livePresentationRequired(presenter)) return false;
	queueLiveOverlayCommands(presenter, HostResourceUsage::capture(runtime));
	return true;
}

HostResourceUsage HostResourceUsage::capture(const Runtime& runtime) {
	const auto& heap = runtime.machine.cpu.heapAllocator();
	return {{static_cast<f64>(runtime.frameScheduler.lastTickCpuUsedCycles),
		static_cast<f64>(heap.floorAddress() - RAM_BASE + RUNTIME_MANAGEMENT_SIZE + heap.occupiedBytes())},
		{static_cast<f64>(runtime.frameScheduler.lastTickCpuBudgetGranted),
		static_cast<f64>(runtime.machine.memory.ramByteCount())}};
}

bool HostOverlayMenu::livePresentationRequired(const VideoPresenter& presenter) const {
	return m_page == Page::Keyboard || m_showFps || presenter.showResourceUsageGizmo;
}

void HostOverlayMenu::queueLiveOverlayCommands(VideoPresenter& presenter, const HostResourceUsage& usage) {
	if (m_page == Page::Keyboard) {
		m_keyboard.view.queueRenderCommands(presenter);
		return;
	}
	if (!presenter.presentToBackbuffer) return;
	clearRenderCommands(presenter);
	queueMeters(presenter, usage);
	publishRenderCommands(presenter, {m_commandKinds.data(), m_commandRefs.data(), m_commandCount});
}

void HostOverlayMenu::queueMeters(const VideoPresenter& presenter, const HostResourceUsage& usage) {
	// There is no count in the first second.
	if (m_showFps && m_fpsGlyphs.font != nullptr) {
		m_fpsGlyphs.x = presenter.visibleViewportBounds.right - 8.0f - m_fpsTextWidth;
		m_fpsGlyphs.y = presenter.visibleViewportBounds.top + 8.0f;
		queueCommand(Host2DKind::Glyphs, Host2DRef{.glyphs = &m_fpsGlyphs});
	}
	if (presenter.showResourceUsageGizmo) {
		layoutUsageGizmo(presenter.visibleViewportBounds);
		queueCommand(Host2DKind::Rect, Host2DRef{.rect = &m_usagePanelRect});
		for (size_t index = 0; index < UsageBarCount; ++index) queueUsageBar(index, usage.used[index], usage.total[index], presenter.default_font);
	}
}

void HostOverlayMenu::queueUsageBar(size_t index, f64 used, f64 total, BFont* font) {
	const i32 percent = used == 0.0 ? 0 : std::min(100, static_cast<i32>(std::ceil(used * 100.0 / total)));
	RectRenderSubmission& fill = m_usageBarFills[index];
	fill.area.right = fill.area.left + static_cast<f32>(kUsageBarWidth * percent / 100);
	fill.color = usageColor(percent);
	m_usageLabels[index].font = font;
	GlyphRenderSubmission& pct = m_usagePercents[index];
	pct.font = font;
	if (m_usagePercentShown[index] != percent) {
		m_usagePercentShown[index] = percent;
		pct.items[0] = std::to_string(percent) + "%";
		pct.item_end = static_cast<i32>(pct.items[0].size());
	}
	queueCommand(Host2DKind::Rect, Host2DRef{.rect = &m_usageBarBackgrounds[index]});
	if (percent > 0) queueCommand(Host2DKind::Rect, Host2DRef{.rect = &fill});
	queueCommand(Host2DKind::Glyphs, Host2DRef{.glyphs = &m_usageLabels[index]});
	queueCommand(Host2DKind::Glyphs, Host2DRef{.glyphs = &pct});
}

void HostOverlayMenu::layoutUsageGizmo(const RectBounds& bounds) {
	if (bounds.left == m_usageOriginLeft && bounds.top == m_usageOriginTop) return;
	m_usageOriginLeft = bounds.left;
	m_usageOriginTop = bounds.top;
	m_usagePanelRect.area.left = bounds.left + kUsageX - 4;
	m_usagePanelRect.area.top = bounds.top + kUsageY - 4;
	m_usagePanelRect.area.right = m_usagePanelRect.area.left + kUsagePanelWidth;
	m_usagePanelRect.area.bottom = m_usagePanelRect.area.top + kUsagePanelHeight;
	for (size_t index = 0; index < UsageBarCount; ++index) {
		const f32 left = bounds.left + kUsageBarX;
		const f32 top = bounds.top + kUsageY + index * kUsageRowHeight + 1;
		auto& background = m_usageBarBackgrounds[index].area;
		background.left = left; background.top = top;
		background.right = left + kUsageBarWidth; background.bottom = top + kUsageBarHeight;
		auto& fill = m_usageBarFills[index].area;
		fill.left = left; fill.top = top; fill.bottom = top + kUsageBarHeight;
		m_usageLabels[index].x = bounds.left + kUsageX;
		m_usageLabels[index].y = top;
		m_usagePercents[index].x = left + kUsageBarWidth + 1;
		m_usagePercents[index].y = top;
	}
}

void HostOverlayMenu::dismiss(HostRewind& rewind, Outcome outcome) {
	transitionTo(Page::Closed, rewind, outcome);
}

void HostOverlayMenu::openRewind(HostRewind& rewind) {
	transitionTo(Page::Rewind, rewind);
}

void HostOverlayMenu::transitionTo(Page next, HostRewind& rewind, Outcome outcome) {
	switch (m_page) {
		case Page::Keyboard:
			m_keyboard.close();
			break;
		case Page::Rewind:
			if (outcome == Outcome::Accept) rewind.resumeHere();
			else if (outcome == Outcome::Cancel) rewind.returnToPresent();
			else if (outcome == Outcome::Retain && rewind.active) rewind.pauseSeek();
			break;
		case Page::Closed:
		case Page::Options:
		case Page::Controls:
		case Page::Gamepad:
		case Page::Saves:
			break;
	}
	m_page = next;
	m_askedAction = HostMenuInput::Inactive;
	const u8 sources = next == Page::Closed ? HostUiInputSource::None
		: HostUiInputSource::Gamepad | HostUiInputSource::LeftStick | HostUiInputSource::Keyboard | HostUiInputSource::Pointer;
	m_input.cancelControlShortcutGestures();
	uiInput.reset(sources, next == Page::Keyboard ? onScreenKeyboardButtons : menuKeyboardButtons);
	m_input.setGamepadHostShortcutTargets(next == Page::Keyboard ? keyboardHostShortcutTargets : HOST_GAMEPAD_SHORTCUT_TARGETS);
	m_dirtyText = true;
	switch (next) {
		case Page::Closed:
			m_menuPage = MenuPage::Root;
			m_selected[static_cast<size_t>(MenuPage::Root)] = 0;
			break;
		case Page::Options:
		case Page::Controls:
		case Page::Gamepad:
		case Page::Saves:
			break;
		case Page::Keyboard:
			m_keyboard.open(m_input);
			break;
		case Page::Rewind:
			timeline.state.hoveredAction = TimelineAction::None;
			break;
	}
}

void HostOverlayMenu::openPage(MenuPage page, HostRewind& rewind) {
	m_selected[static_cast<size_t>(page)] = 0;
	showPage(page, rewind);
}

std::span<const HostMenuOptionDef> HostOverlayMenu::pageOptions() const {
	if (m_menuPage == MenuPage::Root && !m_savesView) return kRootOptionsWithoutSaves;
	return kMenuPages[static_cast<size_t>(m_menuPage)].options;
}

void HostOverlayMenu::select(i32 index) {
	m_selected[static_cast<size_t>(m_menuPage)] = index;
	m_dirtyText = true;
}

void HostOverlayMenu::ask(HostMenuInput action, std::string_view question, std::string_view acceptText) {
	m_askedAction = action;
	m_confirmDialog.ask(question, acceptText);
}

HostMenuInput HostOverlayMenu::tickConfirmInput(HostRewind& rewind) {
	const ConfirmChoice choice = m_confirmDialog.tickInput(uiInput);
	const HostMenuInput action = m_askedAction;
	if (choice == ConfirmChoice::Cancel) m_askedAction = HostMenuInput::Inactive;
	if (choice != ConfirmChoice::Accept) return HostMenuInput::Active;
	transitionTo(Page::Closed, rewind);
	return action;
}

void HostOverlayMenu::moveSelection(i32 direction) {
	const i32 count = static_cast<i32>(pageOptions().size());
	select((m_selected[static_cast<size_t>(m_menuPage)] + count + direction) % count);
}

// Changing page re-enters the menu, so a held button acts there only after its release.
void HostOverlayMenu::showPage(MenuPage page, HostRewind& rewind) {
	m_menuPage = page;
	transitionTo(Page::Options, rewind);
}

i32 HostOverlayMenu::optionIndex(const VideoPresenter& presenter, const HostMenuOptionDef& option) const {
	switch (option.id) {
		case HostMenuOptionId::ShowUsageGizmo: return boolIndex(presenter.showResourceUsageGizmo);
		case HostMenuOptionId::CrtPost: return boolIndex(presenter.crt_postprocessing_enabled);
		case HostMenuOptionId::CrtNoise: return boolIndex(presenter.applyNoise);
		case HostMenuOptionId::CrtColorBleed: return boolIndex(presenter.applyColorBleed);
		case HostMenuOptionId::CrtScanlines: return boolIndex(presenter.applyScanlines);
		case HostMenuOptionId::CrtBlur: return boolIndex(presenter.applyBlur);
		case HostMenuOptionId::CrtGlow: return boolIndex(presenter.applyGlow);
		case HostMenuOptionId::CrtFringing: return boolIndex(presenter.applyFringing);
		case HostMenuOptionId::CrtAperture: return boolIndex(presenter.applyAperture);
		case HostMenuOptionId::Picture: return m_output.picture();
		case HostMenuOptionId::HostShowFps: return boolIndex(m_showFps);
		case HostMenuOptionId::DisplayPage:
		case HostMenuOptionId::CrtPage:
		case HostMenuOptionId::ControlsPage:
		case HostMenuOptionId::Continue:
		case HostMenuOptionId::Save:
		case HostMenuOptionId::Load:
		case HostMenuOptionId::Back:
		case HostMenuOptionId::Rewind:
		case HostMenuOptionId::OnScreenKeyboard: return 0;
		case HostMenuOptionId::RebootCart: return 0;
		case HostMenuOptionId::ExitGame: return 0;
	}
	return 0;
}

void HostOverlayMenu::setOptionIndex(VideoPresenter& presenter, const HostMenuOptionDef& option, i32 value) {
	switch (option.id) {
		case HostMenuOptionId::ShowUsageGizmo: presenter.showResourceUsageGizmo = boolFromIndex(value); break;
		case HostMenuOptionId::CrtPost: presenter.crt_postprocessing_enabled = boolFromIndex(value); break;
		case HostMenuOptionId::CrtNoise: presenter.applyNoise = boolFromIndex(value); break;
		case HostMenuOptionId::CrtColorBleed: presenter.applyColorBleed = boolFromIndex(value); break;
		case HostMenuOptionId::CrtScanlines: presenter.applyScanlines = boolFromIndex(value); break;
		case HostMenuOptionId::CrtBlur: presenter.applyBlur = boolFromIndex(value); break;
		case HostMenuOptionId::CrtGlow: presenter.applyGlow = boolFromIndex(value); break;
		case HostMenuOptionId::CrtFringing: presenter.applyFringing = boolFromIndex(value); break;
		case HostMenuOptionId::CrtAperture: presenter.applyAperture = boolFromIndex(value); break;
		case HostMenuOptionId::Picture: m_output.selectPicture(value); break;
		case HostMenuOptionId::HostShowFps: m_showFps = boolFromIndex(value); break;
		case HostMenuOptionId::DisplayPage:
		case HostMenuOptionId::CrtPage:
		case HostMenuOptionId::ControlsPage:
		case HostMenuOptionId::Continue:
		case HostMenuOptionId::Save:
		case HostMenuOptionId::Load:
		case HostMenuOptionId::Back:
		case HostMenuOptionId::Rewind:
		case HostMenuOptionId::OnScreenKeyboard: break;
		case HostMenuOptionId::RebootCart: break;
		case HostMenuOptionId::ExitGame: break;
	}
}

void HostOverlayMenu::changeSelected(VideoPresenter& presenter, i32 direction) {
	const HostMenuOptionDef& option = pageOptions()[static_cast<size_t>(m_selected[static_cast<size_t>(m_menuPage)])];
	if (option.valueCount == 0) return;
	const i32 current = optionIndex(presenter, option);
	const i32 value = (current + option.valueCount + direction) % option.valueCount;
	setOptionIndex(presenter, option, value);
	if (option.setting != nullptr) m_output.setOption(option.setting, boolFromIndex(value) ? OPTION_ON : OPTION_OFF);
	m_dirtyText = true;
}

HostMenuInput HostOverlayMenu::activateSelected(VideoPresenter& presenter, HostRewind& rewind) {
	const HostMenuOptionId id = pageOptions()[static_cast<size_t>(m_selected[static_cast<size_t>(m_menuPage)])].id;
	switch (id) {
		case HostMenuOptionId::Continue:
			transitionTo(Page::Closed, rewind);
			return HostMenuInput::Inactive;
		case HostMenuOptionId::Save:
		case HostMenuOptionId::Load:
			m_savesView->open(id == HostMenuOptionId::Save ? HostSavesPurpose::Save : HostSavesPurpose::Load);
			transitionTo(Page::Saves, rewind);
			return HostMenuInput::Active;
		case HostMenuOptionId::ControlsPage:
			m_controlsView.open();
			transitionTo(Page::Controls, rewind);
			return HostMenuInput::Active;
		case HostMenuOptionId::DisplayPage:
			openPage(MenuPage::Display, rewind);
			return HostMenuInput::Active;
		case HostMenuOptionId::CrtPage:
			openPage(MenuPage::Crt, rewind);
			return HostMenuInput::Active;
		case HostMenuOptionId::Back:
			showPage(parentPage(m_menuPage), rewind);
			return HostMenuInput::Active;
		case HostMenuOptionId::Rewind:
			if (!rewind.available()) return HostMenuInput::Active;
			transitionTo(Page::Rewind, rewind);
			return HostMenuInput::Active;
		case HostMenuOptionId::OnScreenKeyboard:
			transitionTo(Page::Keyboard, rewind);
			return HostMenuInput::Inactive;
		case HostMenuOptionId::RebootCart:
			ask(HostMenuInput::RebootCart, "RESTART THE GAME?", "RESTART");
			return HostMenuInput::Active;
		case HostMenuOptionId::ExitGame:
			ask(HostMenuInput::ExitGame, "EXIT THE GAME?", "EXIT");
			return HostMenuInput::Active;
		default:
			changeSelected(presenter, 1);
			return HostMenuInput::Active;
	}
}

bool HostOverlayMenu::tickPointerInput() {
	const i32 target = uiInput.pointerValid && uiInput.pointerChanged
		? selectPointerTargetAt(uiInput.pointerX, uiInput.pointerY) : -1;
	return uiInput.activatePointer(target);
}

i32 HostOverlayMenu::selectPointerTargetAt(i32 x, i32 y) {
	if (!point_in_rect(static_cast<f32>(x), static_cast<f32>(y), m_optionHitRect)) {
		return -1;
	}
	const i32 index = m_optionFirstRow + static_cast<i32>(
		(static_cast<f32>(y) - m_optionHitRect.top)
		/ static_cast<f32>(m_optionLineHeight));
	if (index != m_selected[static_cast<size_t>(m_menuPage)]) select(index);
	return index;
}

void HostOverlayMenu::rebuildText(VideoPresenter& presenter) {
	const auto options = pageOptions();
	const i32 selected = m_selected[static_cast<size_t>(m_menuPage)];
	size_t labelWidth = 0;
	for (size_t index = 0; index < options.size(); index += 1) {
		const HostMenuOptionDef& option = options[index];
		std::string& line = m_lineText[index];
		line = option.master != nullptr ? kPartIndent : "";
		line += option.label;
		if (option.valueCount != 0) labelWidth = std::max(labelWidth, line.size());
	}
	for (i32 index = 0; index < static_cast<i32>(options.size()); index += 1) {
		const HostMenuOptionDef& option = options[static_cast<size_t>(index)];
		std::string& line = m_lineText[static_cast<size_t>(index)];
		if (option.valueCount != 0) {
			line.resize(labelWidth, ' ');
			line += index == selected ? "  ← " : "    ";
			line += option.values[optionIndex(presenter, option)];
			line += index == selected ? " →" : "  ";
		}
		GlyphRenderSubmission& items = m_optionGlyphs[static_cast<size_t>(index)];
		items.items[0] = m_lineText[static_cast<size_t>(index)];
		items.item_end = static_cast<i32>(items.items[0].size());
	}
	m_dirtyText = false;
}

} // namespace bmsx
