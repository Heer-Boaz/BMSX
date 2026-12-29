#include "ui_input.h"
#include "input.h"
#include "hid_keys.h"
#include <bit>

namespace bmsx {
namespace {
// RetroArch also sends Z and X as the bottom and the right button of a pad, so padKey keys follow those two.
struct KeyboardBinding { InputControllerGamepadButtonBit button; u8 usage; bool padKey = false; };
constexpr auto keyboardBindings = std::to_array<KeyboardBinding>({
	{InputControllerGamepadButtonBit::A, hid_key_usage::Z, true},
	{InputControllerGamepadButtonBit::B, hid_key_usage::X, true},
	{InputControllerGamepadButtonBit::B, hid_key_usage::Escape},
	{InputControllerGamepadButtonBit::B, hid_key_usage::Backspace},
	{InputControllerGamepadButtonBit::X, hid_key_usage::Space},
	{InputControllerGamepadButtonBit::Start, hid_key_usage::Enter},
	{InputControllerGamepadButtonBit::Start, hid_key_usage::NumpadEnter},
	{InputControllerGamepadButtonBit::LeftBumper, hid_key_usage::ShiftLeft},
	{InputControllerGamepadButtonBit::RightBumper, hid_key_usage::ShiftRight},
	{InputControllerGamepadButtonBit::Up, hid_key_usage::ArrowUp},
	{InputControllerGamepadButtonBit::Down, hid_key_usage::ArrowDown},
	{InputControllerGamepadButtonBit::Left, hid_key_usage::ArrowLeft},
	{InputControllerGamepadButtonBit::Right, hid_key_usage::ArrowRight},
});

// The host UI confirms with the button marked A and goes back with B; a Nintendo pad has those two the other way round.
u32 uiButtons(u32 buttons, bool nintendoLetters) {
	constexpr u32 a = 1u << static_cast<u32>(InputControllerGamepadButtonBit::A);
	constexpr u32 b = 1u << static_cast<u32>(InputControllerGamepadButtonBit::B);
	if (!nintendoLetters) return buttons;
	return (buttons & ~(a | b)) | ((buttons & a) != 0 ? b : 0u) | ((buttons & b) != 0 ? a : 0u);
}
}
HostUiInput::HostUiInput(LibretroInput& input) : input(input) {}
void HostUiInput::reset(u8 nextSources, u32 nextKeyboardButtons) {
	captureLeavingSources(sources & ~nextSources);
	consumeSources(sources | nextSources, keyboardButtons | nextKeyboardButtons);
	sources = nextSources;
	keyboardButtons = nextKeyboardButtons;
	buttons.fill(0);
	blocked.fill((1u << ButtonCount) - 1u);
	pressedEdges.fill(0);
	repeatEdges.fill(0);
	for (auto& repeat : repeats) repeat.reset();
	pointerTarget = -1;
	pointerChanged = false;
	pointerDown = false;
	pointerPressed = false;
	pointerReleased = false;
	pointerBlocked = true;
}
void HostUiInput::update(f64 currentTimeMs) {
	if (sources == HostUiInputSource::None) return;
	++frameId;
	u32 keyboard = 0, padKeys = 0;
	if ((sources & HostUiInputSource::Keyboard) != 0) {
		for (const auto& binding : keyboardBindings) {
			const u32 mask = 1u << static_cast<u32>(binding.button);
			if ((keyboardButtons & mask) != 0 && input.physicalKeyboardUsagePressed(binding.usage)) (binding.padKey ? padKeys : keyboard) |= mask;
		}
		keyboard |= uiButtons(padKeys, input.nintendoLetters());
	}
	updateButtons(0, keyboard, currentTimeMs, input.frameDurationMs(), frameId);
	for (u8 player = 0; player < INPUT_CONTROLLER_PAD_COUNT; ++player) {
		u32 physicalButtons = 0;
		if ((sources & HostUiInputSource::Gamepad) != 0) {
			physicalButtons = uiButtons(input.physicalGamepadButtonsWord(player), input.nintendoLetters());
			if ((sources & HostUiInputSource::LeftStick) != 0) {
				const i32 x = toSignedWord(input.physicalGamepadAxisWord(player, InputControllerGamepadAxis::LeftX));
				const i32 y = toSignedWord(input.physicalGamepadAxisWord(player, InputControllerGamepadAxis::LeftY));
				if (x <= -0x8000) physicalButtons |= 1u << static_cast<u32>(InputControllerGamepadButtonBit::Left);
				if (x >= 0x8000) physicalButtons |= 1u << static_cast<u32>(InputControllerGamepadButtonBit::Right);
				if (y <= -0x8000) physicalButtons |= 1u << static_cast<u32>(InputControllerGamepadButtonBit::Up);
				if (y >= 0x8000) physicalButtons |= 1u << static_cast<u32>(InputControllerGamepadButtonBit::Down);
			}
		}
		updateButtons(player + 1, physicalButtons, currentTimeMs, input.frameDurationMs(), frameId);
	}
	if ((sources & HostUiInputSource::Pointer) != 0) {
		const i32 x = pointerX, y = pointerY;
		const bool valid = pointerValid;
		pointerValid = input.pointerPosition(pointerX, pointerY);
		const bool physicalDown = input.pointerButtonPressed(INP_POINTER_BUTTON_PRIMARY);
		pointerBlocked = pointerBlocked && physicalDown;
		const bool down = physicalDown && !pointerBlocked;
		pointerPressed = down && !pointerDown;
		pointerReleased = !down && pointerDown;
		pointerDown = down;
		pointerChanged = valid != pointerValid || x != pointerX || y != pointerY || pointerPressed || pointerReleased;
		if (pointerChanged && pointerValid && !down) activeSource = HostUiInputSource::Pointer;
	}
}
void HostUiInput::updateButtons(size_t source, u32 physicalButtons, f64 now, f64 frameDurationMs, i64 frameId) {
	if ((physicalButtons & ~buttons[source]) != 0) activeSource = source == 0 ? HostUiInputSource::Keyboard : HostUiInputSource::Gamepad;
	blocked[source] &= physicalButtons;
	const u32 eligible = physicalButtons & ~blocked[source];
	const u32 edges = eligible & ~buttons[source];
	u32 work = eligible | (buttons[source] & ~physicalButtons);
	buttons[source] = physicalButtons;
	pressedEdges[source] = edges;
	u32 repeating = 0;
	while (work != 0) {
		const auto button = std::countr_zero(work);
		const u32 mask = 1u << button;
		work &= work - 1;
		if (repeats[source * ButtonCount + button].update((eligible & mask) != 0, (edges & mask) != 0, now, now, frameDurationMs, frameId)) repeating |= mask;
	}
	repeatEdges[source] = repeating;
}
bool HostUiInput::buttonJustPressed(InputControllerGamepadButtonBit button) const {
	const u32 mask = 1u << static_cast<u32>(button);
	for (u32 edges : pressedEdges) if ((edges & mask) != 0) return true;
	return false;
}
bool HostUiInput::keyboardButtonJustPressed(InputControllerGamepadButtonBit button) const { return (pressedEdges[0] & (1u << static_cast<u32>(button))) != 0; }
bool HostUiInput::buttonRepeatEdge(InputControllerGamepadButtonBit button) const {
	const u32 mask = 1u << static_cast<u32>(button);
	for (u32 edges : repeatEdges) if ((edges & mask) != 0) return true;
	return false;
}
bool HostUiInput::gamepadButtonPressed(u8 player, InputControllerGamepadButtonBit button) const { return (buttons[player + 1] & (1u << static_cast<u32>(button))) != 0; }
bool HostUiInput::gamepadButtonJustPressed(u8 player, InputControllerGamepadButtonBit button) const { return (pressedEdges[player + 1] & (1u << static_cast<u32>(button))) != 0; }
bool HostUiInput::gamepadButtonRepeatEdge(u8 player, InputControllerGamepadButtonBit button) const { return (repeatEdges[player + 1] & (1u << static_cast<u32>(button))) != 0; }
bool HostUiInput::activatePointer(i32 target) {
	if (pointerPressed) pointerTarget = target;
	if (!pointerReleased) return false;
	const bool activated = target >= 0 && target == pointerTarget;
	pointerTarget = -1;
	return activated;
}
bool HostUiInput::pointerCapturedBy(i32 target) const { return pointerDown && pointerTarget == target; }
void HostUiInput::consume() {
	consumeSources(sources, keyboardButtons);
	if (exitCapturedSources != HostUiInputSource::None) consumeExitCapturedInput();
}
void HostUiInput::captureLeavingSources(u8 leaving) {
	if ((leaving & HostUiInputSource::Gamepad) != 0) {
		for (u8 player = 0; player < INPUT_CONTROLLER_PAD_COUNT; ++player) {
			exitCapturedGamepadButtons[player] |= input.physicalGamepadButtonsWord(player);
			if (exitCapturedGamepadButtons[player] != 0) exitCapturedSources |= HostUiInputSource::Gamepad;
		}
	}
	if ((leaving & HostUiInputSource::Keyboard) != 0) {
		for (size_t index = 0; index < keyboardBindings.size(); ++index) {
			const auto& binding = keyboardBindings[index];
			if ((keyboardButtons & (1u << static_cast<u32>(binding.button))) != 0 && input.physicalKeyboardUsagePressed(binding.usage)) exitCapturedKeyboardKeys |= 1u << index;
		}
		if (exitCapturedKeyboardKeys != 0) exitCapturedSources |= HostUiInputSource::Keyboard;
	}
	if ((leaving & HostUiInputSource::Pointer) != 0 && input.pointerButtonPressed(INP_POINTER_BUTTON_PRIMARY)) exitCapturedSources |= HostUiInputSource::Pointer;
}
void HostUiInput::consumeExitCapturedInput() {
	if ((exitCapturedSources & HostUiInputSource::Gamepad) != 0) {
		u32 retained = 0;
		for (u8 player = 0; player < INPUT_CONTROLLER_PAD_COUNT; ++player) {
			if (exitCapturedGamepadButtons[player] == 0) continue;
			exitCapturedGamepadButtons[player] &= input.physicalGamepadButtonsWord(player);
			const u32 held = exitCapturedGamepadButtons[player];
			retained |= held;
			if ((sources & HostUiInputSource::Gamepad) != 0) continue;
			if (held != 0) input.consumeGamepadButtons(player, held);
		}
		if (retained == 0) exitCapturedSources &= ~HostUiInputSource::Gamepad;
	}
	if ((exitCapturedSources & HostUiInputSource::Keyboard) != 0) {
		u32 keys = exitCapturedKeyboardKeys;
		while (keys != 0) {
			const auto index = std::countr_zero(keys);
			const u32 mask = 1u << index;
			keys &= keys - 1;
			const auto& binding = keyboardBindings[index];
			if (!input.physicalKeyboardUsagePressed(binding.usage)) exitCapturedKeyboardKeys &= ~mask;
			else if ((sources & HostUiInputSource::Keyboard) == 0 || (keyboardButtons & (1u << static_cast<u32>(binding.button))) == 0) input.consumePhysicalKeyboardUsage(binding.usage);
		}
		if (exitCapturedKeyboardKeys == 0) exitCapturedSources &= ~HostUiInputSource::Keyboard;
	}
	if ((exitCapturedSources & HostUiInputSource::Pointer) != 0) {
		if (!input.pointerButtonPressed(INP_POINTER_BUTTON_PRIMARY)) exitCapturedSources &= ~HostUiInputSource::Pointer;
		else if ((sources & HostUiInputSource::Pointer) == 0) input.consumePointerButton(INP_POINTER_BUTTON_PRIMARY);
	}
}
void HostUiInput::consumeSources(u8 sources, u32 keyboardButtons) const {
	if ((sources & HostUiInputSource::Gamepad) != 0) {
		for (u8 player = 0; player < INPUT_CONTROLLER_PAD_COUNT; ++player) input.consumeGamepadInput(player);
	}
	if ((sources & HostUiInputSource::Keyboard) != 0) {
		for (const auto& binding : keyboardBindings) {
			if ((keyboardButtons & (1u << static_cast<u32>(binding.button))) != 0) input.consumePhysicalKeyboardUsage(binding.usage);
		}
	}
	if ((sources & HostUiInputSource::Pointer) != 0) input.consumePointerButton(INP_POINTER_BUTTON_PRIMARY);
}
} // namespace bmsx
