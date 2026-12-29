import type { MonoTime } from '../clock';

export type DeviceKind = 'keyboard' | 'gamepad' | 'pointer' | 'touch' | 'virtual';

export type InputEvt =
	| { type: 'button'; deviceId: string; code: string; down: boolean; value: number; timestamp: MonoTime; pressId: number }
	| { type: 'supervisor-request'; down: boolean; timestamp: MonoTime }
	| { type: 'axis1'; deviceId: string; code: string; x: number; timestamp: MonoTime }
	| { type: 'axis2'; deviceId: string; code: string; x: number; y: number; timestamp: MonoTime }
	| { type: 'connect'; device: InputDevice; timestamp: MonoTime }
	| { type: 'disconnect'; deviceId: string; timestamp: MonoTime }
	| { type: 'cancel-pointer-buttons'; deviceId: string; buttons: number; timestamp: MonoTime }
	| { type: 'reset'; deviceId?: string };

export interface VibrationInitialization {
	initialize(): Promise<void>;
}

interface InputDeviceIdentity {
	id: string;
	kind: DeviceKind;
}

export interface GamepadDevice extends InputDeviceIdentity {
	kind: 'gamepad';
	gamepadIndex: number;
	/** What gamepad it is: the frontend remembers what its buttons do by this name. */
	model: string;
	/** The picture of the device in the menu. */
	icon: 'device_gamepad' | 'device_touch';
	vibrationInitialization: VibrationInitialization | null;
	supportsVibration: boolean;
	setVibration(durationMs: number, intensity: number): void;
}

interface NonGamepadDevice extends InputDeviceIdentity {
	kind: Exclude<DeviceKind, 'gamepad'>;
}

export type InputDevice = GamepadDevice | NonGamepadDevice;

export interface InputEventSink {
	/** No device selects the entire host; a device reset cancels only that logical input device. */
	resetInput(deviceId?: string): void;
	/** Cancel only these canonical pointer-button bits, without physical release edges. */
	cancelPointerButtons(deviceId: string, buttons: number, timestamp: MonoTime): void;
	/** The native editor owns this physical key hold until its actual release. */
	capturePhysicalKeyHold(code: string): void;
	setSupervisorRequestLine(down: boolean): void;
	connectInputDevice(device: InputDevice): void;
	disconnectInputDevice(deviceId: string): void;
	inputButton(
		deviceId: string,
		code: string,
		down: boolean,
		value: number,
		timestamp: MonoTime,
		pressId: number,
	): void;
	inputAxis1(deviceId: string, code: string, x: number, timestamp: MonoTime): void;
	inputAxis2(deviceId: string, code: string, x: number, y: number, timestamp: MonoTime): void;
}

export interface InputSource {
	subscribe(sink: InputEventSink): () => void;
	devices(): InputDevice[];
}

export interface InputEventWriter {
	post(event: InputEvt): void;
}
