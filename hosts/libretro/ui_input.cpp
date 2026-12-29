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
	{InputControllerGamepadButtonBit::LeftBumper, hid_key_usage::ShiftLeft},
	{InputControllerGamepadButtonBit::RightBumper, hid_key_usage::ShiftRight},
	{InputControllerGamepadButtonBit::Up, hid_key_usage::ArrowUp},
	{InputControllerGamepadButtonBit::Down, hid_key_usage::ArrowDown},
	{InputControllerGamepadButtonBit::Left, hid_key_usage::ArrowLeft},
	{InputControllerGamepadButtonBit::Right, hid_key_usage::ArrowRight},
});

ButtonMark keyMark(const char* label) { return {label, true, 0xffefefefu, 0xff070b10u}; }
ButtonMark padMark(const char* label, u32 color, u32 labelColor = 0xffffffffu) { return {label, false, color, labelColor}; }
// The buttons that confirm, go back and play or pause, in the letters and colours of the pad.
struct ButtonMarks { ButtonMark a, b, x; };
const ButtonMarks keyboardMarks{keyMark("Z"), keyMark("X"), keyMark("SPACE")};
const ButtonMarks keyboardNintendoMarks{keyMark("Z"), keyMark("ESC"), keyMark("X")};
const ButtonMarks gamepadMarks{padMark("A", 0xff1f9a3fu), padMark("B", 0xffe0202cu), padMark("X", 0xff2468e8u)};
const ButtonMarks gamepadNintendoMarks{padMark("B", 0xfff0c020u, 0xff070b10u), padMark("Y", 0xff1f9a3fu), padMark("A", 0xffe0202cu)};

// The bottom button confirms on every pad. The right one goes back, but on a Nintendo pad the left one does: the thumb rests there.
u32 menuButtons(u32 buttons, bool nintendoLetters) {
	constexpr u32 right = 1u << static_cast<u32>(InputControllerGamepadButtonBit::B);
	constexpr u32 left = 1u << static_cast<u32>(InputControllerGamepadButtonBit::X);
	if (!nintendoLetters) return buttons;
	return (buttons & ~(right | left)) | ((buttons & right) != 0 ? left : 0u) | ((buttons & left) != 0 ? right : 0u);
}
}
HostUiInput::HostUiInput(LibretroInput& input) : input(input) {}
void HostUiInput::reset(u8 nextSources, u32 nextKeyboardButtons) {
	if (((sources | nextSources) & HostUiInputSource::Keyboard) != 0) input.captureHeldPhysicalKeys();
	captureLeavingSources(sources & ~nextSources);
	consumeSources(sources | nextSources);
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
		input.captureHeldPhysicalKeys();
		for (const auto& binding : keyboardBindings) {
			const u32 mask = 1u << static_cast<u32>(binding.button);
			if ((keyboardButtons & mask) != 0 && input.physicalKeyboardUsagePressed(binding.usage)) (binding.padKey ? padKeys : keyboard) |= mask;
		}
		keyboard |= menuButtons(padKeys, input.nintendoLetters());
	}
	updateButtons(0, keyboard, currentTimeMs, input.frameDurationMs(), frameId);
	for (u8 player = 0; player < INPUT_CONTROLLER_PAD_COUNT; ++player) {
		u32 physicalButtons = 0;
		if ((sources & HostUiInputSource::Gamepad) != 0) {
			physicalButtons = input.physicalGamepadButtonsWord(player);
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
	}
}
void HostUiInput::updateButtons(size_t source, u32 physicalButtons, f64 now, f64 frameDurationMs, i64 frameId) {
	blocked[source] &= physicalButtons;
	const u32 eligible = physicalButtons & ~blocked[source];
	const u32 edges = eligible & ~buttons[source];
	u32 work = eligible | (buttons[source] & ~physicalButtons);
	buttons[source] = physicalButtons;
	pressedEdges[source] = edges;
	if (edges != 0 && (source == 0 || pressedEdges[0] == 0)) keyboardUsedLast = source == 0;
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
	if ((pressedEdges[0] & mask) != 0) return true;
	const u32 padMask = menuButtons(mask, input.nintendoLetters());
	for (size_t source = 1; source < SourceCount; ++source) if ((pressedEdges[source] & padMask) != 0) return true;
	return false;
}
const ButtonMark& HostUiInput::buttonMark(InputControllerGamepadButtonBit button) const {
	const ButtonMarks& marks = keyboardUsedLast ? (input.nintendoLetters() ? keyboardNintendoMarks : keyboardMarks)
		: input.nintendoLetters() ? gamepadNintendoMarks : gamepadMarks;
	return button == InputControllerGamepadButtonBit::A ? marks.a : button == InputControllerGamepadButtonBit::B ? marks.b : marks.x;
}
bool HostUiInput::keyboardButtonPressed(InputControllerGamepadButtonBit button) const { return (buttons[0] & (1u << static_cast<u32>(button))) != 0; }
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
	consumeSources(sources);
	if (exitCapturedSources != HostUiInputSource::None) consumeExitCapturedInput();
}
void HostUiInput::captureLeavingSources(u8 leaving) {
	if ((leaving & HostUiInputSource::Gamepad) != 0) {
		for (u8 player = 0; player < INPUT_CONTROLLER_PAD_COUNT; ++player) {
			exitCapturedGamepadButtons[player] |= input.physicalGamepadButtonsWord(player);
			if (exitCapturedGamepadButtons[player] != 0) exitCapturedSources |= HostUiInputSource::Gamepad;
		}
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
	if ((exitCapturedSources & HostUiInputSource::Pointer) != 0) {
		if (!input.pointerButtonPressed(INP_POINTER_BUTTON_PRIMARY)) exitCapturedSources &= ~HostUiInputSource::Pointer;
		else if ((sources & HostUiInputSource::Pointer) == 0) input.consumePointerButton(INP_POINTER_BUTTON_PRIMARY);
	}
}
void HostUiInput::consumeSources(u8 sources) const {
	if ((sources & HostUiInputSource::Gamepad) != 0) {
		for (u8 player = 0; player < INPUT_CONTROLLER_PAD_COUNT; ++player) input.consumeGamepadInput(player);
	}
	if ((sources & HostUiInputSource::Pointer) != 0) input.consumePointerButton(INP_POINTER_BUTTON_PRIMARY);
}
} // namespace bmsx
