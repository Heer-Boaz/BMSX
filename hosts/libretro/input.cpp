#include "input.h"

#include "hid_keys.h"
#include "machine/common/numeric.h"

#include <algorithm>
#include <array>

namespace bmsx {
namespace {

constexpr unsigned kLibretroButtonCount = 16u;

// RetroPad uses SNES face labels; BMSX follows the standard positional ABI.
constexpr std::array<InputControllerGamepadButtonBit, kLibretroButtonCount> kLibretroButtons = {
	InputControllerGamepadButtonBit::A,
	InputControllerGamepadButtonBit::X,
	InputControllerGamepadButtonBit::Select,
	InputControllerGamepadButtonBit::Start,
	InputControllerGamepadButtonBit::Up,
	InputControllerGamepadButtonBit::Down,
	InputControllerGamepadButtonBit::Left,
	InputControllerGamepadButtonBit::Right,
	InputControllerGamepadButtonBit::B,
	InputControllerGamepadButtonBit::Y,
	InputControllerGamepadButtonBit::LeftBumper,
	InputControllerGamepadButtonBit::RightBumper,
	InputControllerGamepadButtonBit::LeftTrigger,
	InputControllerGamepadButtonBit::RightTrigger,
	InputControllerGamepadButtonBit::LeftStick,
	InputControllerGamepadButtonBit::RightStick,
};

constexpr u32 kTerminalShortcutMask =
	1u << static_cast<u32>(InputControllerGamepadButtonBit::Right);
constexpr u32 kMenuShortcutMask =
	1u << static_cast<u32>(InputControllerGamepadButtonBit::Start);
constexpr u32 kHostShortcutModifier =
	1u << static_cast<u32>(InputControllerGamepadButtonBit::Select);
constexpr u32 kKeyboardHostShortcutTargets = kTerminalShortcutMask
	| kMenuShortcutMask;

// The console mapping of the physical keyboard, as in cartlib's default for player 1.
struct KeyboardPadBinding { InputControllerGamepadButtonBit button; u8 usage; };
constexpr auto kKeyboardPadBindings = std::to_array<KeyboardPadBinding>({
	{InputControllerGamepadButtonBit::A, hid_key_usage::X},
	{InputControllerGamepadButtonBit::B, hid_key_usage::C},
	{InputControllerGamepadButtonBit::X, hid_key_usage::Z},
	{InputControllerGamepadButtonBit::Y, hid_key_usage::S},
	{InputControllerGamepadButtonBit::LeftBumper, hid_key_usage::ShiftLeft},
	{InputControllerGamepadButtonBit::RightBumper, hid_key_usage::ShiftRight},
	{InputControllerGamepadButtonBit::LeftTrigger, hid_key_usage::ControlLeft},
	{InputControllerGamepadButtonBit::RightTrigger, hid_key_usage::AltLeft},
	{InputControllerGamepadButtonBit::Select, hid_key_usage::ControlRight},
	{InputControllerGamepadButtonBit::Start, hid_key_usage::AltRight},
	{InputControllerGamepadButtonBit::LeftStick, hid_key_usage::Q},
	{InputControllerGamepadButtonBit::RightStick, hid_key_usage::E},
	{InputControllerGamepadButtonBit::Up, hid_key_usage::ArrowUp},
	{InputControllerGamepadButtonBit::Down, hid_key_usage::ArrowDown},
	{InputControllerGamepadButtonBit::Left, hid_key_usage::ArrowLeft},
	{InputControllerGamepadButtonBit::Right, hid_key_usage::ArrowRight},
	{InputControllerGamepadButtonBit::Home, hid_key_usage::Escape},
	{InputControllerGamepadButtonBit::Touchpad, hid_key_usage::Space},
});

constexpr std::array<i16, RETROK_LAST> makeRetroKeyHidUsages() {
	std::array<i16, RETROK_LAST> usages{};
	usages.fill(-1);
	for (unsigned key = RETROK_a; key <= RETROK_z; key += 1u) {
		usages[key] = static_cast<i16>(4u + key - RETROK_a);
	}
	for (unsigned key = RETROK_1; key <= RETROK_9; key += 1u) {
		usages[key] = static_cast<i16>(30u + key - RETROK_1);
	}
	usages[RETROK_0] = 39;
	usages[RETROK_RETURN] = hid_key_usage::Enter;
	usages[RETROK_ESCAPE] = 41;
	usages[RETROK_BACKSPACE] = hid_key_usage::Backspace;
	usages[RETROK_TAB] = 43;
	usages[RETROK_SPACE] = 44;
	usages[RETROK_MINUS] = 45;
	usages[RETROK_EQUALS] = 46;
	usages[RETROK_LEFTBRACKET] = 47;
	usages[RETROK_RIGHTBRACKET] = 48;
	usages[RETROK_BACKSLASH] = 49;
	usages[RETROK_SEMICOLON] = 51;
	usages[RETROK_QUOTE] = 52;
	usages[RETROK_BACKQUOTE] = 53;
	usages[RETROK_COMMA] = 54;
	usages[RETROK_PERIOD] = 55;
	usages[RETROK_SLASH] = 56;
	usages[RETROK_CAPSLOCK] = 57;
	for (unsigned key = RETROK_F1; key <= RETROK_F12; key += 1u) {
		usages[key] = static_cast<i16>(58u + key - RETROK_F1);
	}
	usages[RETROK_PRINT] = 70;
	usages[RETROK_SCROLLOCK] = 71;
	usages[RETROK_PAUSE] = 72;
	usages[RETROK_INSERT] = 73;
	usages[RETROK_HOME] = 74;
	usages[RETROK_PAGEUP] = 75;
	usages[RETROK_DELETE] = 76;
	usages[RETROK_END] = 77;
	usages[RETROK_PAGEDOWN] = 78;
	usages[RETROK_RIGHT] = hid_key_usage::ArrowRight;
	usages[RETROK_LEFT] = hid_key_usage::ArrowLeft;
	usages[RETROK_DOWN] = hid_key_usage::ArrowDown;
	usages[RETROK_UP] = hid_key_usage::ArrowUp;
	usages[RETROK_NUMLOCK] = 83;
	usages[RETROK_KP_DIVIDE] = 84;
	usages[RETROK_KP_MULTIPLY] = 85;
	usages[RETROK_KP_MINUS] = 86;
	usages[RETROK_KP_PLUS] = 87;
	usages[RETROK_KP_ENTER] = hid_key_usage::NumpadEnter;
	for (unsigned key = RETROK_KP1; key <= RETROK_KP9; key += 1u) {
		usages[key] = static_cast<i16>(89u + key - RETROK_KP1);
	}
	usages[RETROK_KP0] = 98;
	usages[RETROK_KP_PERIOD] = 99;
	usages[RETROK_OEM_102] = 100;
	usages[RETROK_MENU] = 101;
	usages[RETROK_POWER] = 102;
	usages[RETROK_KP_EQUALS] = 103;
	for (unsigned key = RETROK_F13; key <= RETROK_F15; key += 1u) {
		usages[key] = static_cast<i16>(104u + key - RETROK_F13);
	}
	usages[RETROK_LCTRL] = 224;
	usages[RETROK_LSHIFT] = hid_key_usage::ShiftLeft;
	usages[RETROK_LALT] = 226;
	usages[RETROK_LMETA] = 227;
	usages[RETROK_LSUPER] = 227;
	usages[RETROK_RCTRL] = 228;
	usages[RETROK_RSHIFT] = hid_key_usage::ShiftRight;
	usages[RETROK_RALT] = 230;
	usages[RETROK_RMETA] = 231;
	usages[RETROK_RSUPER] = 231;
	return usages;
}

constexpr std::array<i16, RETROK_LAST> kRetroKeyHidUsages =
	makeRetroKeyHidUsages();

f32 normalizeAxis(i16 value) {
	// Libretro exposes the complete signed 16-bit range. Preserve both endpoints.
	return static_cast<f32>(value)
		/ (value < 0 ? 32768.0F : 32767.0F);
}

i32 pointerAxisToViewport(i16 value, i32 extent) {
	const i32 clamped = std::clamp(static_cast<i32>(value), -32767, 32767);
	return static_cast<i32>(
		(static_cast<i64>(clamped + 32767) * static_cast<i64>(extent - 1)
			+ 32767)
		/ 65534);
}

bool keyUsagePressed(
		const std::array<u32, INPUT_CONTROLLER_KEY_WORD_COUNT>& words,
		u8 usage) {
	const size_t word = static_cast<size_t>(usage) >> 5u;
	return (words[word] & (1u << (static_cast<u32>(usage) & 31u))) != 0u;
}

void mergeTrigger(InputControllerPadSnapshot& pad, const InputControllerPadSnapshot& gamepad, InputControllerGamepadAxis axis) {
	const size_t index = static_cast<size_t>(axis);
	pad.axesQ16[index] = std::max(pad.axesQ16[index], gamepad.axesQ16[index]);
}

void mergeStick(InputControllerPadSnapshot& pad, const InputControllerPadSnapshot& gamepad, InputControllerGamepadAxis xAxis) {
	const size_t index = static_cast<size_t>(xAxis);
	const auto deflection = [index](const InputControllerPadSnapshot& source) {
		const i64 x = toSignedWord(source.axesQ16[index]);
		const i64 y = toSignedWord(source.axesQ16[index + 1u]);
		return x * x + y * y;
	};
	if (deflection(gamepad) > deflection(pad)) {
		pad.axesQ16[index] = gamepad.axesQ16[index];
		pad.axesQ16[index + 1u] = gamepad.axesQ16[index + 1u];
	}
}

// All gamepads of a player work one pad together: a button is down while any of them
// holds it, and the stick or trigger that is pushed furthest counts.
void mergeGamepad(InputControllerPadSnapshot& pad, const InputControllerPadSnapshot& gamepad) {
	pad.buttons |= gamepad.buttons;
	mergeStick(pad, gamepad, InputControllerGamepadAxis::LeftX);
	mergeStick(pad, gamepad, InputControllerGamepadAxis::RightX);
	mergeTrigger(pad, gamepad, InputControllerGamepadAxis::LeftTrigger);
	mergeTrigger(pad, gamepad, InputControllerGamepadAxis::RightTrigger);
}

} // namespace

LibretroInput::LibretroInput(
		bmsx_supervisor_request_line_t supervisorRequestLine)
	: m_supervisor_request_line(supervisorRequestLine),
		m_gamepad_host_shortcut_targets(HOST_GAMEPAD_SHORTCUT_TARGETS) {}

void LibretroInput::poll(
		const RectBounds& visible,
		f64 currentTimeMs) {
	m_current_time_ms = currentTimeMs;
	for (unsigned port = 0u; port < m_rumble_deadlines_ms.size(); port += 1u) {
		const u32 portMask = 1u << port;
		if ((m_active_rumble_mask & portMask) != 0u
			&& currentTimeMs >= m_rumble_deadlines_ms[port]) {
			setRumbleStrength(port, 0u);
			m_active_rumble_mask &= ~portMask;
		}
	}

	m_input_poll_callback();
	// Window events in the poll above may have changed the visible picture.
	const i32 left = static_cast<i32>(visible.left), top = static_cast<i32>(visible.top);
	const i32 right = static_cast<i32>(visible.right), bottom = static_cast<i32>(visible.bottom);
	m_host_supervisor_request_high = m_supervisor_request_line();
	for (size_t word = 0u; word < m_keyboard_usage_words.size(); word += 1u) {
		m_routed_physical_keyboard_usage_words[word] = m_keyboard_usage_words[word] & ~m_ui_physical_keyboard_usage_words[word];
	}
	m_polled_virtual_keyboard_usage_words = m_virtual_keyboard_usage_words;
	u32 keyboardButtons = 0u;
	if (keyUsagePressed(m_keyboard_usage_words, hid_key_usage::ControlRight)) {
		keyboardButtons |= kHostShortcutModifier;
	}
	// Right Ctrl+Right Arrow moves by words in an editor, so the keyboard's chord is Right Ctrl+Left Shift.
	if (keyUsagePressed(m_keyboard_usage_words, hid_key_usage::ShiftLeft)) {
		keyboardButtons |= kTerminalShortcutMask;
	}
	if (keyUsagePressed(m_keyboard_usage_words, hid_key_usage::AltRight)) {
		keyboardButtons |= kMenuShortcutMask;
	}
	const BmsxHostShortcutResult keyboardShortcuts =
		bmsx_host_shortcuts_update(
			&m_keyboard_shortcuts,
			keyboardButtons,
			kHostShortcutModifier,
			kKeyboardHostShortcutTargets,
			kMenuShortcutMask,
			HOST_MENU_HOLD_MS,
			currentTimeMs);
	if ((keyboardShortcuts.routed_buttons & kHostShortcutModifier) == 0u) {
		consumePhysicalKeyboardUsage(hid_key_usage::ControlRight);
	}
	if ((keyboardShortcuts.routed_buttons & kTerminalShortcutMask) == 0u) {
		consumePhysicalKeyboardUsage(hid_key_usage::ShiftLeft);
	}
	if ((keyboardShortcuts.routed_buttons & kMenuShortcutMask) == 0u) {
		consumePhysicalKeyboardUsage(hid_key_usage::AltRight);
	}
	const bool menuKeyDown = keyUsagePressed(m_keyboard_usage_words, hid_key_usage::F10);
	const bool menuKeyJustPressed = menuKeyDown && !m_menu_key_down;
	m_menu_key_down = menuKeyDown;
	consumePhysicalKeyboardUsage(hid_key_usage::F10);
	u32 activeHostShortcuts = keyboardShortcuts.active_targets;
	m_just_pressed_host_shortcuts = keyboardShortcuts.just_pressed_targets;
	u32 shortPressedTargets = keyboardShortcuts.short_pressed_targets;
	u32 gamepadLongPressedTargets = 0u;

	for (u8 player = 0u; player < INPUT_CONTROLLER_PAD_COUNT; player += 1u) {
		InputControllerPadSnapshot& gamepad = m_gamepads[player];
		std::array<u32, INPUT_CONTROLLER_PAD_AXIS_COUNT>& physicalAxes =
			m_physical_gamepad_axes_q16[player];
		u32 buttons = 0u;
		if ((m_connected_gamepad_mask & (1u << player)) != 0u) {
			for (u8 button = 0u; button < kLibretroButtonCount; button += 1u) {
				if (m_input_state_callback(
					player,
					RETRO_DEVICE_JOYPAD,
					0u,
					button
				)) {
					buttons |= 1u << static_cast<u32>(kLibretroButtons[button]);
				}
			}
			physicalAxes[static_cast<size_t>(InputControllerGamepadAxis::LeftX)] =
				encodeSignedFix16(normalizeAxis(m_input_state_callback(
					player,
					RETRO_DEVICE_ANALOG,
					RETRO_DEVICE_INDEX_ANALOG_LEFT,
					RETRO_DEVICE_ID_ANALOG_X)));
			physicalAxes[static_cast<size_t>(InputControllerGamepadAxis::LeftY)] =
				encodeSignedFix16(normalizeAxis(m_input_state_callback(
					player,
					RETRO_DEVICE_ANALOG,
					RETRO_DEVICE_INDEX_ANALOG_LEFT,
					RETRO_DEVICE_ID_ANALOG_Y)));
			physicalAxes[static_cast<size_t>(InputControllerGamepadAxis::RightX)] =
				encodeSignedFix16(normalizeAxis(m_input_state_callback(
					player,
					RETRO_DEVICE_ANALOG,
					RETRO_DEVICE_INDEX_ANALOG_RIGHT,
					RETRO_DEVICE_ID_ANALOG_X)));
			physicalAxes[static_cast<size_t>(InputControllerGamepadAxis::RightY)] =
				encodeSignedFix16(normalizeAxis(m_input_state_callback(
					player,
					RETRO_DEVICE_ANALOG,
					RETRO_DEVICE_INDEX_ANALOG_RIGHT,
					RETRO_DEVICE_ID_ANALOG_Y)));
		} else {
			physicalAxes.fill(0u);
		}
		m_physical_gamepad_buttons[player] = buttons;
		const BmsxHostShortcutResult shortcuts =
			bmsx_host_shortcuts_update(
				&m_gamepad_shortcuts[player],
				buttons,
				kHostShortcutModifier,
				m_gamepad_host_shortcut_targets,
				kMenuShortcutMask,
				HOST_MENU_HOLD_MS,
				currentTimeMs);
		buttons = shortcuts.routed_buttons;
		activeHostShortcuts |= shortcuts.active_targets;
		m_just_pressed_host_shortcuts |= shortcuts.just_pressed_targets;
		shortPressedTargets |= shortcuts.short_pressed_targets;
		gamepadLongPressedTargets |= shortcuts.long_pressed_targets;
		gamepad.buttons = buttons;
		physicalAxes[static_cast<size_t>(InputControllerGamepadAxis::LeftTrigger)] =
			(m_physical_gamepad_buttons[player] & (1u << static_cast<u32>(
				InputControllerGamepadButtonBit::LeftTrigger)))
			? static_cast<u32>(FIX16_ONE)
			: 0u;
		physicalAxes[static_cast<size_t>(InputControllerGamepadAxis::RightTrigger)] =
			(m_physical_gamepad_buttons[player] & (1u << static_cast<u32>(
				InputControllerGamepadButtonBit::RightTrigger)))
			? static_cast<u32>(FIX16_ONE)
			: 0u;
		gamepad.axesQ16 = physicalAxes;
	}
	m_host_supervisor_request_high =
		m_host_supervisor_request_high ||
		(activeHostShortcuts & kTerminalShortcutMask) != 0u;
	if ((gamepadLongPressedTargets & kMenuShortcutMask) != 0u) {
		m_host_menu_shortcut_action = m_gamepad_hold_action;
	} else if ((keyboardShortcuts.long_pressed_targets & kMenuShortcutMask) != 0u) {
		m_host_menu_shortcut_action = HostMenuShortcutAction::Rewind;
	} else if (menuKeyJustPressed || (shortPressedTargets & kMenuShortcutMask) != 0u) {
		m_host_menu_shortcut_action = HostMenuShortcutAction::Menu;
	} else {
		m_host_menu_shortcut_action = HostMenuShortcutAction::None;
	}

	const i16 mouseDeltaX =
		m_input_state_callback(0u, RETRO_DEVICE_MOUSE, 0u, RETRO_DEVICE_ID_MOUSE_X);
	const i16 mouseDeltaY =
		m_input_state_callback(0u, RETRO_DEVICE_MOUSE, 0u, RETRO_DEVICE_ID_MOUSE_Y);
	const i16 mouseWheelUp =
		m_input_state_callback(0u, RETRO_DEVICE_MOUSE, 0u, RETRO_DEVICE_ID_MOUSE_WHEELUP);
	const i16 mouseWheelDown =
		m_input_state_callback(0u, RETRO_DEVICE_MOUSE, 0u, RETRO_DEVICE_ID_MOUSE_WHEELDOWN);
	m_pointer_contact_count = 0;
	for (unsigned index = 0u; m_input_state_callback(
			0u, RETRO_DEVICE_POINTER, index, RETRO_DEVICE_ID_POINTER_PRESSED) != 0;
			++index) {
		const i16 rawX = m_input_state_callback(
			0u, RETRO_DEVICE_POINTER, index, RETRO_DEVICE_ID_POINTER_X);
		const i16 rawY = m_input_state_callback(
			0u, RETRO_DEVICE_POINTER, index, RETRO_DEVICE_ID_POINTER_Y);
		if (m_pointer_contact_count == m_pointer_contacts.size()) {
			m_pointer_contacts.emplace_back();
		}
		m_pointer_contacts[m_pointer_contact_count++] = {
			left + pointerAxisToViewport(rawX, right - left),
			top + pointerAxisToViewport(rawY, bottom - top),
		};
	}

	m_mouse_buttons =
		(m_input_state_callback(
			0u,
			RETRO_DEVICE_MOUSE,
			0u,
			RETRO_DEVICE_ID_MOUSE_LEFT) != 0
			? 1u << INP_POINTER_BUTTON_PRIMARY
			: 0u)
		| (m_input_state_callback(
			0u,
			RETRO_DEVICE_MOUSE,
			0u,
			RETRO_DEVICE_ID_MOUSE_MIDDLE) != 0
			? 1u << INP_POINTER_BUTTON_AUX
			: 0u)
		| (m_input_state_callback(
			0u,
			RETRO_DEVICE_MOUSE,
			0u,
			RETRO_DEVICE_ID_MOUSE_RIGHT) != 0
			? 1u << INP_POINTER_BUTTON_SECONDARY
			: 0u)
		| (m_input_state_callback(
			0u,
			RETRO_DEVICE_MOUSE,
			0u,
			RETRO_DEVICE_ID_MOUSE_BUTTON_4) != 0
			? 1u << INP_POINTER_BUTTON_BACK
			: 0u)
		| (m_input_state_callback(
			0u,
			RETRO_DEVICE_MOUSE,
			0u,
			RETRO_DEVICE_ID_MOUSE_BUTTON_5) != 0
			? 1u << INP_POINTER_BUTTON_FORWARD
			: 0u);
	m_pointer_buttons = m_mouse_buttons | (m_pointer_contact_count != 0
		? 1u << INP_POINTER_BUTTON_PRIMARY
		: 0u);
	m_routed_pointer_buttons = m_pointer_buttons;

	if (mouseDeltaX != 0 || mouseDeltaY != 0 || m_mouse_buttons != 0u) {
		m_mouse_position_valid = true;
		m_mouse_x = std::clamp(
			m_mouse_x + static_cast<i32>(mouseDeltaX), left, right - 1);
		m_mouse_y = std::clamp(
			m_mouse_y + static_cast<i32>(mouseDeltaY), top, bottom - 1);
	}

	if (m_pointer_contact_count != 0) {
		m_pointer_x = m_pointer_contacts[0].x;
		m_pointer_y = m_pointer_contacts[0].y;
		m_pointer_position_valid = true;
	} else if (mouseDeltaX != 0 || mouseDeltaY != 0) {
		m_pointer_position_valid = true;
		m_pointer_x = std::clamp(
			m_pointer_x + static_cast<i32>(mouseDeltaX),
			left, right - 1);
		m_pointer_y = std::clamp(
			m_pointer_y + static_cast<i32>(mouseDeltaY),
			top, bottom - 1);
	}

	m_pointer_x_q16 = encodeSignedFix16(static_cast<f32>(m_pointer_x));
	m_pointer_y_q16 = encodeSignedFix16(static_cast<f32>(m_pointer_y));
	m_pointer_wheel_q16 = encodeSignedFix16(static_cast<f32>(
		static_cast<i32>(mouseWheelDown)
		- static_cast<i32>(mouseWheelUp)));
}

bool LibretroInput::physicalKeyboardUsagePressed(u8 usage) const {
	return keyUsagePressed(m_keyboard_usage_words, usage);
}

void LibretroInput::consumePhysicalKeyboardUsage(u8 usage) {
	const size_t word = static_cast<size_t>(usage) >> 5u;
	m_routed_physical_keyboard_usage_words[word] &=
		~(1u << (static_cast<u32>(usage) & 31u));
}

void LibretroInput::captureHeldPhysicalKeys() {
	for (size_t word = 0u; word < m_keyboard_usage_words.size(); word += 1u) {
		m_ui_physical_keyboard_usage_words[word] |= m_keyboard_usage_words[word];
	}
	m_routed_physical_keyboard_usage_words.fill(0u);
}

bool LibretroInput::gamepadButtonPressed(
		u8 deviceSlot,
		InputControllerGamepadButtonBit button) const {
	return (m_gamepads[deviceSlot].buttons
		& (1u << static_cast<u32>(button))) != 0u;
}

u32 LibretroInput::physicalGamepadButtonsWord(u8 deviceSlot) const {
	return m_physical_gamepad_buttons[deviceSlot];
}

u32 LibretroInput::physicalPlayerButtonsWord(u8 player) const {
	u32 buttons = 0u;
	for (u8 port = 0u; port < INPUT_CONTROLLER_PAD_COUNT; port += 1u) {
		if (m_device_players[PLAYER_DEVICE_FIRST_GAMEPAD + port] == player) buttons |= m_physical_gamepad_buttons[port];
	}
	return buttons;
}

u32 LibretroInput::physicalGamepadAxisWord(
		u8 deviceSlot,
		InputControllerGamepadAxis axis) const {
	return m_physical_gamepad_axes_q16[deviceSlot][static_cast<size_t>(axis)];
}

void LibretroInput::consumeGamepadButton(
		u8 deviceSlot,
		InputControllerGamepadButtonBit button) {
	m_gamepads[deviceSlot].buttons &= ~(1u << static_cast<u32>(button));
}

void LibretroInput::consumeGamepadButtons(u8 deviceSlot, u32 buttons) {
	m_gamepads[deviceSlot].buttons &= ~buttons;
}

void LibretroInput::consumeGamepadInput(u8 deviceSlot) {
	m_gamepads[deviceSlot].buttons = 0u;
	m_gamepads[deviceSlot].axesQ16.fill(0u);
}

void LibretroInput::setGamepadHostShortcutTargets(u32 targets) {
	if (targets == m_gamepad_host_shortcut_targets) return;
	m_gamepad_host_shortcut_targets = targets;
	for (u8 player = 0u; player < INPUT_CONTROLLER_PAD_COUNT; player += 1u) {
		bmsx_host_shortcuts_retarget(
			&m_gamepad_shortcuts[player],
			m_physical_gamepad_buttons[player],
			kHostShortcutModifier,
			m_gamepad_host_shortcut_targets);
	}
}

void LibretroInput::setGamepadHoldAction(HostMenuShortcutAction action) {
	if (action == m_gamepad_hold_action) return;
	for (auto& shortcuts : m_gamepad_shortcuts) {
		bmsx_host_shortcuts_cancel_gesture(&shortcuts);
	}
	m_gamepad_hold_action = action;
}

void LibretroInput::cancelControlShortcutGestures() {
	bmsx_host_shortcuts_cancel_gesture(&m_keyboard_shortcuts);
	for (auto& shortcuts : m_gamepad_shortcuts) {
		bmsx_host_shortcuts_cancel_gesture(&shortcuts);
	}
	m_host_menu_shortcut_action = HostMenuShortcutAction::None;
}

void LibretroInput::cancelKeyboardControlShortcutGesture() {
	bmsx_host_shortcuts_cancel_gesture(&m_keyboard_shortcuts);
}

void LibretroInput::cancelGamepadControlShortcutGesture(unsigned port) {
	bmsx_host_shortcuts_cancel_gesture(&m_gamepad_shortcuts[port]);
}

bool LibretroInput::pointerPosition(i32& x, i32& y) const {
	if (!m_pointer_position_valid) {
		return false;
	}
	x = m_pointer_x;
	y = m_pointer_y;
	return true;
}

bool LibretroInput::pointerButtonPressed(u32 button) const {
	return (m_pointer_buttons & (1u << button)) != 0u;
}

bool LibretroInput::mousePosition(i32& x, i32& y) const {
	if (!m_mouse_position_valid) {
		return false;
	}
	x = m_mouse_x;
	y = m_mouse_y;
	return true;
}

bool LibretroInput::mouseButtonPressed(u32 button) const {
	return (m_mouse_buttons & (1u << button)) != 0u;
}

void LibretroInput::consumePointerButton(u32 button) {
	m_routed_pointer_buttons &= ~(1u << button);
}

bool LibretroInput::hostShortcutJustPressed(
		InputControllerGamepadButtonBit button) const {
	return (m_just_pressed_host_shortcuts & (1u << static_cast<u32>(button))) != 0u;
}

void LibretroInput::sampleInputControllerSnapshot(
		InputControllerSnapshot& snapshot,
		InputControllerSampleContext context) {
	for (size_t word = 0u; word < snapshot.keyWords.size(); word += 1u) {
		snapshot.keyWords[word] = m_routed_physical_keyboard_usage_words[word]
			| m_polled_virtual_keyboard_usage_words[word];
	}
	snapshot.pointerButtons = m_routed_pointer_buttons;
	snapshot.pointerXQ16 = m_pointer_x_q16;
	snapshot.pointerYQ16 = m_pointer_y_q16;
	snapshot.pointerWheelQ16 = m_pointer_wheel_q16;
	snapshot.rumbleSupportMask = 0u;
	snapshot.pads.fill({});
	for (u8 port = 0u; port < INPUT_CONTROLLER_PAD_COUNT; port += 1u) {
		const u8 player = m_device_players[PLAYER_DEVICE_FIRST_GAMEPAD + port];
		mergeGamepad(snapshot.pads[player], m_gamepads[port]);
		if ((m_rumble_support_mask & (1u << port)) != 0u) snapshot.rumbleSupportMask |= 1u << player;
	}
	for (u8 player = 0u; player < INPUT_CONTROLLER_PAD_COUNT; player += 1u) {
		const GamepadPortRemap& remap = gamepadPortRemaps[player];
		if (remap.isIdentity()) continue;
		const InputControllerPadSnapshot source = snapshot.pads[player];
		remap.apply(source, snapshot.pads[player]);
	}
	// The supervisor's terminal always types on the keyboard.
	const u8 keyboardPlayer = m_device_players[PLAYER_DEVICE_KEYBOARD];
	if (context != InputControllerSampleContext::Supervisor && keyboardPlayer != 0u) {
		writeKeyboardPadPlay(snapshot, snapshot.pads[keyboardPlayer]);
	}
}

// The physical keys play a pad through the console mapping; only typed keys remain keyboard input.
void LibretroInput::writeKeyboardPadPlay(InputControllerSnapshot& snapshot, InputControllerPadSnapshot& pad) const {
	snapshot.keyWords = m_polled_virtual_keyboard_usage_words;
	u32 buttons = 0u;
	for (const auto& binding : kKeyboardPadBindings) {
		if (keyUsagePressed(m_routed_physical_keyboard_usage_words, binding.usage)) buttons |= 1u << static_cast<u32>(binding.button);
	}
	pad.buttons |= buttons;
	if ((buttons & (1u << static_cast<u32>(InputControllerGamepadButtonBit::LeftTrigger))) != 0u) {
		pad.axesQ16[static_cast<size_t>(InputControllerGamepadAxis::LeftTrigger)] = static_cast<u32>(FIX16_ONE);
	}
	if ((buttons & (1u << static_cast<u32>(InputControllerGamepadButtonBit::RightTrigger))) != 0u) {
		pad.axesQ16[static_cast<size_t>(InputControllerGamepadAxis::RightTrigger)] = static_cast<u32>(FIX16_ONE);
	}
}

void LibretroInput::installRumbleInterface(
		retro_rumble_interface rumbleInterface) {
	if (m_active_rumble_mask != 0u) {
		for (unsigned port = 0u; port < m_rumble_deadlines_ms.size(); port += 1u) {
			if ((m_active_rumble_mask & (1u << port)) != 0u) {
				setRumbleStrength(port, 0u);
			}
		}
		m_active_rumble_mask = 0u;
	}
	m_rumble_interface = rumbleInterface;
	m_rumble_support_mask = 0u;
	if (!m_rumble_interface.set_rumble_state) {
		return;
	}
	m_rumble_support_mask = m_connected_gamepad_mask;
}

void LibretroInput::setControllerDevice(unsigned port, unsigned device) {
	if (port >= INPUT_CONTROLLER_PAD_COUNT) {
		return;
	}
	const u32 portMask = 1u << port;
	const bool connected = device != RETRO_DEVICE_NONE;
	if (((m_connected_gamepad_mask & portMask) != 0u) != connected) {
		m_connected_gamepad_mask ^= portMask;
		bmsx_host_shortcuts_retarget(
			&m_gamepad_shortcuts[port],
			m_physical_gamepad_buttons[port],
			kHostShortcutModifier,
			m_gamepad_host_shortcut_targets);
		m_player_device_revision += 1u;
	}
	stopRumble(port);
	if (m_rumble_interface.set_rumble_state && connected) {
		m_rumble_support_mask |= portMask;
	} else {
		m_rumble_support_mask &= ~portMask;
	}
}

void LibretroInput::movePlayerDevice(u8 device, u8 player) {
	if (device != PLAYER_DEVICE_KEYBOARD) stopRumble(device - PLAYER_DEVICE_FIRST_GAMEPAD);
	m_device_players[device] = player;
	m_player_device_revision += 1u;
}

bool LibretroInput::playerHasGamepad(u8 player) const {
	for (u8 device = PLAYER_DEVICE_FIRST_GAMEPAD; device < PLAYER_DEVICE_COUNT; device += 1u) {
		if (m_device_players[device] == player && playerDeviceConnected(device)) return true;
	}
	return false;
}

void LibretroInput::stopRumble(unsigned port) {
	const u32 portMask = 1u << port;
	if ((m_active_rumble_mask & portMask) == 0u) return;
	setRumbleStrength(port, 0u);
	m_active_rumble_mask &= ~portMask;
}

bool LibretroInput::setRumbleStrength(unsigned port, u16 strength) {
	if (m_rumble_submission.submit != nullptr) {
		return m_rumble_submission.submit(m_rumble_submission.context, port, strength);
	}
	return applyFrontendRumble(port, strength);
}

bool LibretroInput::applyFrontendRumble(unsigned port, u16 strength) {
	const bool strongApplied = m_rumble_interface.set_rumble_state(
		port,
		RETRO_RUMBLE_STRONG,
		strength);
	const bool weakApplied = m_rumble_interface.set_rumble_state(
		port,
		RETRO_RUMBLE_WEAK,
		strength);
	return strongApplied || weakApplied;
}

void LibretroInput::applyInputControllerVibrationEffect(
		i32 padIndex,
		f64 durationMs,
		f64 intensity) {
	const f64 boundedIntensity = std::clamp(intensity, 0.0, 1.0);
	const u16 strength = durationMs > 0.0
		? static_cast<u16>(boundedIntensity * 65535.0)
		: 0u;
	for (unsigned port = 0u; port < INPUT_CONTROLLER_PAD_COUNT; port += 1u) {
		const u32 portMask = 1u << port;
		if (m_device_players[PLAYER_DEVICE_FIRST_GAMEPAD + port] != padIndex || (m_rumble_support_mask & portMask) == 0u) {
			continue;
		}
		if (!setRumbleStrength(port, strength)) {
			m_rumble_support_mask &= ~portMask;
			m_active_rumble_mask &= ~portMask;
		} else if (strength == 0u) {
			m_active_rumble_mask &= ~portMask;
		} else {
			m_rumble_deadlines_ms[port] = m_current_time_ms + durationMs;
			m_active_rumble_mask |= portMask;
		}
	}
}

void LibretroInput::postKeyboardEvent(unsigned keycode, bool down) {
	if (keycode >= kRetroKeyHidUsages.size()) {
		return;
	}
	const i16 usage = kRetroKeyHidUsages[keycode];
	if (usage < 0) {
		return;
	}
	const size_t word = static_cast<size_t>(usage) >> 5u;
	const u32 mask = 1u << (static_cast<u32>(usage) & 31u);
	if (((m_keyboard_usage_words[word] & mask) != 0u) == down) return;
	if (usage < hid_key_usage::ModifierFirstUsage) {
		if (down) { ++m_ordinary_held_count; ++m_ordinary_press_generation; }
		else --m_ordinary_held_count;
	}
	m_keyboard_usage_words[word] = down
		? m_keyboard_usage_words[word] | mask
		: m_keyboard_usage_words[word] & ~mask;
	if (!down) m_ui_physical_keyboard_usage_words[word] &= ~mask;
}

void LibretroInput::setVirtualKeyboardKey(u8 usage, bool down) {
	const size_t word = static_cast<size_t>(usage) >> 5u;
	const u32 mask = 1u << (static_cast<u32>(usage) & 31u);
	m_virtual_keyboard_usage_words[word] = down
		? m_virtual_keyboard_usage_words[word] | mask
		: m_virtual_keyboard_usage_words[word] & ~mask;
}

void LibretroInput::reset() {
	for (unsigned port = 0u; port < m_rumble_deadlines_ms.size(); port += 1u) {
		if ((m_active_rumble_mask & (1u << port)) != 0u) {
			setRumbleStrength(port, 0u);
		}
	}
	m_active_rumble_mask = 0u;
	m_ordinary_held_count = 0;
	m_keyboard_usage_words.fill(0u);
	m_virtual_keyboard_usage_words.fill(0u);
	m_polled_virtual_keyboard_usage_words.fill(0u);
	m_routed_physical_keyboard_usage_words.fill(0u);
	m_ui_physical_keyboard_usage_words.fill(0u);
	m_physical_gamepad_buttons.fill(0u);
	for (auto& axes : m_physical_gamepad_axes_q16) {
		axes.fill(0u);
	}
	m_gamepads.fill({});
	m_pointer_buttons = 0u;
	m_routed_pointer_buttons = 0u;
	m_pointer_contact_count = 0;
	m_mouse_buttons = 0u;
	m_mouse_x = 0;
	m_mouse_y = 0;
	m_mouse_position_valid = false;
	m_pointer_x = 0;
	m_pointer_y = 0;
	m_pointer_x_q16 = 0u;
	m_pointer_y_q16 = 0u;
	m_pointer_wheel_q16 = 0u;
	m_pointer_position_valid = false;
	m_host_supervisor_request_high = false;
	m_gamepad_shortcuts.fill({});
	m_keyboard_shortcuts = {};
	m_menu_key_down = false;
	m_gamepad_host_shortcut_targets = HOST_GAMEPAD_SHORTCUT_TARGETS;
	m_just_pressed_host_shortcuts = 0u;
	m_host_menu_shortcut_action = HostMenuShortcutAction::None;
}

} // namespace bmsx
