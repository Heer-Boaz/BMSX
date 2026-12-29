#include "gamepad_remap.h"
#include <algorithm>

namespace bmsx {
namespace {
constexpr u32 kLeftTrigger = static_cast<u32>(InputControllerGamepadButtonBit::LeftTrigger);
constexpr u32 kRightTrigger = static_cast<u32>(InputControllerGamepadButtonBit::RightTrigger);

size_t triggerAxis(u32 trigger) { return trigger - kLeftTrigger + static_cast<size_t>(InputControllerGamepadAxis::LeftTrigger); }

void mergeStick(InputControllerPadSnapshot& pad, const InputControllerPadSnapshot& gamepad, InputControllerGamepadAxis xAxis) {
	const size_t index = static_cast<size_t>(xAxis);
	const auto deflection = [index](const InputControllerPadSnapshot& source) {
		const i64 x = toSignedWord(source.axesQ16[index]);
		const i64 y = toSignedWord(source.axesQ16[index + 1u]);
		return x * x + y * y;
	};
	if (deflection(gamepad) <= deflection(pad)) return;
	pad.axesQ16[index] = gamepad.axesQ16[index];
	pad.axesQ16[index + 1u] = gamepad.axesQ16[index + 1u];
}
}

void GamepadRemap::assign(InputControllerGamepadButtonBit button, InputControllerGamepadButtonBit action) {
	auto& previous = m_targets[static_cast<size_t>(button)];
	*std::find(m_targets.begin(), m_targets.end(), action) = previous;
	previous = action;
	onChange();
}

void GamepadRemap::reset() {
	for (size_t button = 0; button < m_targets.size(); ++button) m_targets[button] = static_cast<InputControllerGamepadButtonBit>(button);
	onChange();
}

void GamepadRemap::restore(const Targets& targets) {
	m_targets = targets;
	onChange();
}

void GamepadRemap::apply(const InputControllerPadSnapshot& gamepad, InputControllerPadSnapshot& pad) const {
	for (u32 button = 0; button < m_targets.size(); ++button) {
		const u32 down = (gamepad.buttons >> button) & 1u, action = static_cast<u32>(m_targets[button]);
		pad.buttons |= down << action;
		// A button in the place of a trigger pulls it all the way.
		if (isTrigger(action)) pullTrigger(pad, action, isTrigger(button) ? gamepad.axesQ16[triggerAxis(button)] : down * static_cast<u32>(FIX16_ONE));
	}
	mergeStick(pad, gamepad, InputControllerGamepadAxis::LeftX);
	mergeStick(pad, gamepad, InputControllerGamepadAxis::RightX);
}

bool isTrigger(u32 button) { return button == kLeftTrigger || button == kRightTrigger; }

void pullTrigger(InputControllerPadSnapshot& pad, u32 trigger, u32 valueQ16) {
	u32& axis = pad.axesQ16[triggerAxis(trigger)];
	axis = std::max(axis, valueQ16);
}

} // namespace bmsx
