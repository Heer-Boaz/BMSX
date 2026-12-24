import { FIX16_ONE } from '../../common/numeric';

// Raw ICU snapshot contract. The ICU latches one full input snapshot at every
// VBlank edge into plain MMIO words; it carries no key names, mappings, or
// action semantics. Keyboard bits are indexed by USB HID usage IDs
// (usage page 0x07); pad button bits use InputControllerGamepadButtonBit.

export const INPUT_CONTROLLER_KEY_WORD_COUNT = 8; // 256 HID usage bits
export const INPUT_CONTROLLER_PAD_COUNT = 4;

export const enum InputControllerSampleContext {
	Normal = 0,
	Supervisor = 1,
}

// Raw word indices in each latched pad-axes array.
export const enum InputControllerGamepadAxis {
	LeftX = 0,
	LeftY = 1,
	RightX = 2,
	RightY = 3,
	LeftTrigger = 4,
	RightTrigger = 5,
}
export const INPUT_CONTROLLER_PAD_AXIS_COUNT = InputControllerGamepadAxis.RightTrigger + 1;

// Raw bit positions in each latched pad-buttons word.
export const enum InputControllerGamepadButtonBit {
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
}
export const INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT = InputControllerGamepadButtonBit.Touchpad + 1;

// Pointer button bit order mirrors the W3C MouseEvent.button index order.
export const INP_POINTER_BUTTON_PRIMARY = 0;
export const INP_POINTER_BUTTON_AUX = 1;
export const INP_POINTER_BUTTON_SECONDARY = 2;
export const INP_POINTER_BUTTON_BACK = 3;
export const INP_POINTER_BUTTON_FORWARD = 4;

export type InputControllerPadSnapshot = {
	buttons: number;
	axesQ16: Uint32Array; // INPUT_CONTROLLER_PAD_AXIS_COUNT raw s16.16 words
};

export type InputControllerPadSnapshots = [
	InputControllerPadSnapshot,
	InputControllerPadSnapshot,
	InputControllerPadSnapshot,
	InputControllerPadSnapshot,
];

export type InputControllerSnapshot = {
	keyWords: Uint32Array; // INPUT_CONTROLLER_KEY_WORD_COUNT words; bit = HID usage pressed
	pointerButtons: number;
	pointerXQ16: number; // raw s16.16 display-raster coordinate
	pointerYQ16: number;
	pointerWheelQ16: number; // raw s16.16 movement; the ICU adds it to the wheel counter
	rumbleSupportMask: number; // bit per pad
	pads: InputControllerPadSnapshots;
};

function createInputControllerPadSnapshot(): InputControllerPadSnapshot {
	return { buttons: 0, axesQ16: new Uint32Array(INPUT_CONTROLLER_PAD_AXIS_COUNT) };
}

export function createInputControllerSnapshot(): InputControllerSnapshot {
	return {
		keyWords: new Uint32Array(INPUT_CONTROLLER_KEY_WORD_COUNT),
		pointerButtons: 0,
		pointerXQ16: 0,
		pointerYQ16: 0,
		pointerWheelQ16: 0,
		rumbleSupportMask: 0,
		pads: [
			createInputControllerPadSnapshot(),
			createInputControllerPadSnapshot(),
			createInputControllerPadSnapshot(),
			createInputControllerPadSnapshot(),
		],
	};
}

// Snapshot words: the port words in register order, then the vibration
// capability word.
export const INPUT_CONTROLLER_PORT_WORD_COUNT = INPUT_CONTROLLER_KEY_WORD_COUNT + 4
	+ INPUT_CONTROLLER_PAD_COUNT * (1 + INPUT_CONTROLLER_PAD_AXIS_COUNT);
export const INPUT_CONTROLLER_SNAPSHOT_WORD_COUNT = INPUT_CONTROLLER_PORT_WORD_COUNT + 1;
export const INPUT_CONTROLLER_POINTER_WHEEL_WORD = INPUT_CONTROLLER_KEY_WORD_COUNT + 3;

export function storeInputControllerSnapshotWords(snapshot: InputControllerSnapshot, words: Uint32Array, offset: number): void {
	words.set(snapshot.keyWords, offset);
	offset += INPUT_CONTROLLER_KEY_WORD_COUNT;
	words[offset++] = snapshot.pointerButtons;
	words[offset++] = snapshot.pointerXQ16;
	words[offset++] = snapshot.pointerYQ16;
	words[offset++] = snapshot.pointerWheelQ16;
	for (let pad = 0; pad < INPUT_CONTROLLER_PAD_COUNT; pad += 1) {
		words[offset++] = snapshot.pads[pad].buttons;
		words.set(snapshot.pads[pad].axesQ16, offset);
		offset += INPUT_CONTROLLER_PAD_AXIS_COUNT;
	}
	words[offset] = snapshot.rumbleSupportMask;
}

export function loadInputControllerSnapshotWords(snapshot: InputControllerSnapshot, words: Uint32Array, offset: number): void {
	for (let key = 0; key < INPUT_CONTROLLER_KEY_WORD_COUNT; key += 1) snapshot.keyWords[key] = words[offset++];
	snapshot.pointerButtons = words[offset++];
	snapshot.pointerXQ16 = words[offset++];
	snapshot.pointerYQ16 = words[offset++];
	snapshot.pointerWheelQ16 = words[offset++];
	for (let pad = 0; pad < INPUT_CONTROLLER_PAD_COUNT; pad += 1) {
		snapshot.pads[pad].buttons = words[offset++];
		for (let axis = 0; axis < INPUT_CONTROLLER_PAD_AXIS_COUNT; axis += 1) snapshot.pads[pad].axesQ16[axis] = words[offset++];
	}
	snapshot.rumbleSupportMask = words[offset];
}

export interface InputControllerInputSource {
	sampleInputControllerSnapshot(
		snapshot: InputControllerSnapshot,
		context: InputControllerSampleContext,
	): void;
	supervisorRequestLineHigh(): boolean;
	applyInputControllerVibrationEffect(padIndex: number, durationMs: number, intensity: number): void;
}

export const INPUT_CONTROLLER_OUTPUT_INTENSITY_Q16_ONE = FIX16_ONE;
export const INP_OUTPUT_CTRL_APPLY = 1;

/** The motor drive from 0 to 1: a register value above full drives at full. */
export function decodeInputOutputIntensityQ16(value: number): number {
	const raw = value >>> 0;
	return raw >= INPUT_CONTROLLER_OUTPUT_INTENSITY_Q16_ONE ? 1 : raw / INPUT_CONTROLLER_OUTPUT_INTENSITY_Q16_ONE;
}
