#pragma once
#include "button_repeat.h"
#include "machine/devices/input/contracts.h"
#include <array>
#include <string>

namespace bmsx {
class LibretroInput;
namespace HostUiInputSource {
constexpr u8 None = 0, Keyboard = 1, Gamepad = 2, LeftStick = 4, Pointer = 8;
}
// How a button looks on the device: a coloured pad button, or a key; the same shape shows the buttons that have a name.
struct ButtonMark { std::string label; bool key; u32 color, labelColor; };
// The buttons that have a mark, by position, in the letters and colours of the pad.
const ButtonMark& gamepadButtonMark(InputControllerGamepadButtonBit button, bool nintendoLetters);
class HostUiInput {
public:
	i32 pointerX = 0, pointerY = 0;
	bool pointerValid = false, pointerChanged = false;
	explicit HostUiInput(LibretroInput& input);
	void reset(u8 nextSources, u32 nextKeyboardButtons);
	void update(f64 currentTimeMs);
	// A press on the gamepad or the keyboard: A confirms, B goes back, X plays or pauses.
	bool buttonJustPressed(InputControllerGamepadButtonBit button) const;
	// The buttons that went down, on any device.
	u32 pressedButtonsWord() const { return pressedEdges[Keyboard] | pressedEdges[Gamepads]; }
	bool buttonPressed(InputControllerGamepadButtonBit button) const;
	// The menu buttons whose keys are down.
	u32 keyboardButtonsWord() const { return buttons[Keyboard]; }
	bool keyboardButtonPressed(InputControllerGamepadButtonBit button) const;
	bool keyboardButtonJustPressed(InputControllerGamepadButtonBit button) const;
	bool buttonRepeatEdge(InputControllerGamepadButtonBit button) const;
	bool gamepadButtonPressed(InputControllerGamepadButtonBit button) const;
	bool gamepadButtonJustPressed(InputControllerGamepadButtonBit button) const;
	bool pointerJustPressed() const { return pointerPressed; }
	bool pointerJustReleased() const { return pointerReleased; }
	bool activatePointer(i32 target);
	// What the pointer pressed and still holds, or -1.
	i32 pointerCapture() const { return pointerDown ? pointerTarget : -1; }
	void consume();
private:
	// The gamepads of all players work the UI as one, so a press that arrives by two of them counts once.
	static constexpr size_t Keyboard = 0, Gamepads = 1, SourceCount = 2;
	static constexpr size_t ButtonCount = INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT;
	void updateButtons(size_t source, u32 physicalButtons, f64 now, f64 frameDurationMs, i64 frameId);
	void consumeSources(u8 sources) const;
	void captureLeavingSources(u8 leaving);
	void consumeExitCapturedInput();
	LibretroInput& input;
	bool pointerDown = false, pointerPressed = false, pointerReleased = false, pointerBlocked = false;
	i32 pointerTarget = -1;
	u8 sources = HostUiInputSource::None;
	u32 keyboardButtons = 0;
	u8 exitCapturedSources = HostUiInputSource::None;
	std::array<u32, INPUT_CONTROLLER_PAD_COUNT> exitCapturedGamepadButtons{};
	i64 frameId = 0;
	std::array<u32, SourceCount> buttons{}, blocked{}, pressedEdges{}, repeatEdges{};
	std::array<ButtonRepeat, SourceCount * ButtonCount> repeats;
};
} // namespace bmsx
