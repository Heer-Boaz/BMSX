import { getPressedState } from './manager';
import type { ButtonState, GamepadInputHandler, KeyOrButtonId2ButtonState } from './models';
import { GAMEPAD_BUTTON_IDS, inputControllerGamepadButtonBit } from './gamepad_buttons';
import type { HostClock } from '../clock';
import { GamepadRemap } from './gamepad_remap';
import type { GamepadDevice } from './contracts';
import {
	INPUT_CONTROLLER_PAD_AXIS_COUNT,
	InputControllerGamepadAxis,
	type InputControllerPadSnapshot,
} from 'bmsx-machine/machine/devices/input/contracts';
import { encodeSignedFix16 } from 'bmsx-machine/machine/common/numeric';

/** What one physical gamepad holds down, whichever player it plays for. */
export class GamepadSource {
	public buttons = 0;
	public readonly axes = new Float64Array(INPUT_CONTROLLER_PAD_AXIS_COUNT);
	/** What the game gets this frame: the host keeps back what it uses itself. */
	public routedButtons = 0;
	public readonly routedAxesQ16 = new Uint32Array(INPUT_CONTROLLER_PAD_AXIS_COUNT);
	public readonly remap = new GamepadRemap();

	public constructor(public readonly device: GamepadDevice) {}

	public poll(): void {
		this.routedButtons = this.buttons;
		for (let axis = 0; axis < INPUT_CONTROLLER_PAD_AXIS_COUNT; axis += 1) this.routedAxesQ16[axis] = encodeSignedFix16(this.axes[axis]);
	}

	public consume(): void {
		this.routedButtons = 0;
		this.routedAxesQ16.fill(0);
	}

	public reset(): void {
		this.buttons = 0;
		this.axes.fill(0);
		this.consume();
	}
}

/** The gamepad port of one player. All gamepads of that player work it together: a button is down
 * while any of them holds it, and the stick or trigger that is pushed furthest counts. */
export class GamepadInput implements GamepadInputHandler {
	private readonly sources: GamepadSource[] = [];
	private readonly buttonStates: KeyOrButtonId2ButtonState = {};
	private inputControllerButtons = 0;
	private readonly inputControllerAxesQ16 = new Uint32Array(INPUT_CONTROLLER_PAD_AXIS_COUNT);
	private readonly leftAxis: [number, number] = [0, 0];
	private readonly rightAxis: [number, number] = [0, 0];
	// Publication ownership is independent of event timestamps: a new event can
	// legitimately have the same clock value as the preceding host poll.
	private readonly unpublishedEdges: Record<string, boolean> = {};

	constructor(private readonly clock: HostClock) {
		this.reset();
	}

	public get connected(): boolean {
		return this.sources.length > 0;
	}

	public get supportsVibrationEffect(): boolean {
		for (const source of this.sources) if (source.device.supportsVibration) return true;
		return false;
	}

	public attach(source: GamepadSource): void {
		this.sources.push(source);
		this.mergeLevels();
	}

	public detach(source: GamepadSource): void {
		this.sources.splice(this.sources.indexOf(source), 1);
		this.mergeLevels();
	}

	public resetSource(source: GamepadSource): void {
		source.reset();
		this.mergeLevels();
	}

	/** Controls that are held while a gamepad joins, leaves or resets change level without a press or release. */
	private mergeLevels(): void {
		const now = this.clock.now();
		this.inputControllerButtons = 0;
		for (const source of this.sources) this.inputControllerButtons = (this.inputControllerButtons | source.buttons) >>> 0;
		this.mergeTrigger(InputControllerGamepadAxis.LeftTrigger);
		this.mergeTrigger(InputControllerGamepadAxis.RightTrigger);
		this.mergeStick(InputControllerGamepadAxis.LeftX, this.leftAxis);
		this.mergeStick(InputControllerGamepadAxis.RightX, this.rightAxis);
		for (const code of GAMEPAD_BUTTON_IDS) {
			const state = getPressedState(this.buttonStates, code);
			const deflection = code === 'ls' ? Math.hypot(this.leftAxis[0], this.leftAxis[1])
				: code === 'rs' ? Math.hypot(this.rightAxis[0], this.rightAxis[1]) : 0;
			const pressed = (this.inputControllerButtons & (1 << inputControllerGamepadButtonBit(code))) !== 0 || deflection > 0;
			if (pressed === state.pressed) continue;
			state.pressed = pressed;
			state.justpressed = false;
			state.justreleased = false;
			state.timestamp = now;
			state.pressedAtMs = pressed ? now : 0;
			state.releasedAtMs = pressed ? 0 : now;
			state.value = pressed ? 1 : 0;
		}
	}

	private mergeTrigger(axis: InputControllerGamepadAxis): number {
		let value = 0;
		for (const source of this.sources) value = Math.max(value, source.axes[axis]);
		this.inputControllerAxesQ16[axis] = encodeSignedFix16(value);
		return value;
	}

	private mergeStick(xAxis: InputControllerGamepadAxis, stick: [number, number]): void {
		stick[0] = 0;
		stick[1] = 0;
		for (const { axes } of this.sources) {
			if (Math.hypot(axes[xAxis], axes[xAxis + 1]) > Math.hypot(stick[0], stick[1])) {
				stick[0] = axes[xAxis];
				stick[1] = axes[xAxis + 1];
			}
		}
		this.inputControllerAxesQ16[xAxis] = encodeSignedFix16(stick[0]);
		this.inputControllerAxesQ16[xAxis + 1] = encodeSignedFix16(stick[1]);
	}

	public pollInput(): void {
		const now = this.clock.now();
		for (const source of this.sources) source.poll();

		for (const key in this.buttonStates) {
			const state = this.buttonStates[key];
			const unpublished = this.unpublishedEdges[key] === true;
			this.unpublishedEdges[key] = false;
			state.consumed = false;
			if (state.pressed) {
				state.presstime = now - state.pressedAtMs;
				state.justpressed = unpublished && state.justpressed;
				state.justreleased = false;
			} else {
				state.presstime = null;
				state.justreleased = unpublished && state.justreleased;
				state.justpressed = false;
			}
		}
	}

	// disable-next-line single_line_method_pattern -- GamepadInputHandler keeps lazy button-state ownership inside the physical device adapter.
	public getButtonState(btn: string): ButtonState {
		return getPressedState(this.buttonStates, btn);
	}

	public physicalGamepadButtonsWord(): number { return this.inputControllerButtons; }
	public physicalGamepadAxisWord(axis: InputControllerGamepadAxis): number { return this.inputControllerAxesQ16[axis]; }

	/** Adds the gamepads to a pad that is still at rest. */
	public writeInputControllerPadSnapshot(snapshot: InputControllerPadSnapshot): void {
		for (const source of this.sources) source.remap.apply(source.routedButtons, source.routedAxesQ16, snapshot);
	}

	public ingestButton(source: GamepadSource, code: string, down: boolean, value: number, timestamp: number, pressId: number): void {
		const bit = inputControllerGamepadButtonBit(code);
		const mask = bit < 0 ? 0 : 1 << bit;
		source.buttons = (down ? source.buttons | mask : source.buttons & ~mask) >>> 0;
		if (code === 'lt') {
			source.axes[InputControllerGamepadAxis.LeftTrigger] = value;
			this.mergeTrigger(InputControllerGamepadAxis.LeftTrigger);
		} else if (code === 'rt') {
			source.axes[InputControllerGamepadAxis.RightTrigger] = value;
			this.mergeTrigger(InputControllerGamepadAxis.RightTrigger);
		}
		for (const other of this.sources) if (other !== source && (other.buttons & mask) !== 0) return;
		const state = getPressedState(this.buttonStates, code);
		this.unpublishedEdges[code] = true;
		if (down) {
			state.pressed = true;
			state.justpressed = true;
			state.justreleased = false;
			state.waspressed = true;
			state.timestamp = timestamp;
			state.pressedAtMs = timestamp;
			state.releasedAtMs = 0;
			state.value = value;
			state.pressId = pressId;
		} else {
			const wasPressed = state.pressed;
			state.justreleased = wasPressed;
			state.pressed = false;
			state.justpressed = false;
			state.timestamp = timestamp;
			state.pressedAtMs = 0;
			state.releasedAtMs = timestamp;
			state.value = 0;
			state.waspressed = state.waspressed || wasPressed;
			state.wasreleased = state.wasreleased || wasPressed;
			state.pressId = pressId;
			state.consumed = false;
		}
		this.inputControllerButtons = (down ? this.inputControllerButtons | mask : this.inputControllerButtons & ~mask) >>> 0;
	}

	public ingestAxis1(source: GamepadSource, code: 'lt' | 'rt', value: number, timestamp: number): void {
		const axis = code === 'lt' ? InputControllerGamepadAxis.LeftTrigger : InputControllerGamepadAxis.RightTrigger;
		source.axes[axis] = value;
		const state = getPressedState(this.buttonStates, code);
		state.value = this.mergeTrigger(axis);
		state.timestamp = timestamp;
	}

	public ingestAxis2(source: GamepadSource, code: 'ls' | 'rs', x: number, y: number, timestamp: number): void {
		const xAxis = code === 'ls' ? InputControllerGamepadAxis.LeftX : InputControllerGamepadAxis.RightX;
		const stick = code === 'ls' ? this.leftAxis : this.rightAxis;
		source.axes[xAxis] = x;
		source.axes[xAxis + 1] = y;
		this.mergeStick(xAxis, stick);
		const state = getPressedState(this.buttonStates, code);
		this.unpublishedEdges[code] = true;
		state.value = Math.hypot(stick[0], stick[1]);
		const wasPressed = state.pressed;
		state.pressed = state.value > 0;
		state.justpressed = state.pressed && !wasPressed;
		state.justreleased = !state.pressed && wasPressed;
		state.waspressed = state.waspressed || state.pressed || wasPressed;
		state.wasreleased = state.wasreleased || state.justreleased;
		state.consumed = false;
		if (state.justpressed) {
			state.pressedAtMs = timestamp;
			state.releasedAtMs = 0;
		} else if (state.justreleased) {
			state.pressedAtMs = 0;
			state.releasedAtMs = timestamp;
		}
		state.timestamp = timestamp;
	}

	public consumeButton(button: string): void {
		const state = this.buttonStates[button];
		if (state) {
			state.consumed = true;
		}
		const bit = inputControllerGamepadButtonBit(button);
		for (const source of this.sources) {
			if (bit >= 0) source.routedButtons = (source.routedButtons & ~(1 << bit)) >>> 0;
			switch (button) {
				case 'lt':
					source.routedAxesQ16[InputControllerGamepadAxis.LeftTrigger] = 0;
					break;
				case 'rt':
					source.routedAxesQ16[InputControllerGamepadAxis.RightTrigger] = 0;
					break;
				case 'ls':
					source.routedAxesQ16[InputControllerGamepadAxis.LeftX] = 0;
					source.routedAxesQ16[InputControllerGamepadAxis.LeftY] = 0;
					break;
				case 'rs':
					source.routedAxesQ16[InputControllerGamepadAxis.RightX] = 0;
					source.routedAxesQ16[InputControllerGamepadAxis.RightY] = 0;
					break;
			}
		}
	}

	/** Consume physical button bits without also capturing independent axis datapaths. */
	public consumeGamepadButtons(buttons: number): void {
		for (const source of this.sources) source.routedButtons = (source.routedButtons & ~buttons) >>> 0;
		while (buttons !== 0) {
			const bit = 31 - Math.clz32(buttons & -buttons);
			buttons &= buttons - 1;
			this.buttonStates[GAMEPAD_BUTTON_IDS[bit]].consumed = true;
		}
	}

	public consumeAllInput(): void {
		for (const key in this.buttonStates) {
			this.buttonStates[key].consumed = true;
		}
		for (const source of this.sources) source.consume();
	}

	public reset(): void {
		for (const source of this.sources) source.reset();
		for (const key in this.buttonStates) {
			delete this.buttonStates[key];
			delete this.unpublishedEdges[key];
		}
		this.inputControllerButtons = 0;
		this.inputControllerAxesQ16.fill(0);
		this.leftAxis[0] = 0;
		this.leftAxis[1] = 0;
		this.rightAxis[0] = 0;
		this.rightAxis[1] = 0;
		getPressedState(this.buttonStates, 'ls').value2d = this.leftAxis;
		getPressedState(this.buttonStates, 'rs').value2d = this.rightAxis;
	}

	// disable-next-line single_line_method_pattern -- GamepadInputHandler routes retained player-port output to the attached physical devices.
	public applyVibrationEffect(durationMs: number, intensity: number): void {
		for (const { device } of this.sources) if (device.supportsVibration) device.setVibration(durationMs, intensity);
	}
}
