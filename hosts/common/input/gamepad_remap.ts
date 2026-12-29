import { FIX16_ONE } from 'bmsx-machine/machine/common/numeric';
import {
	INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT,
	InputControllerGamepadAxis,
	InputControllerGamepadButtonBit,
	type InputControllerPadSnapshot,
} from 'bmsx-machine/machine/devices/input/contracts';

/**
 * What the buttons of one gamepad do in the game, whichever player it plays for. Two buttons only ever change
 * places, so none of them is lost. A stick is only the button under it here: its movement stays its own.
 * Host controls use the buttons as they are on the gamepad.
 */
export class GamepadRemap {
	/** Per button of the gamepad the button of the game that it works. */
	public readonly targets = new Uint8Array(INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT);
	public onChange: () => void = () => {};

	public constructor() {
		this.reset();
	}

	/** The button of the game that this button of the gamepad works. */
	public target(button: InputControllerGamepadButtonBit): InputControllerGamepadButtonBit {
		return this.targets[button];
	}

	public isChanged(button: InputControllerGamepadButtonBit): boolean {
		return this.targets[button] !== button;
	}

	/** The button that did it until now takes over what this one did. */
	public assign(button: InputControllerGamepadButtonBit, action: InputControllerGamepadButtonBit): void {
		const { targets } = this;
		targets[targets.indexOf(action)] = targets[button];
		targets[button] = action;
		this.onChange();
	}

	public reset(): void {
		for (let button = 0; button < this.targets.length; button += 1) this.targets[button] = button;
		this.onChange();
	}

	public restore(targets: readonly number[]): void {
		this.targets.set(targets);
		this.onChange();
	}

	/** Adds the gamepad to the pad of its player. Of several gamepads the stick or trigger that is pushed furthest counts. */
	public apply(buttons: number, axes: Uint32Array, pad: InputControllerPadSnapshot): void {
		const { targets } = this;
		for (let button = 0; button < targets.length; button += 1) {
			const down = (buttons >>> button) & 1, action = targets[button];
			pad.buttons = (pad.buttons | down << action) >>> 0;
			// A button in the place of a trigger pulls it all the way.
			if (isTrigger(action)) pullTrigger(pad, action, isTrigger(button) ? axes[triggerAxis(button)] : down * FIX16_ONE);
		}
		mergeStick(pad.axesQ16, axes, InputControllerGamepadAxis.LeftX);
		mergeStick(pad.axesQ16, axes, InputControllerGamepadAxis.RightX);
	}
}

export function pullTrigger(pad: InputControllerPadSnapshot, trigger: number, valueQ16: number): void {
	const axis = triggerAxis(trigger);
	pad.axesQ16[axis] = Math.max(pad.axesQ16[axis], valueQ16);
}

function mergeStick(target: Uint32Array, source: Uint32Array, xAxis: InputControllerGamepadAxis): void {
	if (Math.hypot(source[xAxis] | 0, source[xAxis + 1] | 0) <= Math.hypot(target[xAxis] | 0, target[xAxis + 1] | 0)) return;
	target[xAxis] = source[xAxis];
	target[xAxis + 1] = source[xAxis + 1];
}

export function isTrigger(button: number): boolean {
	return button === InputControllerGamepadButtonBit.LeftTrigger || button === InputControllerGamepadButtonBit.RightTrigger;
}

function triggerAxis(trigger: number): number {
	return trigger - InputControllerGamepadButtonBit.LeftTrigger + InputControllerGamepadAxis.LeftTrigger;
}
