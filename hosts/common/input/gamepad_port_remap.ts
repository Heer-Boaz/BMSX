import { FIX16_ONE } from 'bmsx-machine/machine/common/numeric';
import {
	INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT,
	InputControllerGamepadAxis,
	InputControllerGamepadButtonBit,
	type InputControllerPadSnapshot,
} from 'bmsx-machine/machine/devices/input/contracts';

/**
 * What the buttons of one player's gamepads do in the game. Two buttons only ever change places, so none of them
 * is lost. A stick is its click with both axes, and changes places with the other stick only.
 * Host controls use the buttons as they are on the gamepad.
 */
export class GamepadPortRemap {
	/** Per button of the gamepad the button of the game that it works. */
	public readonly targets = new Uint8Array(INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT);
	public isIdentity = true;
	public onChange: () => void = () => {};

	public constructor() {
		this.reset();
	}

	/** The button of the game that this button of the gamepad works. */
	public target(button: InputControllerGamepadButtonBit): InputControllerGamepadButtonBit {
		return this.targets[button];
	}

	public exchange(first: InputControllerGamepadButtonBit, second: InputControllerGamepadButtonBit): void {
		const { targets } = this;
		const target = targets[first];
		targets[first] = targets[second];
		targets[second] = target;
		this.changed();
	}

	public reset(): void {
		for (let button = 0; button < this.targets.length; button += 1) this.targets[button] = button;
		this.changed();
	}

	public restore(targets: readonly number[]): void {
		this.targets.set(targets);
		this.changed();
	}

	private changed(): void {
		this.isIdentity = this.targets.every((value, button) => value === button);
		this.onChange();
	}

	public apply(source: InputControllerPadSnapshot, target: InputControllerPadSnapshot): void {
		const { targets } = this;
		const sourceAxes = source.axesQ16, targetAxes = target.axesQ16;
		let buttons = 0;
		for (let button = 0; button < targets.length; button += 1) {
			const down = (source.buttons >>> button) & 1, action = targets[button];
			buttons |= down << action;
			// A button in the place of a trigger pulls it all the way.
			if (isTrigger(action)) targetAxes[triggerAxis(action)] = isTrigger(button) ? sourceAxes[triggerAxis(button)] : down * FIX16_ONE;
		}
		target.buttons = buttons >>> 0;
		const sticksExchanged = targets[InputControllerGamepadButtonBit.LeftStick] !== InputControllerGamepadButtonBit.LeftStick;
		const left = sticksExchanged ? InputControllerGamepadAxis.RightX : InputControllerGamepadAxis.LeftX;
		const right = sticksExchanged ? InputControllerGamepadAxis.LeftX : InputControllerGamepadAxis.RightX;
		targetAxes[InputControllerGamepadAxis.LeftX] = sourceAxes[left];
		targetAxes[InputControllerGamepadAxis.LeftY] = sourceAxes[left + 1];
		targetAxes[InputControllerGamepadAxis.RightX] = sourceAxes[right];
		targetAxes[InputControllerGamepadAxis.RightY] = sourceAxes[right + 1];
	}
}

function isTrigger(button: number): boolean {
	return button === InputControllerGamepadButtonBit.LeftTrigger || button === InputControllerGamepadButtonBit.RightTrigger;
}

function triggerAxis(trigger: number): number {
	return trigger - InputControllerGamepadButtonBit.LeftTrigger + InputControllerGamepadAxis.LeftTrigger;
}
