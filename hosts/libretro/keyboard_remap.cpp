#include "keyboard_remap.h"
#include "gamepad_remap.h"
#include "hid_keys.h"
#include <algorithm>

namespace bmsx {
namespace {
constexpr KeyboardRemap::Usages kDefaultUsages = [] {
	using Button = InputControllerGamepadButtonBit;
	struct Key { Button button; u8 usage; };
	KeyboardRemap::Usages usages{};
	for (const auto& [button, usage] : {
		Key{Button::A, hid_key_usage::X}, Key{Button::B, hid_key_usage::C}, Key{Button::X, hid_key_usage::Z}, Key{Button::Y, hid_key_usage::S},
		Key{Button::LeftBumper, hid_key_usage::A}, Key{Button::RightBumper, hid_key_usage::D},
		Key{Button::LeftTrigger, hid_key_usage::ControlLeft}, Key{Button::RightTrigger, hid_key_usage::AltLeft},
		Key{Button::Select, hid_key_usage::ControlRight}, Key{Button::Start, hid_key_usage::Enter},
		Key{Button::LeftStick, hid_key_usage::Q}, Key{Button::RightStick, hid_key_usage::E},
		Key{Button::Up, hid_key_usage::ArrowUp}, Key{Button::Down, hid_key_usage::ArrowDown},
		Key{Button::Left, hid_key_usage::ArrowLeft}, Key{Button::Right, hid_key_usage::ArrowRight},
		Key{Button::Home, hid_key_usage::Escape}, Key{Button::Touchpad, hid_key_usage::Space},
	}) usages[static_cast<size_t>(button)] = usage;
	return usages;
}();
}

bool KeyboardRemap::isChanged(InputControllerGamepadButtonBit button) const {
	return usage(button) != kDefaultUsages[static_cast<size_t>(button)];
}

void KeyboardRemap::assign(InputControllerGamepadButtonBit button, u8 usage) {
	u8& key = m_usages[static_cast<size_t>(button)];
	const auto other = std::find(m_usages.begin(), m_usages.end(), usage);
	if (other != m_usages.end()) *other = key;
	key = usage;
	onChange();
}

void KeyboardRemap::reset() { restore(kDefaultUsages); }

void KeyboardRemap::restore(const Usages& usages) {
	m_usages = usages;
	onChange();
}

u32 KeyboardRemap::buttons(const KeyWords& keyWords) const {
	u32 buttons = 0u;
	for (u32 button = 0; button < m_usages.size(); ++button) {
		const u32 usage = m_usages[button];
		buttons |= ((keyWords[usage >> 5u] >> (usage & 31u)) & 1u) << button;
	}
	return buttons;
}

void KeyboardRemap::apply(const KeyWords& keyWords, InputControllerPadSnapshot& pad) const {
	const u32 down = buttons(keyWords);
	pad.buttons |= down;
	for (u32 button = 0; button < m_usages.size(); ++button) {
		if (isTrigger(button) && (down & (1u << button)) != 0u) pullTrigger(pad, button, static_cast<u32>(FIX16_ONE));
	}
}

} // namespace bmsx
