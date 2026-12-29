#pragma once

#include "machine/devices/input/contracts.h"
#include <array>
#include <functional>

namespace bmsx {

// What the buttons of one gamepad do in the game, whichever player it plays for. Two buttons only ever change
// places, so none of them is lost. A stick is only the button under it here: its movement stays its own.
// Host controls use the buttons as they are on the gamepad.
class GamepadRemap final {
public:
	using Targets = std::array<InputControllerGamepadButtonBit, INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT>;
	std::function<void()> onChange = [] {};
	GamepadRemap() { reset(); }
	// Per button of the gamepad the button of the game that it works.
	const Targets& targets() const { return m_targets; }
	// The button of the game that this button of the gamepad works.
	InputControllerGamepadButtonBit target(InputControllerGamepadButtonBit button) const { return m_targets[static_cast<size_t>(button)]; }
	// The button that did it until now takes over what this one did.
	void assign(InputControllerGamepadButtonBit button, InputControllerGamepadButtonBit action);
	void reset();
	void restore(const Targets& targets);
	// Adds the gamepad to the pad of its player. Of several gamepads the stick or trigger that is pushed furthest counts.
	void apply(const InputControllerPadSnapshot& gamepad, InputControllerPadSnapshot& pad) const;

private:
	Targets m_targets;
};

bool isTrigger(u32 button);
void pullTrigger(InputControllerPadSnapshot& pad, u32 trigger, u32 valueQ16);

} // namespace bmsx
