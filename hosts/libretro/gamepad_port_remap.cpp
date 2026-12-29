#include "gamepad_port_remap.h"
#include <algorithm>

namespace bmsx {
namespace {
constexpr u32 kLeftTrigger = static_cast<u32>(InputControllerGamepadButtonBit::LeftTrigger);
constexpr u32 kRightTrigger = static_cast<u32>(InputControllerGamepadButtonBit::RightTrigger);
constexpr auto kStickAxes = std::to_array<InputControllerGamepadAxis>({
	InputControllerGamepadAxis::LeftX, InputControllerGamepadAxis::LeftY, InputControllerGamepadAxis::RightX, InputControllerGamepadAxis::RightY});

bool isTrigger(u32 button) { return button == kLeftTrigger || button == kRightTrigger; }
size_t triggerAxis(u32 trigger) { return trigger - kLeftTrigger + static_cast<size_t>(InputControllerGamepadAxis::LeftTrigger); }
}

void GamepadPortRemap::assign(InputControllerGamepadButtonBit button, InputControllerGamepadButtonBit action) {
	auto& previous = m_targets[static_cast<size_t>(button)];
	*std::find(m_targets.begin(), m_targets.end(), action) = previous;
	previous = action;
	changed();
}

void GamepadPortRemap::reset() {
	for (size_t button = 0; button < m_targets.size(); ++button) m_targets[button] = static_cast<InputControllerGamepadButtonBit>(button);
	changed();
}

void GamepadPortRemap::restore(const Targets& targets) {
	m_targets = targets;
	changed();
}

void GamepadPortRemap::changed() {
	m_isIdentity = std::is_sorted(m_targets.begin(), m_targets.end());
	onChange();
}

void GamepadPortRemap::apply(const InputControllerPadSnapshot& source, InputControllerPadSnapshot& target) const {
	target.buttons = 0u;
	for (u32 button = 0; button < m_targets.size(); ++button) {
		const u32 down = (source.buttons >> button) & 1u, action = static_cast<u32>(m_targets[button]);
		target.buttons |= down << action;
		// A button in the place of a trigger pulls it all the way.
		if (isTrigger(action)) target.axesQ16[triggerAxis(action)] = isTrigger(button) ? source.axesQ16[triggerAxis(button)] : down * static_cast<u32>(FIX16_ONE);
	}
	for (const auto axis : kStickAxes) target.axesQ16[static_cast<size_t>(axis)] = source.axesQ16[static_cast<size_t>(axis)];
}

} // namespace bmsx
