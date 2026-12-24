#pragma once

#include "machine/common/numeric.h"

#include <array>
#include <span>

namespace bmsx {

// Raw ICU snapshot contract. The ICU latches one full input snapshot at every
// VBlank edge into plain MMIO words; it carries no key names, mappings, or
// action semantics. Keyboard bits are indexed by USB HID usage IDs
// (usage page 0x07); pad button bits use InputControllerGamepadButtonBit.
// Mirrors machine/ts/machine/devices/input/contracts.ts.

constexpr int INPUT_CONTROLLER_KEY_WORD_COUNT = 8; // 256 HID usage bits
constexpr int INPUT_CONTROLLER_PAD_COUNT = 4;

enum class InputControllerSampleContext : u8 {
	Normal = 0,
	Supervisor = 1,
};

// Raw word indices in each latched pad-axes array.
enum class InputControllerGamepadAxis : u8 {
	LeftX = 0,
	LeftY = 1,
	RightX = 2,
	RightY = 3,
	LeftTrigger = 4,
	RightTrigger = 5,
};
constexpr int INPUT_CONTROLLER_PAD_AXIS_COUNT =
	static_cast<int>(InputControllerGamepadAxis::RightTrigger) + 1;

// Raw bit positions in each latched pad-buttons word.
enum class InputControllerGamepadButtonBit : u8 {
	A = 0,
	B = 1,
	X = 2,
	Y = 3,
	LeftBumper = 4,
	RightBumper = 5,
	LeftTrigger = 6,
	RightTrigger = 7,
	Select = 8,
	Start = 9,
	LeftStick = 10,
	RightStick = 11,
	Up = 12,
	Down = 13,
	Left = 14,
	Right = 15,
	Home = 16,
	Touchpad = 17,
};
constexpr int INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT =
	static_cast<int>(InputControllerGamepadButtonBit::Touchpad) + 1;

// Pointer button bit order mirrors the W3C MouseEvent.button index order.
constexpr int INP_POINTER_BUTTON_PRIMARY = 0;
constexpr int INP_POINTER_BUTTON_AUX = 1;
constexpr int INP_POINTER_BUTTON_SECONDARY = 2;
constexpr int INP_POINTER_BUTTON_BACK = 3;
constexpr int INP_POINTER_BUTTON_FORWARD = 4;

struct InputControllerPadSnapshot {
	u32 buttons = 0;
	std::array<u32, INPUT_CONTROLLER_PAD_AXIS_COUNT> axesQ16{}; // raw s16.16 words
};

struct InputControllerSnapshot {
	std::array<u32, INPUT_CONTROLLER_KEY_WORD_COUNT> keyWords{}; // bit = HID usage pressed
	u32 pointerButtons = 0;
	u32 pointerXQ16 = 0u; // raw s16.16 display-raster coordinate
	u32 pointerYQ16 = 0u;
	u32 pointerWheelQ16 = 0u; // raw s16.16 movement; the ICU adds it to the wheel counter
	u32 rumbleSupportMask = 0; // bit per pad
	std::array<InputControllerPadSnapshot, INPUT_CONTROLLER_PAD_COUNT> pads{};
};

inline InputControllerSnapshot createInputControllerSnapshot() {
	return InputControllerSnapshot{};
}

// Snapshot words: the port words in register order, then the vibration
// capability word.
constexpr int INPUT_CONTROLLER_PORT_WORD_COUNT = INPUT_CONTROLLER_KEY_WORD_COUNT + 4
	+ INPUT_CONTROLLER_PAD_COUNT * (1 + INPUT_CONTROLLER_PAD_AXIS_COUNT);
constexpr int INPUT_CONTROLLER_SNAPSHOT_WORD_COUNT = INPUT_CONTROLLER_PORT_WORD_COUNT + 1;
constexpr int INPUT_CONTROLLER_POINTER_WHEEL_WORD = INPUT_CONTROLLER_KEY_WORD_COUNT + 3;

inline void storeInputControllerSnapshotWords(const InputControllerSnapshot& snapshot, std::span<u32> words, size_t offset) {
	for (u32 key : snapshot.keyWords) words[offset++] = key;
	words[offset++] = snapshot.pointerButtons;
	words[offset++] = snapshot.pointerXQ16;
	words[offset++] = snapshot.pointerYQ16;
	words[offset++] = snapshot.pointerWheelQ16;
	for (const auto& pad : snapshot.pads) {
		words[offset++] = pad.buttons;
		for (u32 axis : pad.axesQ16) words[offset++] = axis;
	}
	words[offset] = snapshot.rumbleSupportMask;
}

inline void loadInputControllerSnapshotWords(InputControllerSnapshot& snapshot, std::span<const u32> words, size_t offset) {
	for (u32& key : snapshot.keyWords) key = words[offset++];
	snapshot.pointerButtons = words[offset++];
	snapshot.pointerXQ16 = words[offset++];
	snapshot.pointerYQ16 = words[offset++];
	snapshot.pointerWheelQ16 = words[offset++];
	for (auto& pad : snapshot.pads) {
		pad.buttons = words[offset++];
		for (u32& axis : pad.axesQ16) axis = words[offset++];
	}
	snapshot.rumbleSupportMask = words[offset];
}

class InputControllerInputSource {
public:
	virtual ~InputControllerInputSource() = default;
	virtual void sampleInputControllerSnapshot(
		InputControllerSnapshot& snapshot,
		InputControllerSampleContext context) = 0;
	virtual auto supervisorRequestLineHigh() const -> bool = 0;
	virtual void applyInputControllerVibrationEffect(i32 padIndex, f64 durationMs, f64 intensity) = 0;
};

constexpr u32 INPUT_CONTROLLER_OUTPUT_INTENSITY_Q16_ONE = static_cast<u32>(FIX16_ONE);
constexpr u32 INP_OUTPUT_CTRL_APPLY = 1u;

// The motor drive from 0 to 1: a register value above full drives at full.
inline f64 decodeInputOutputIntensityQ16(u32 value) {
	return value >= INPUT_CONTROLLER_OUTPUT_INTENSITY_Q16_ONE
		? 1.0
		: static_cast<f64>(value) / static_cast<f64>(INPUT_CONTROLLER_OUTPUT_INTENSITY_Q16_ONE);
}

} // namespace bmsx
