#include "host_overlay_menu.h"

#include "common/rect.h"
#include "rewind.h"
#include "video_output.h"
#include "render/shared/bitmap_font.h"
#include "machine/runtime/runtime.h"
#include "render/video_presenter.h"
#include "render/host_overlay/overlay_queue.h"
#include "spec/bmsx/memory_map.h"
#include <array>
#include <algorithm>
#include <cstdio>
#include <span>

namespace bmsx {

namespace {

constexpr const char* kToggleValues[] = {"OFF", "ON"};
constexpr const char* kDeviceQuantizeValues[] = {"FULL", "RGB565", "MSX10 3:4:3"};
constexpr const char* kPictureValues[] = {
	PICTURE_MODES[0].option.label, PICTURE_MODES[1].option.label, PICTURE_MODES[2].option.label,
};
constexpr std::array<const char*, INPUT_CONTROLLER_PAD_COUNT> kPlayerValues{"PLAYER 1", "PLAYER 2", "PLAYER 3", "PLAYER 4"};
constexpr std::array<const char*, PLAYER_DEVICE_COUNT> kPlayerDeviceLabels{
	"KEYBOARD", "GAMEPAD 1", "GAMEPAD 2", "GAMEPAD 3", "GAMEPAD 4"};
constexpr std::array<const char*, INPUT_CONTROLLER_PAD_COUNT> kPlayerButtonLabels{
	"PLAYER 1 BUTTONS…", "PLAYER 2 BUTTONS…", "PLAYER 3 BUTTONS…", "PLAYER 4 BUTTONS…"};
constexpr const char* kFpsPrefix = "HOST: ";
constexpr const char* kPartIndent = "  ";
constexpr i32 kUsageLabelWidth = 28;
constexpr i32 kUsageBarWidth = 54;
constexpr i32 kUsageBarHeight = 5;
constexpr i32 kUsageX = 8;
constexpr i32 kUsageBarX = kUsageX + kUsageLabelWidth;
constexpr i32 kUsageY = 8;
constexpr f32 kUsageZ = 9000.0f;
constexpr i32 kUsagePanelWidth = 112;
constexpr i32 kUsagePanelHeight = 32;
constexpr i32 kUsageRowHeight = 10;
constexpr i32 kUsageLowPercentTenthsLimit = 100;
constexpr i32 kUsagePercentTenthsFlag = 1000000;
constexpr std::array<const char*, 3> kUsageLabels{"CPU", "RAM", "VRAM"};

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
	{HostMenuOptionId::Rewind, "REWIND", nullptr, 0},
	{HostMenuOptionId::OnScreenKeyboard, "ON-SCREEN KEYBOARD", nullptr, 0},
	{HostMenuOptionId::ControlsPage, "CONTROLS…", nullptr, 0},
	{HostMenuOptionId::DisplayPage, "DISPLAY…", nullptr, 0},
	{HostMenuOptionId::RebootCart, "REBOOT CART", nullptr, 0},
	{HostMenuOptionId::ExitGame, "EXIT GAME", nullptr, 0},
};
constexpr HostMenuOptionDef kDisplayOptions[] = {
	{HostMenuOptionId::Picture, "PICTURE", kPictureValues, std::size(kPictureValues)},
	{HostMenuOptionId::CrtPage, "CRT FILTER…", nullptr, 0},
	{HostMenuOptionId::DeviceQuantize, "COLORS", kDeviceQuantizeValues, 3},
	{HostMenuOptionId::HostShowFps, "SHOW FPS", kToggleValues, 2},
	{HostMenuOptionId::ShowUsageGizmo, "SHOW USAGE", kToggleValues, 2},
	{HostMenuOptionId::Back, "BACK", nullptr, 0},
};
constexpr HostMenuOptionDef kCrtFilterOption{HostMenuOptionId::CrtPost, "FILTER", kToggleValues, 2};
constexpr HostMenuOptionDef kCrtOptions[] = {
	kCrtFilterOption,
	{HostMenuOptionId::CrtNoise, "NOISE", kToggleValues, 2, 0u, &kCrtFilterOption},
	{HostMenuOptionId::CrtColorBleed, "COLOR BLEED", kToggleValues, 2, 0u, &kCrtFilterOption},
	{HostMenuOptionId::CrtScanlines, "SCANLINES", kToggleValues, 2, 0u, &kCrtFilterOption},
	{HostMenuOptionId::CrtBlur, "BLUR", kToggleValues, 2, 0u, &kCrtFilterOption},
	{HostMenuOptionId::CrtGlow, "GLOW", kToggleValues, 2, 0u, &kCrtFilterOption},
	{HostMenuOptionId::CrtFringing, "FRINGING", kToggleValues, 2, 0u, &kCrtFilterOption},
	{HostMenuOptionId::CrtAperture, "APERTURE", kToggleValues, 2, 0u, &kCrtFilterOption},
	{HostMenuOptionId::Back, "BACK", nullptr, 0},
};

struct HostMenuPageDef {
	const char* title;
	std::span<const HostMenuOptionDef> options;
};

// Indexed by HostOverlayMenu::MenuPage. The rows of the controls page follow the devices.
constexpr std::array<HostMenuPageDef, 4> kMenuPages{{
	{"BMSX", kRootOptions},
	{"DISPLAY", kDisplayOptions},
	{"CRT FILTER", kCrtOptions},
	{"CONTROLS", {}},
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

u32 usageColor(double ratio) {
	if (ratio >= 0.9) return kUsageDangerColor;
	if (ratio >= 0.7) return kUsageWarnColor;
	return kUsageOkColor;
}

i32 usageFillWidth(double used, double total) {
	i32 fillWidth = static_cast<i32>(static_cast<double>(kUsageBarWidth) * used / total);
	if (used > 0.0 && fillWidth == 0) {
		fillWidth = 1;
	}
	if (fillWidth > kUsageBarWidth) {
		fillWidth = kUsageBarWidth;
	}
	return fillWidth;
}

i32 usagePercentCode(double used, double total) {
	if (used == 0.0) {
		return 0;
	}
	i32 tenths = static_cast<i32>((used * 1000.0 / total) + 0.5);
	if (tenths < kUsageLowPercentTenthsLimit) {
		if (tenths == 0) {
			tenths = 1;
		}
		return kUsagePercentTenthsFlag + tenths;
	}
	return static_cast<i32>((used * 100.0 / total) + 0.5);
}

void formatUsagePercentCode(char* target, size_t targetSize, i32 code) {
	if (code >= kUsagePercentTenthsFlag) {
		const i32 tenths = code - kUsagePercentTenthsFlag;
		const i32 whole = tenths / 10;
		std::snprintf(target, targetSize, "%d.%d%%", whole, tenths - whole * 10);
		return;
	}
	std::snprintf(target, targetSize, "%d%%", code);
}

} // namespace

HostOverlayMenu::HostOverlayMenu(LibretroInput& input, HostKeyboardInteraction& keyboard, LibretroVideoOutput& output)
	: m_input(input), uiInput(input), m_keyboard(keyboard), m_output(output) {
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
	for (GlyphRenderSubmission& items : m_optionGlyphs) {
		configureGlyphs(items, "", kTextColor);
	}
	m_usagePercentCode.fill(-1);
	for (i32 index = 0; index < UsageBarCount; index += 1) {
		const i32 rowY = kUsageY + index * kUsageRowHeight;
		RectRenderSubmission& background = m_usageBarBackgrounds[static_cast<size_t>(index)];
		RectRenderSubmission& fill = m_usageBarFills[static_cast<size_t>(index)];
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
		GlyphRenderSubmission& label = m_usageLabels[static_cast<size_t>(index)];
		GlyphRenderSubmission& percent = m_usagePercents[static_cast<size_t>(index)];
		configureGlyphs(label, kUsageLabels[static_cast<size_t>(index)], kUsageDimColor);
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

void HostOverlayMenu::publishRenderCommands(VideoPresenter& presenter) {
	presenter.hostOverlayQueue.publishHostMenuFrame(HostOverlayFrame{
		static_cast<i32>(presenter.displayedViewportSize.x), static_cast<i32>(presenter.displayedViewportSize.y),
		m_commandKinds.data(), m_commandRefs.data(), m_commandCount});
}

void HostOverlayMenu::queueCommand(Host2DKind kind, Host2DRef ref) {
	m_commandKinds[m_commandCount] = kind;
	m_commandRefs[m_commandCount] = ref;
	m_commandCount += 1;
}

HostMenuExecution HostOverlayMenu::executionMode() const {
	return m_page == Page::Options || m_page == Page::Gamepad ? HostMenuExecution::Paused
		: m_page == Page::Rewind ? HostMenuExecution::Rewind
		: HostMenuExecution::Live;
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

HostMenuInput HostOverlayMenu::handleInput(Runtime& runtime, VideoPresenter& presenter, HostRewind& rewind) {
	if (m_page == Page::Closed) return HostMenuInput::Inactive;
	if (m_page == Page::Rewind) return tickTimelineInput(runtime, rewind);
	if (m_page == Page::Gamepad) return tickGamepadInput(rewind);
	if (m_askedAction != HostMenuInput::Inactive) return tickConfirmInput(rewind);
	if (m_menuPage == MenuPage::Controls && m_playerDeviceRevision != m_input.playerDeviceRevision()) {
		rebuildControls(m_controlsOptions[static_cast<size_t>(m_selected[static_cast<size_t>(m_menuPage)])]);
	}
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

HostMenuInput HostOverlayMenu::tickGamepadInput(HostRewind& rewind) {
	const i32 target = uiInput.pointerValid ? m_gamepadView.targetAt(uiInput.pointerX, uiInput.pointerY) : -1;
	const bool clicked = uiInput.activatePointer(target);
	if (uiInput.pointerChanged && target >= 0) m_gamepadView.select(target);
	bool stays = true;
	if (uiInput.buttonJustPressed(InputControllerGamepadButtonBit::B)) stays = m_gamepadView.goBack();
	else if (uiInput.buttonJustPressed(InputControllerGamepadButtonBit::A) || clicked) stays = m_gamepadView.activate(m_input.gamepadPortRemaps[m_remapPlayer]);
	else if (uiInput.buttonRepeatEdge(InputControllerGamepadButtonBit::Up)) m_gamepadView.move(0, -1);
	else if (uiInput.buttonRepeatEdge(InputControllerGamepadButtonBit::Down)) m_gamepadView.move(0, 1);
	else if (uiInput.buttonRepeatEdge(InputControllerGamepadButtonBit::Left)) m_gamepadView.move(-1, 0);
	else if (uiInput.buttonRepeatEdge(InputControllerGamepadButtonBit::Right)) m_gamepadView.move(1, 0);
	if (!stays) transitionTo(Page::Options, rewind);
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
		if (!presenter.presentToBackbuffer) return;
		const auto& commands = timeline.frame();
		presenter.hostOverlayQueue.publishHostMenuFrame(HostOverlayFrame{
			static_cast<i32>(presenter.displayedViewportSize.x), static_cast<i32>(presenter.displayedViewportSize.y),
			commands.commandKinds, commands.commandRefs, commands.commandCount});
		return;
	}
	if (m_page == Page::Gamepad) {
		m_gamepadView.update(presenter.visibleViewportBounds, *presenter.default_font, m_tinyFont,
			m_input.gamepadPortRemaps[m_remapPlayer], m_input.physicalPlayerButtonsWord(m_remapPlayer));
		if (!presenter.presentToBackbuffer) return;
		const auto commands = m_gamepadView.frame();
		presenter.hostOverlayQueue.publishHostMenuFrame(HostOverlayFrame{
			static_cast<i32>(presenter.displayedViewportSize.x), static_cast<i32>(presenter.displayedViewportSize.y),
			commands.commandKinds, commands.commandRefs, commands.commandCount});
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
		m_confirmDialog.update(bounds, *font, uiInput.buttonMark(InputControllerGamepadButtonBit::A), uiInput.buttonMark(InputControllerGamepadButtonBit::B));
	}
	// Input uses the layout on the next poll, even if this frame is hidden.
	if (!presenter.presentToBackbuffer) return;
	m_panelRect.area = RectBounds{left, top - topBezel, left + boxWidth, boxTop + boxHeight, 920.0f};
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
	publishRenderCommands(presenter);
}

bool HostOverlayMenu::queueFrameOverlayCommands(Runtime& runtime, VideoPresenter& presenter, HostRewind& rewind, f64 hostFps) {
	if (m_page != Page::Closed) {
		queueRenderCommands(runtime, presenter, rewind);
		return true;
	}
	// A held presentation still advances the frame clock. Only a visible
	// overlay should demand a scanout page from the frontend.
	if (!livePresentationRequired(presenter)) return false;
	HostResourceUsage usage{};
	if (presenter.presentToBackbuffer && presenter.showResourceUsageGizmo) usage = HostResourceUsage::capture(runtime);
	queueLiveOverlayCommands(presenter, hostFps, usage);
	return true;
}

HostResourceUsage HostResourceUsage::capture(const Runtime& runtime) {
	const f64 vramBytes = static_cast<f64>(runtime.machine.gxGpu.readVramSnapshotBytes().size());
	return {{static_cast<f64>(runtime.cpuUsageCyclesUsed()),
		static_cast<f64>(runtime.machine.cpu.heapAllocator().floorAddress() - RAM_BASE + RUNTIME_MANAGEMENT_SIZE + runtime.machine.cpu.heapAllocator().occupiedBytes()), vramBytes},
		{static_cast<f64>(runtime.cpuUsageCyclesGranted()),
		static_cast<f64>(runtime.machine.memory.ramByteCount()), vramBytes}};
}

bool HostOverlayMenu::livePresentationRequired(const VideoPresenter& presenter) const {
	return m_page == Page::Keyboard || m_showFps || presenter.showResourceUsageGizmo;
}

void HostOverlayMenu::queueLiveOverlayCommands(VideoPresenter& presenter, f64 hostFps, const HostResourceUsage& usage) {
	if (m_page == Page::Keyboard) {
		m_keyboard.view.queueRenderCommands(presenter);
		return;
	}
	if (!presenter.presentToBackbuffer) return;
	clearRenderCommands(presenter);
	const Host2DKind rectKind = Host2DKind::Rect;
	const Host2DKind itemsKind = Host2DKind::Glyphs;
	BFont* font = presenter.default_font;
	if (m_showFps) {
		const i32 fpsTenths = static_cast<i32>((hostFps * 10.0) + 0.5);
		if (m_fpsTextTenths != fpsTenths || m_fpsGlyphs.font != font) {
			m_fpsTextTenths = fpsTenths;
			const i32 whole = fpsTenths / 10;
			char buffer[32];
			std::snprintf(buffer, sizeof(buffer), "%s%d.%d", kFpsPrefix, whole, fpsTenths - whole * 10);
			m_fpsText = buffer;
			m_fpsGlyphs.items[0] = m_fpsText;
			m_fpsGlyphs.item_end = static_cast<i32>(m_fpsGlyphs.items[0].size());
			m_fpsGlyphs.font = font;
			m_fpsTextWidth = font->measure(m_fpsText);
		}
		m_fpsGlyphs.x = presenter.visibleViewportBounds.right - 8.0f - static_cast<f32>(m_fpsTextWidth);
		m_fpsGlyphs.y = presenter.visibleViewportBounds.top + 8.0f;
		queueCommand(itemsKind, Host2DRef{.glyphs = &m_fpsGlyphs});
	}
	if (presenter.showResourceUsageGizmo) {
		layoutUsageGizmo(presenter.visibleViewportBounds);
		const auto& used = usage.used;
		const auto& total = usage.total;
		queueCommand(rectKind, Host2DRef{.rect = &m_usagePanelRect});
		for (i32 index = 0; index < UsageBarCount; index += 1) {
			const size_t offset = static_cast<size_t>(index);
			const double ratio = used[offset] / total[offset];
			const i32 fillWidth = usageFillWidth(used[offset], total[offset]);
			RectRenderSubmission& fill = m_usageBarFills[offset];
			fill.area.right = fill.area.left + fillWidth;
			fill.color = usageColor(ratio);
			GlyphRenderSubmission& label = m_usageLabels[offset];
			GlyphRenderSubmission& percent = m_usagePercents[offset];
			label.font = font;
			percent.font = font;
			const i32 percentCode = usagePercentCode(used[offset], total[offset]);
			if (m_usagePercentCode[offset] != percentCode) {
				m_usagePercentCode[offset] = percentCode;
				char buffer[32];
				formatUsagePercentCode(buffer, sizeof(buffer), percentCode);
				percent.items[0] = buffer;
				percent.item_end = static_cast<i32>(percent.items[0].size());
			}
			queueCommand(rectKind, Host2DRef{.rect = &m_usageBarBackgrounds[offset]});
			if (fillWidth > 0) {
				queueCommand(rectKind, Host2DRef{.rect = &fill});
			}
			queueCommand(itemsKind, Host2DRef{.glyphs = &label});
			queueCommand(itemsKind, Host2DRef{.glyphs = &percent});
		}
	}
	publishRenderCommands(presenter);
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
		case Page::Gamepad:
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
		case Page::Gamepad:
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
	if (page == MenuPage::Controls) rebuildControls({HostMenuOptionId::PlayerDevice, "", nullptr, 0, PLAYER_DEVICE_KEYBOARD});
	else m_selected[static_cast<size_t>(page)] = 0;
	showPage(page, rewind);
}

std::span<const HostMenuOptionDef> HostOverlayMenu::pageOptions() const {
	if (m_menuPage == MenuPage::Controls) return {m_controlsOptions.data(), m_controlsOptionCount};
	return kMenuPages[static_cast<size_t>(m_menuPage)].options;
}

// The selection stays on the same row when devices come or go. The keyboard, which is always
// there, takes over from a gamepad that left.
void HostOverlayMenu::rebuildControls(HostMenuOptionDef selected) {
	m_playerDeviceRevision = m_input.playerDeviceRevision();
	i32& row = m_selected[static_cast<size_t>(MenuPage::Controls)];
	row = 0;
	m_controlsOptionCount = 0;
	const auto add = [&](const HostMenuOptionDef& option) {
		if (option.id == selected.id && option.index == selected.index) row = static_cast<i32>(m_controlsOptionCount);
		m_controlsOptions[m_controlsOptionCount++] = option;
	};
	for (u8 device = 0; device < PLAYER_DEVICE_COUNT; ++device) {
		if (m_input.playerDeviceConnected(device))
			add({HostMenuOptionId::PlayerDevice, kPlayerDeviceLabels[device], kPlayerValues.data(), static_cast<i32>(kPlayerValues.size()), device});
	}
	for (u8 player = 0; m_input.nintendoLetters() && player < INPUT_CONTROLLER_PAD_COUNT; ++player) {
		if (m_input.playerHasGamepad(player)) add({HostMenuOptionId::PlayerButtons, kPlayerButtonLabels[player], nullptr, 0, player});
	}
	add({HostMenuOptionId::Back, "BACK", nullptr, 0});
	m_dirtyText = true;
}

void HostOverlayMenu::select(i32 index) {
	m_selected[static_cast<size_t>(m_menuPage)] = index;
	m_dirtyText = true;
}

void HostOverlayMenu::ask(HostMenuInput action, std::string_view question, std::string_view acceptText) {
	m_askedAction = action;
	m_confirmDialog.ask(question, acceptText);
}

// While the dialog asks, the menu under it gets no input.
HostMenuInput HostOverlayMenu::tickConfirmInput(HostRewind& rewind) {
	const ConfirmChoice pointerTarget = uiInput.pointerValid
		? m_confirmDialog.selectAt(uiInput.pointerX, uiInput.pointerY) : ConfirmChoice::None;
	const ConfirmChoice pointerChoice = uiInput.activatePointer(static_cast<i32>(pointerTarget)) ? pointerTarget : ConfirmChoice::None;
	m_confirmDialog.hoveredChoice = pointerTarget;
	if (uiInput.buttonJustPressed(InputControllerGamepadButtonBit::B) || pointerChoice == ConfirmChoice::Cancel) {
		m_askedAction = HostMenuInput::Inactive;
	} else if (uiInput.buttonJustPressed(InputControllerGamepadButtonBit::A) || pointerChoice == ConfirmChoice::Accept) {
		const HostMenuInput action = m_askedAction;
		transitionTo(Page::Closed, rewind);
		return action;
	}
	return HostMenuInput::Active;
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
		case HostMenuOptionId::DeviceQuantize: return static_cast<i32>(presenter.deviceQuantizeMode());
		case HostMenuOptionId::Picture: return m_output.picture();
		case HostMenuOptionId::HostShowFps: return boolIndex(m_showFps);
		case HostMenuOptionId::PlayerDevice: return m_input.playerOfDevice(option.index);
		case HostMenuOptionId::DisplayPage:
		case HostMenuOptionId::CrtPage:
		case HostMenuOptionId::ControlsPage:
		case HostMenuOptionId::PlayerButtons:
		case HostMenuOptionId::Continue:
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
		case HostMenuOptionId::DeviceQuantize: presenter.setDeviceQuantizeMode(static_cast<DeviceQuantizeMode>(value)); break;
		case HostMenuOptionId::Picture: m_output.selectPicture(value); break;
		case HostMenuOptionId::HostShowFps: m_showFps = boolFromIndex(value); break;
		case HostMenuOptionId::PlayerDevice: m_input.movePlayerDevice(option.index, static_cast<u8>(value)); break;
		case HostMenuOptionId::DisplayPage:
		case HostMenuOptionId::CrtPage:
		case HostMenuOptionId::ControlsPage:
		case HostMenuOptionId::PlayerButtons:
		case HostMenuOptionId::Continue:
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
	setOptionIndex(presenter, option, (current + option.valueCount + direction) % option.valueCount);
	m_dirtyText = true;
}

HostMenuInput HostOverlayMenu::activateSelected(VideoPresenter& presenter, HostRewind& rewind) {
	switch (pageOptions()[static_cast<size_t>(m_selected[static_cast<size_t>(m_menuPage)])].id) {
		case HostMenuOptionId::Continue:
			transitionTo(Page::Closed, rewind);
			return HostMenuInput::Inactive;
		case HostMenuOptionId::ControlsPage:
			openPage(MenuPage::Controls, rewind);
			return HostMenuInput::Active;
		case HostMenuOptionId::PlayerButtons:
			m_remapPlayer = pageOptions()[static_cast<size_t>(m_selected[static_cast<size_t>(m_menuPage)])].index;
			m_gamepadView.open(m_remapPlayer);
			transitionTo(Page::Gamepad, rewind);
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
			ask(HostMenuInput::RebootCart, "REBOOT THE CART?", "REBOOT");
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
