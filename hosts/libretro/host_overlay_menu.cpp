#include "host_overlay_menu.h"

#include "hid_keys.h"
#include "key_names.h"
#include "rewind.h"
#include "machine/runtime/runtime.h"
#include "render/video_presenter.h"
#include "spec/bmsx/memory_map.h"
#include <algorithm>
#include <cmath>

namespace bmsx {

namespace {

using Button = InputControllerGamepadButtonBit;

template<typename... Buttons>
constexpr u32 buttonMask(Buttons... buttons) { return ((1u << static_cast<u32>(buttons)) | ...); }

constexpr u32 kKeyboardHostShortcutTargets = buttonMask(Button::X, Button::Start);
constexpr u32 kOnScreenKeyboardButtons = buttonMask(Button::Up, Button::Down, Button::Left, Button::Right, Button::A);
constexpr u32 kMenuKeyboardButtons = kOnScreenKeyboardButtons | buttonMask(Button::B, Button::X, Button::LeftBumper, Button::RightBumper);

constexpr f64 kFpsPeriodMs = 1000.0;
constexpr i32 kMetersMargin = 8, kMeterPadding = 4;
constexpr std::array<const char*, 2> kUsageLabels{"CPU", "RAM"};
constexpr i32 kUsageLabelWidth = 28, kUsageBarWidth = 54, kUsageBarHeight = 5, kUsageRowHeight = 10, kUsageWidth = 112, kUsageHeight = 25;
constexpr u32 kMeterColor = 0xff000000u, kUsageBarColor = 0xffd0d0d0u;
constexpr u32 kUsageOkColor = 0xff04d413u;
constexpr u32 kUsageWarnColor = 0xffe2d204u;
constexpr u32 kUsageDangerColor = 0xffff5134u;

constexpr const char* kMeterValues[] = {"OFF", "ON"};

u32 usageColor(i32 percent) {
	if (percent >= 90) return kUsageDangerColor;
	if (percent >= 70) return kUsageWarnColor;
	return kUsageOkColor;
}

} // namespace

HostResourceUsage HostResourceUsage::capture(const Runtime& runtime) {
	const auto& heap = runtime.machine.cpu.heapAllocator();
	return {{static_cast<f64>(runtime.frameScheduler.lastTickCpuUsedCycles),
		static_cast<f64>(heap.floorAddress() - RAM_BASE + RUNTIME_MANAGEMENT_SIZE + heap.occupiedBytes())},
		{static_cast<f64>(runtime.frameScheduler.lastTickCpuBudgetGranted),
		static_cast<f64>(runtime.machine.memory.ramByteCount())}};
}

HostOverlayMenu::HostOverlayMenu(VideoPresenter& presenter, Runtime& runtime, LibretroInput& input, HostRewind& rewind,
	HostKeyboardInteraction& keyboard, LibretroVideoOutput& output)
	: m_presenter(presenter), m_input(input), m_rewind(rewind), m_keyboard(keyboard), m_uiInput(input),
	  m_pauseMenu(presenter, runtime, input, rewind, *this, m_uiInput, output, {
		{{kMeterValues, nullptr, [this] { return m_showFps ? 1 : 0; }, [this](i32 index) { m_showFps = index != 0; }}, "menu_fps", "FPS"},
		{{kMeterValues, nullptr, [&presenter] { return presenter.showResourceUsageGizmo ? 1 : 0; },
			[&presenter](i32 index) { presenter.showResourceUsageGizmo = index != 0; }}, "menu_fps", "USAGE"},
	  }) {}

void HostOverlayMenu::openRewind() {
	transitionTo(Page::Menu);
	m_pauseMenu.openRewind();
}

void HostOverlayMenu::editButtons(u8 device) {
	m_buttonsDevice = device;
	if (device == PLAYER_DEVICE_KEYBOARD) m_gamepadView.open(m_input.keyboardRemap);
	else m_gamepadView.open(m_input.gamepadRemaps[device - PLAYER_DEVICE_FIRST_GAMEPAD]);
	transitionTo(Page::Gamepad);
}

void HostOverlayMenu::finish(HostMenuInput action) {
	dismiss(Outcome::Cancel);
	m_finished = action;
}

HostMenuExecution HostOverlayMenu::executionMode() const {
	switch (m_page) {
		case Page::Closed:
		case Page::Keyboard: return HostMenuExecution::Live;
		case Page::Menu: return m_pauseMenu.rewinding() ? HostMenuExecution::Rewind : HostMenuExecution::Paused;
		case Page::Gamepad: return HostMenuExecution::Paused;
	}
	return HostMenuExecution::Live;
}

HostMenuInput HostOverlayMenu::tickInput() {
	if (m_input.hostMenuShortcutAction() == HostMenuShortcutAction::ExitGame) {
		return HostMenuInput::SuspendGame;
	} else if (m_input.hostMenuShortcutAction() == HostMenuShortcutAction::Rewind) {
		if (executionMode() != HostMenuExecution::Rewind && m_rewind.available()) openRewind();
	} else if (m_input.hostShortcutJustPressed(Button::X)) {
		transitionTo(m_page == Page::Keyboard ? Page::Closed : Page::Keyboard);
	} else if (m_input.hostMenuShortcutAction() == HostMenuShortcutAction::Menu) {
		transitionTo(m_page == Page::Closed ? Page::Menu : Page::Closed);
	}
	const f64 currentTimeMs = m_input.pollTimestampMs();
	measureFps(currentTimeMs);
	m_finished = HostMenuInput::Inactive;
	m_uiInput.update(currentTimeMs);
	switch (m_page) {
		case Page::Closed: break;
		case Page::Menu: m_pauseMenu.tickInput(m_canvas, currentTimeMs); break;
		case Page::Gamepad: tickGamepadInput(); break;
		case Page::Keyboard: m_keyboard.tickInput(m_uiInput, m_input, currentTimeMs); break;
	}
	m_uiInput.consume();
	if (m_finished != HostMenuInput::Inactive) return m_finished;
	return m_page == Page::Menu || m_page == Page::Gamepad ? HostMenuInput::Active : HostMenuInput::Inactive;
}

// Counts the new pictures of the game; a paused game keeps its last count.
void HostOverlayMenu::measureFps(f64 currentTimeMs) {
	const auto picture = m_presenter.gameFrameSequence();
	const f64 elapsedMs = currentTimeMs - m_fpsPeriodStartMs;
	if (picture != m_fpsPicture) ++m_fpsPictures;
	m_fpsPicture = picture;
	const bool paused = executionMode() == HostMenuExecution::Paused;
	if (!paused && elapsedMs < kFpsPeriodMs) return;
	if (!paused) m_fpsText = std::to_string(std::lround(m_fpsPictures * 1000.0 / elapsedMs)) + " FPS";
	m_fpsPictures = 0;
	m_fpsPeriodStartMs = currentTimeMs;
}

void HostOverlayMenu::tickGamepadInput() {
	const i32 target = m_uiInput.pointerValid ? m_gamepadView.targetAt(m_uiInput.pointerX, m_uiInput.pointerY) : -1;
	const bool clicked = m_uiInput.activatePointer(target);
	if (m_uiInput.pointerChanged && target >= 0) m_gamepadView.select(target);
	bool stays = true;
	if (m_gamepadView.asksKey()) {
		const i32 usage = m_input.physicalUsageJustPressed();
		if (clicked || usage == hid_key_usage::Escape || m_uiInput.gamepadButtonJustPressed(Button::A) || m_uiInput.gamepadButtonJustPressed(Button::B)) m_gamepadView.goBack();
		else if (usage >= 0 && KEY_NAMES[static_cast<size_t>(usage)] != nullptr) m_gamepadView.assignKey(static_cast<u8>(usage));
	} else if (m_uiInput.buttonJustPressed(Button::B)) stays = m_gamepadView.goBack();
	else if (m_uiInput.buttonJustPressed(Button::A) || clicked) stays = m_gamepadView.activate();
	else if (m_uiInput.buttonRepeatEdge(Button::Up)) m_gamepadView.move(0, -1);
	else if (m_uiInput.buttonRepeatEdge(Button::Down)) m_gamepadView.move(0, 1);
	else if (m_uiInput.buttonRepeatEdge(Button::Left)) m_gamepadView.move(-1, 0);
	else if (m_uiInput.buttonRepeatEdge(Button::Right)) m_gamepadView.move(1, 0);
	if (!stays) transitionTo(Page::Menu);
}

bool HostOverlayMenu::liveOverlayShows() const {
	return m_page == Page::Keyboard || m_showFps || m_presenter.showResourceUsageGizmo;
}

bool HostOverlayMenu::queueFrameOverlayCommands(const HostResourceUsage& usage) {
	if (m_page == Page::Keyboard) {
		m_keyboard.view.queueRenderCommands(m_presenter);
		return true;
	}
	const i32 width = static_cast<i32>(m_presenter.displayedViewportSize.x), height = static_cast<i32>(m_presenter.displayedViewportSize.y);
	HostOverlayFrame frame;
	if (m_page == Page::Gamepad) {
		m_gamepadView.update(m_presenter.visibleViewportBounds, *m_presenter.default_font, m_tinyFont, m_buttonsDevice == PLAYER_DEVICE_KEYBOARD
			? m_input.physicalPadButtonsWord() : m_input.physicalGamepadButtonsWord(m_buttonsDevice - PLAYER_DEVICE_FIRST_GAMEPAD));
		const Host2DCommandList commands = m_gamepadView.frame();
		frame = {width, height, commands.commandKinds, commands.commandRefs, commands.commandCount};
	} else {
		m_canvas.begin(width, height, *m_presenter.default_font, m_input.pollTimestampMs());
		const bool metered = drawMeters(usage);
		if (m_page == Page::Menu) {
			m_pauseMenu.draw(m_canvas);
			if (!metered && m_pauseMenu.showsPlay()) m_pauseMenu.drawLogo(m_canvas);
		}
		frame = m_canvas.frame();
	}
	// The pointer uses the layout on the next poll, even if this frame is hidden.
	if (frame.commandCount == 0 || !m_presenter.presentToBackbuffer) {
		m_presenter.hostOverlayQueue.clearHostMenuFrame();
		return frame.commandCount != 0;
	}
	m_presenter.hostOverlayQueue.publishHostMenuFrame(frame);
	return true;
}

bool HostOverlayMenu::drawMeters(const HostResourceUsage& usage) {
	const RectBounds& bounds = m_presenter.visibleViewportBounds;
	const i32 left = static_cast<i32>(bounds.left), top = static_cast<i32>(bounds.top), right = static_cast<i32>(bounds.right);
	if (m_showFps) {
		const i32 width = m_canvas.textWidth(m_fpsText) + 2 * kMeterPadding, fpsLeft = right - kMetersMargin - width;
		m_canvas.fill(fpsLeft, top + kMeterPadding, width, 15, kMeterColor);
		m_canvas.text(m_fpsText, fpsLeft + kMeterPadding, top + 2 * kMeterPadding, MenuColor::Gold);
	}
	if (m_presenter.showResourceUsageGizmo) {
		m_canvas.fill(left + kMeterPadding, top + kMeterPadding, kUsageWidth, kUsageHeight, kMeterColor);
		for (size_t index = 0; index < kUsageLabels.size(); ++index) {
			drawUsage(index, left + kMetersMargin, top + kMetersMargin + 1 + static_cast<i32>(index) * kUsageRowHeight, usage);
		}
	}
	return m_showFps || m_presenter.showResourceUsageGizmo;
}

void HostOverlayMenu::drawUsage(size_t index, i32 left, i32 top, const HostResourceUsage& usage) {
	const f64 used = usage.used[index];
	const i32 percent = used == 0.0 ? 0 : std::min(100, static_cast<i32>(std::ceil(used * 100.0 / usage.total[index])));
	if (percent != m_usagePercents[index]) {
		m_usagePercents[index] = percent;
		m_usageTexts[index] = std::to_string(percent) + "%";
	}
	const i32 barLeft = left + kUsageLabelWidth;
	m_canvas.text(kUsageLabels[index], left, top, kUsageBarColor);
	m_canvas.fill(barLeft, top, kUsageBarWidth, kUsageBarHeight, kUsageBarColor);
	m_canvas.fill(barLeft, top, kUsageBarWidth * percent / 100, kUsageBarHeight, usageColor(percent));
	m_canvas.text(m_usageTexts[index], barLeft + kUsageBarWidth + 1, top, MenuColor::Ink);
}

// Every page starts without the buttons that are still down from the one before it.
void HostOverlayMenu::transitionTo(Page next, Outcome outcome) {
	switch (m_page) {
		case Page::Keyboard:
			m_keyboard.close();
			break;
		case Page::Menu:
			if (!m_pauseMenu.rewinding()) break;
			if (outcome == Outcome::Accept) m_rewind.resumeHere();
			else if (outcome == Outcome::Cancel) m_rewind.returnToPresent();
			else if (outcome == Outcome::Retain && m_rewind.active) m_rewind.pauseSeek();
			break;
		case Page::Closed:
		case Page::Gamepad:
			break;
	}
	m_page = next;
	const u8 sources = next == Page::Closed ? HostUiInputSource::None
		: HostUiInputSource::Gamepad | HostUiInputSource::LeftStick | HostUiInputSource::Keyboard | HostUiInputSource::Pointer;
	m_input.cancelControlShortcutGestures();
	m_uiInput.reset(sources, next == Page::Keyboard ? kOnScreenKeyboardButtons : kMenuKeyboardButtons);
	m_input.setGamepadHostShortcutTargets(next == Page::Keyboard ? kKeyboardHostShortcutTargets : HOST_GAMEPAD_SHORTCUT_TARGETS);
	switch (next) {
		case Page::Closed:
			m_pauseMenu.reset();
			break;
		case Page::Keyboard:
			m_pauseMenu.reset();
			m_keyboard.open(m_input);
			break;
		case Page::Menu:
		case Page::Gamepad:
			break;
	}
}

} // namespace bmsx
