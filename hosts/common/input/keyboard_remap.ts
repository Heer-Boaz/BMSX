import { FIX16_ONE } from 'bmsx-machine/machine/common/numeric';
import { INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT, InputControllerGamepadButtonBit as Button, type InputControllerPadSnapshot } from 'bmsx-machine/machine/devices/input/contracts';
import { isTrigger, pullTrigger } from './gamepad_remap';
import { hidKeyUsageForCode } from './hid_keys';

const DEFAULT_CODES: Readonly<Record<Button, string>> = {
	[Button.A]: 'KeyX', [Button.B]: 'KeyC', [Button.X]: 'KeyZ', [Button.Y]: 'KeyS',
	[Button.LeftBumper]: 'KeyA', [Button.RightBumper]: 'KeyD', [Button.LeftTrigger]: 'ControlLeft', [Button.RightTrigger]: 'AltLeft',
	[Button.Select]: 'ControlRight', [Button.Start]: 'Enter', [Button.LeftStick]: 'KeyQ', [Button.RightStick]: 'KeyE',
	[Button.Up]: 'ArrowUp', [Button.Down]: 'ArrowDown', [Button.Left]: 'ArrowLeft', [Button.Right]: 'ArrowRight',
	[Button.Home]: 'Escape', [Button.Touchpad]: 'Space',
};
const DEFAULT_USAGES = Uint8Array.from({ length: INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT }, (_, button) => hidKeyUsageForCode(DEFAULT_CODES[button as Button]));

/**
 * The key for each button of the pad that the physical keyboard plays. The game also gets the keys themselves: the
 * console has one keyboard, which belongs to no player. Host controls have keys of their own.
 */
export class KeyboardRemap {
	/** Per button a HID usage. Every button has a key, and no key has two buttons. */
	public readonly usages = new Uint8Array(INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT);
	public onChange: () => void = () => {};

	public constructor() {
		this.reset();
	}

	public isChanged(button: Button): boolean {
		return this.usages[button] !== DEFAULT_USAGES[button];
	}

	/** The button that had the key until now takes over the old one of this button. */
	public assign(button: Button, usage: number): void {
		const { usages } = this;
		const other = usages.indexOf(usage);
		if (other >= 0) usages[other] = usages[button];
		usages[button] = usage;
		this.onChange();
	}

	public reset(): void {
		this.restore(DEFAULT_USAGES);
	}

	public restore(usages: ArrayLike<number>): void {
		this.usages.set(usages);
		this.onChange();
	}

	/** The buttons whose keys are down. */
	public buttons(keyWords: Uint32Array): number {
		let buttons = 0;
		for (let button = 0; button < this.usages.length; button += 1) {
			const usage = this.usages[button];
			buttons |= ((keyWords[usage >>> 5] >>> (usage & 31)) & 1) << button;
		}
		return buttons;
	}

	/** Adds the keyboard to the pad of its player. */
	public apply(keyWords: Uint32Array, pad: InputControllerPadSnapshot): void {
		const buttons = this.buttons(keyWords);
		pad.buttons = (pad.buttons | buttons) >>> 0;
		for (let button = 0; button < this.usages.length; button += 1) {
			if (isTrigger(button) && (buttons & (1 << button)) !== 0) pullTrigger(pad, button, FIX16_ONE);
		}
	}
}
