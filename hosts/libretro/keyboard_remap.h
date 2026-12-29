#pragma once

#include "machine/devices/input/contracts.h"
#include <array>
#include <functional>

namespace bmsx {

// The key for each button of the pad that the physical keyboard plays. The game also gets the keys themselves: the
// console has one keyboard, which belongs to no player. Host controls have keys of their own.
class KeyboardRemap final {
public:
	// Per button a HID usage. Every button has a key, and no key has two buttons.
	using Usages = std::array<u8, INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT>;
	using KeyWords = std::array<u32, INPUT_CONTROLLER_KEY_WORD_COUNT>;
	std::function<void()> onChange = [] {};
	KeyboardRemap() { reset(); }
	const Usages& usages() const { return m_usages; }
	u8 usage(InputControllerGamepadButtonBit button) const { return m_usages[static_cast<size_t>(button)]; }
	bool isChanged(InputControllerGamepadButtonBit button) const;
	// The button that had the key until now takes over the old one of this button.
	void assign(InputControllerGamepadButtonBit button, u8 usage);
	void reset();
	void restore(const Usages& usages);
	// The buttons whose keys are down.
	u32 buttons(const KeyWords& keyWords) const;
	// Adds the keyboard to the pad of its player.
	void apply(const KeyWords& keyWords, InputControllerPadSnapshot& pad) const;

private:
	Usages m_usages;
};

} // namespace bmsx
