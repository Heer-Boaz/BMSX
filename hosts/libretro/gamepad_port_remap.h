#pragma once

#include "machine/devices/input/contracts.h"
#include <array>
#include <functional>

namespace bmsx {

// What the buttons of one player's gamepads do in the game. Two buttons only ever change places, so none of them
// is lost. A stick is only the button under it here: its movement stays its own.
// Host controls use the buttons as they are on the gamepad.
class GamepadPortRemap final {
public:
	using Targets = std::array<InputControllerGamepadButtonBit, INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT>;
	std::function<void()> onChange = [] {};
	GamepadPortRemap() { reset(); }
	// Per button of the gamepad the button of the game that it works.
	const Targets& targets() const { return m_targets; }
	bool isIdentity() const { return m_isIdentity; }
	// The button of the game that this button of the gamepad works.
	InputControllerGamepadButtonBit target(InputControllerGamepadButtonBit button) const { return m_targets[static_cast<size_t>(button)]; }
	// The button that did it until now takes over what this one did.
	void assign(InputControllerGamepadButtonBit button, InputControllerGamepadButtonBit action);
	void reset();
	void restore(const Targets& targets);
	void apply(const InputControllerPadSnapshot& source, InputControllerPadSnapshot& target) const;

private:
	Targets m_targets;
	bool m_isIdentity = true;
	void changed();
};

} // namespace bmsx
