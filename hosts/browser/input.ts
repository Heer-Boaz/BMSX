import { KeyModifier } from '../common/input/text';
import type { PointerInputEvent, WheelInputEvent } from '../common/input/pointer_event';
import { mapDisplayPointToViewport } from 'bmsx-machine/render/video_output';
import { clipboardAction, type ClipboardAction } from '../common/clipboard';
import {
	type GamepadDevice as HostGamepadDevice,
	type InputDevice,
	type InputEventSink,
	type InputSource,
} from '../common/input/contracts';
import { type HostClock, type TimerHandle } from '../common/clock';
import { GAMEPAD_BUTTON_IDS } from '../common/input/gamepad_buttons';
import type { BrowserOnscreenGamepad } from './onscreen_gamepad';
import type { BrowserOnscreenKeyboard } from './onscreen_keyboard';
import type { BrowserHostControls } from './host_controls';
import type { BrowserInputTraceObserver, BrowserInputTraceRoute, BrowserInputResetReason } from './input_trace_contract';
import {
	createGamepadHaptics,
	type GamepadHaptics,
} from './gamepad_haptics';
import { sonyGamepadProductId } from './sony_gamepad_hid';

const W3C_STANDARD_GAMEPAD_BUTTON_COUNT = 17;
const W3C_STANDARD_GAMEPAD_AXIS_COUNT = 4;
const MAX_GAMEPAD_EFFECT_MS = 5000;
const UI_WHEEL_PIXELS_PER_STEP = 40;
// Pointer Events report 1x1 when contact geometry is unavailable. This authored
// 28px touch envelope bridges adjacent gamepad buttons without enlarging mouse/pen input.
const ESTIMATED_TOUCH_HALF_SIZE = 14;
const POINTER_NATIVE_BUTTON_MASKS = [1, 4, 2, 8, 16] as const;
const POINTER_BUTTON_CODES = [
	'pointer_primary', 'pointer_aux', 'pointer_secondary', 'pointer_back', 'pointer_forward',
] as const;

class GamepadDevice implements HostGamepadDevice {
	readonly id: string;
	readonly kind = 'gamepad';
	readonly gamepadIndex: number;
	readonly model: string;
	readonly icon = 'device_gamepad';
	private readonly mappedButtonCount: number;
	private readonly mappedAxisCount: number;
	private lastTimestamp = -1;
	private readonly buttonPrev: Uint8Array;
	private readonly pressIds: Float64Array;
	private leftTrigger = 0;
	private rightTrigger = 0;
	private readonly vibrationEffect: GamepadEffectParameters = {
		duration: 0,
		strongMagnitude: 0,
		weakMagnitude: 0,
	};
	readonly vibrationInitialization: GamepadHaptics | null;
	private vibrationActuator: GamepadHapticActuator;
	private vibrationDeadline = 0;
	private vibrationTimer: TimerHandle = null;
	private readonly continueVibration = (now: number): void => {
		this.vibrationTimer = null;
		const remaining = this.vibrationDeadline - now;
		if (remaining <= 0) {
			void this.vibrationActuator.reset();
			return;
		}
		this.vibrationEffect.duration = Math.min(remaining, MAX_GAMEPAD_EFFECT_MS);
		void this.vibrationActuator.playEffect('dual-rumble', this.vibrationEffect);
		if (remaining > MAX_GAMEPAD_EFFECT_MS) {
			this.vibrationTimer = this.clock.scheduleOnce(MAX_GAMEPAD_EFFECT_MS, this.continueVibration);
		}
	};
	private nextPressId = 1;
	private leftAxisX = 0;
	private leftAxisY = 0;
	private rightAxisX = 0;
	private rightAxisY = 0;

	constructor(source: Gamepad, private readonly clock: HostClock) {
		this.gamepadIndex = source.index;
		this.id = 'gamepad:' + this.gamepadIndex;
		this.model = source.id;
		const sonyProductId = sonyGamepadProductId(source.id);
		this.mappedButtonCount = Math.min(
			source.buttons.length,
			sonyProductId > 0
				? GAMEPAD_BUTTON_IDS.length
				: W3C_STANDARD_GAMEPAD_BUTTON_COUNT,
		);
		this.mappedAxisCount = Math.min(source.axes.length, W3C_STANDARD_GAMEPAD_AXIS_COUNT);
		this.buttonPrev = new Uint8Array(this.mappedButtonCount);
		this.pressIds = new Float64Array(this.mappedButtonCount);
		this.vibrationActuator = source.vibrationActuator;
		this.vibrationInitialization = createGamepadHaptics(
			source.index,
			source.id,
			clock,
		);
	}

	get supportsVibration(): boolean {
		return this.vibrationActuator != null
			|| (this.vibrationInitialization != null && this.vibrationInitialization.connected);
	}

	setVibration(durationMs: number, intensity: number): void {
		this.vibrationTimer?.cancel();
		this.vibrationTimer = null;
		const actuator = this.vibrationActuator;
		if (actuator) {
			if (durationMs === 0 || intensity === 0) {
				void actuator.reset();
				return;
			}
			intensity = Math.min(intensity, 1);
			this.vibrationEffect.strongMagnitude = intensity;
			this.vibrationEffect.weakMagnitude = intensity;
			const now = this.clock.now();
			this.vibrationDeadline = now + durationMs;
			this.continueVibration(now);
			return;
		}
		if (this.vibrationInitialization != null && this.vibrationInitialization.connected) {
			this.vibrationInitialization.setVibration(durationMs, intensity);
			return;
		}
	}

	disconnect(): void {
		this.vibrationTimer?.cancel();
		this.vibrationTimer = null;
		if (this.vibrationActuator) void this.vibrationActuator.reset();
		if (this.vibrationInitialization != null) {
			this.vibrationInitialization.disconnect();
		}
	}

	poll(pad: Gamepad, time: number, sink: InputEventSink): void {
		if (this.vibrationActuator !== pad.vibrationActuator) {
			this.vibrationTimer?.cancel();
			this.vibrationTimer = null;
			if (this.vibrationActuator) void this.vibrationActuator.reset();
			if (pad.vibrationActuator && this.vibrationInitialization?.connected) {
				this.vibrationInitialization.setVibration(0, 0);
			}
			this.vibrationActuator = pad.vibrationActuator;
		}
		const timestamp = pad.timestamp;
		if (timestamp === this.lastTimestamp) return;
		this.lastTimestamp = timestamp;

		const buttons = pad.buttons;
		for (let i = 0; i < this.mappedButtonCount; i++) {
			const pressed = buttons[i].pressed;
			const prev = this.buttonPrev[i] !== 0;
			if (pressed && !prev) {
				const pressId = this.nextPressId++;
				this.pressIds[i] = pressId;
				sink.inputButton(this.id, GAMEPAD_BUTTON_IDS[i], true, buttons[i].value, time, pressId);
			} else if (!pressed && prev) {
				const pressId = this.pressIds[i];
				sink.inputButton(this.id, GAMEPAD_BUTTON_IDS[i], false, buttons[i].value, time, pressId);
			}
			this.buttonPrev[i] = pressed ? 1 : 0;
		}

		if (this.mappedButtonCount > 6 && buttons[6].value !== this.leftTrigger) {
			this.leftTrigger = buttons[6].value;
			sink.inputAxis1(this.id, 'lt', this.leftTrigger, time);
		}
		if (this.mappedButtonCount > 7 && buttons[7].value !== this.rightTrigger) {
			this.rightTrigger = buttons[7].value;
			sink.inputAxis1(this.id, 'rt', this.rightTrigger, time);
		}

		if (this.mappedAxisCount >= 2) {
			const x = pad.axes[0];
			const y = pad.axes[1];
			if (x !== this.leftAxisX || y !== this.leftAxisY) {
				this.leftAxisX = x;
				this.leftAxisY = y;
				sink.inputAxis2(this.id, 'ls', x, y, time);
			}
		}
		if (this.mappedAxisCount >= 4) {
			const x = pad.axes[2];
			const y = pad.axes[3];
			if (x !== this.rightAxisX || y !== this.rightAxisY) {
				this.rightAxisX = x;
				this.rightAxisY = y;
				sink.inputAxis2(this.id, 'rs', x, y, time);
			}
		}
	}
}

export class BrowserInputHub implements InputSource {
	private sink: InputEventSink;
	private readonly devicesList: InputDevice[];
	private readonly gamepads: GamepadDevice[] = [];
	private readonly clock: HostClock;
	private readonly onscreenGamepad: BrowserOnscreenGamepad;
	private onscreenKeyboard: BrowserOnscreenKeyboard | undefined;
	private hostControls: BrowserHostControls | undefined;
	private keyboardCapture: ((code: string) => boolean) = null;
	private nativeKeyHandler: ((event: KeyboardEvent) => boolean) | undefined;
	/** A screen of the page that stands over the game takes every key while it is there. */
	public keyScreen: ((event: KeyboardEvent) => void) | null = null;
	private nativePointerHandler: ((event: PointerInputEvent) => void) | undefined;
	private nativeWheelHandler: ((event: WheelInputEvent) => boolean) | undefined;
	private readonly nativeWheel = { x: 0, y: 0, deltaX: 0, deltaY: 0, attachmentDeltaY: 0, modifiers: KeyModifier.none, timestamp: 0 };
	private canvasButtons = 0;
	private readonly nativePointer = { pointerId: 0, pointerType: '', x: 0, y: 0, buttons: 0, pressedButtons: 0, releasedButtons: 0, cancelledButtons: 0,
		modifiers: KeyModifier.none, spaceDown: false, timestamp: 0 };
	private foregroundPointerCapture: ((x: number, y: number) => boolean) | null = null;
	private nativeClipboardEnabled: ((action: ClipboardAction) => boolean) | undefined;
	private readonly nativeClipboardKeys = new Set<string>();
	private nextPressId = 1;
	private readonly activeKeyPressIds = new Map<string, number>();
	private readonly activePointerIds: number[] = [];
	private readonly activePointerButtonMasks: number[] = [];
	private activePointerCount = 0;
	private readonly attachmentPointer = { x: 0, y: 0 };
	private attachmentPointerPending = false;
	private pointerClientX = 0;
	private pointerClientY = 0;
	private readonly pointerButtonCounts = new Uint32Array(POINTER_BUTTON_CODES.length);
	private readonly pointerPressIds = new Float64Array(POINTER_BUTTON_CODES.length);
	private readonly ownerDocument: Document;
	private readonly ownerWindow: Window;
	private traceObserver: BrowserInputTraceObserver | null = null;

	constructor(
		private readonly surface: HTMLCanvasElement,
		private readonly gestureSurface: HTMLElement,
		clock: HostClock,
		onscreenGamepad: BrowserOnscreenGamepad,
		private readonly supervisorRequestKeyCode: string,
	) {
		this.ownerDocument = surface.ownerDocument;
		this.ownerWindow = this.ownerDocument.defaultView;
		this.clock = clock;
		this.onscreenGamepad = onscreenGamepad;
		this.devicesList = [
			{ id: 'keyboard:0', kind: 'keyboard' },
			{ id: 'pointer:0', kind: 'pointer' },
		];
		if (onscreenGamepad) {
			this.devicesList.push(onscreenGamepad);
		}
	}

	/** Diagnostic callbacks are selected once; ordinary input handlers have no tracing work. */
	setTraceObserver(observer: BrowserInputTraceObserver): void {
		this.traceObserver = observer;
	}

	subscribe(sink: InputEventSink): () => void {
		this.sink = sink;
		const unsubscribeOnscreen = this.onscreenGamepad?.subscribe(sink);
		const ownerWindow = this.ownerWindow;
		const ownerDocument = this.ownerDocument;
		const surface = this.surface;
		const gestureSurface = this.gestureSurface;
		const trace = this.traceObserver;
		const pointerDown = trace ? this.observePointerRouting(trace, this.onPointerDown) : this.onPointerDown;
		const pointerMove = trace ? this.observePointerRouting(trace, this.onPointerMove) : this.onPointerMove;
		const pointerUp = trace ? this.observePointerRouting(trace, this.onPointerUp) : this.onPointerUp;
		const pointerCancel = trace ? this.observePointerRouting(trace, this.onPointerCancel) : this.onPointerCancel;
		const captureLost = trace ? this.observePointerRouting(trace, this.onCanvasCaptureLost) : this.onCanvasCaptureLost;
		const blur = trace ? () => this.observeInputReset(trace, 'blur') : this.cancelInput;
		const pagehide = trace ? () => this.observeInputReset(trace, 'pagehide') : this.cancelInput;
		const visibility = trace ? () => {
			if (ownerDocument.hidden) this.observeInputReset(trace, 'hidden');
		} : this.onVisibilityChange;
		ownerWindow.addEventListener('keydown', this.onKeyDown, { passive: false, capture: true });
		ownerWindow.addEventListener('keyup', this.onKeyUp, { passive: false, capture: true });
		ownerWindow.addEventListener('blur', blur, { passive: true });
		ownerWindow.addEventListener('pagehide', pagehide, { passive: true });
		ownerDocument.addEventListener('visibilitychange', visibility);
		gestureSurface.addEventListener('pointerdown', pointerDown, { passive: false, capture: true });
		ownerWindow.addEventListener('pointermove', pointerMove, { passive: false, capture: true });
		ownerWindow.addEventListener('pointerup', pointerUp, { passive: false, capture: true });
		ownerWindow.addEventListener('pointercancel', pointerCancel, { passive: false, capture: true });
		ownerWindow.addEventListener('lostpointercapture', captureLost, { passive: false, capture: true });
		surface.addEventListener('pointerleave', this.onPointerLeave, { passive: true });
		surface.addEventListener('wheel', this.onWheel, { passive: false });
		gestureSurface.addEventListener('contextmenu', this.onContextMenu, { passive: false });
		gestureSurface.addEventListener('touchstart', this.onTouchGesture, { passive: false });
		gestureSurface.addEventListener('touchmove', this.onTouchGesture, { passive: false });
		gestureSurface.addEventListener('touchend', this.onTouchGesture, { passive: false });
		ownerWindow.addEventListener('gamepadconnected', this.onGamepadConnected);
		ownerWindow.addEventListener('gamepaddisconnected', this.onGamepadDisconnected);
		return () => {
			ownerWindow.removeEventListener('keydown', this.onKeyDown, true);
			ownerWindow.removeEventListener('keyup', this.onKeyUp, true);
			ownerWindow.removeEventListener('blur', blur);
			ownerWindow.removeEventListener('pagehide', pagehide);
			ownerDocument.removeEventListener('visibilitychange', visibility);
			gestureSurface.removeEventListener('pointerdown', pointerDown, true);
			ownerWindow.removeEventListener('pointermove', pointerMove, true);
			ownerWindow.removeEventListener('pointerup', pointerUp, true);
			ownerWindow.removeEventListener('pointercancel', pointerCancel, true);
			ownerWindow.removeEventListener('lostpointercapture', captureLost, true);
			surface.removeEventListener('pointerleave', this.onPointerLeave);
			surface.removeEventListener('wheel', this.onWheel);
			gestureSurface.removeEventListener('contextmenu', this.onContextMenu);
			gestureSurface.removeEventListener('touchstart', this.onTouchGesture);
			gestureSurface.removeEventListener('touchmove', this.onTouchGesture);
			gestureSurface.removeEventListener('touchend', this.onTouchGesture);
			ownerWindow.removeEventListener('gamepadconnected', this.onGamepadConnected);
			ownerWindow.removeEventListener('gamepaddisconnected', this.onGamepadDisconnected);
			if (trace) this.observeInputReset(trace, 'teardown');
			else this.cancelInput();
			this.onscreenKeyboard?.dispose();
			this.onscreenKeyboard = undefined;
			this.hostControls?.dispose();
			this.hostControls = undefined;
			unsubscribeOnscreen?.();
			for (const device of this.gamepads) {
				if (device) {
					device.disconnect();
					this.devicesList.splice(this.devicesList.indexOf(device), 1);
				}
			}
			this.gamepads.length = 0;
			this.sink = null;
		};
	}

	private observePointerRouting(observer: BrowserInputTraceObserver, handler: (event: PointerEvent) => void): (event: PointerEvent) => void {
		return event => {
			const before = this.onscreenGamepad ? this.onscreenGamepad.buttons : 0;
			const commonBefore = observer.commonGamepad ? observer.commonGamepad.physicalGamepadButtonsWord() : -1;
			let route: BrowserInputTraceRoute = this.hostControls?.ownsContact(event.pointerId) ? 'host'
				: this.onscreenKeyboard?.ownsContact(event.pointerId) ? 'keyboard'
					: this.onscreenGamepad?.ownsContact(event.pointerId) ? 'controller'
						: this.activePointerIndex(event.pointerId) >= 0 ? 'canvas' : 'ignored';
			let completed = false;
			try {
				handler(event);
				completed = true;
			} finally {
				if (event.type === 'pointerdown') {
					route = this.hostControls?.ownsContact(event.pointerId) ? 'host'
						: this.onscreenKeyboard?.ownsContact(event.pointerId) ? 'keyboard'
							: this.onscreenGamepad?.ownsContact(event.pointerId) ? 'controller'
								: this.activePointerIndex(event.pointerId) >= 0 ? 'canvas' : 'ignored';
				}
				observer.pointerRouted(event, route, before, this.onscreenGamepad ? this.onscreenGamepad.buttons : 0,
					commonBefore, observer.commonGamepad ? observer.commonGamepad.physicalGamepadButtonsWord() : -1, completed);
			}
		};
	}

	private observeInputReset(observer: BrowserInputTraceObserver, reason: BrowserInputResetReason): void {
		const before = this.onscreenGamepad ? this.onscreenGamepad.buttons : 0;
		const commonBefore = observer.commonGamepad ? observer.commonGamepad.physicalGamepadButtonsWord() : -1;
		let completed = false;
		try {
			this.cancelInput();
			completed = true;
		} finally {
			observer.inputReset(reason, before, this.onscreenGamepad ? this.onscreenGamepad.buttons : 0,
				commonBefore, observer.commonGamepad ? observer.commonGamepad.physicalGamepadButtonsWord() : -1, completed);
		}
	}

	devices(): InputDevice[] {
		this.scanInitialGamepads();
		return this.devicesList;
	}

	poll(time: number): void {
		if (this.attachmentPointerPending) {
			this.attachmentPointerPending = false;
			const bounds = this.surface.getBoundingClientRect();
			mapDisplayPointToViewport(bounds, this.surface.width, this.surface.height,
				this.pointerClientX, this.pointerClientY, this.attachmentPointer);
			this.sink.inputAxis2('pointer:0', 'pointer_attachment_position',
				Math.max(0, Math.min(this.surface.width - 1, this.attachmentPointer.x)),
				Math.max(0, Math.min(this.surface.height - 1, this.attachmentPointer.y)), time);
		}
		const pads = navigator.getGamepads();
		for (let index = 0; index < this.gamepads.length; index += 1) {
			const device = this.gamepads[index];
			const pad = pads[index];
			if (device && pad) {
				device.poll(pad, time, this.sink);
			}
		}
	}

	setKeyboardCapture(handler: (code: string) => boolean): void {
		this.keyboardCapture = handler;
	}

	/** Native editor commands run in event order; physical key state retains its ordinary owner. */
	setNativeKeyHandler(handler: ((event: KeyboardEvent) => boolean) | undefined): void {
		this.nativeKeyHandler = handler;
	}

	setNativePointerHandler(handler: ((event: PointerInputEvent) => void) | undefined): void {
		this.nativePointerHandler = handler;
	}

	setNativeWheelHandler(handler: ((event: WheelInputEvent) => boolean) | undefined): void {
		this.nativeWheelHandler = handler;
	}

	/** Foreground host UI owns new contacts inside its actual displayed surface. */
	setForegroundPointerCapture(handler: (x: number, y: number) => boolean): void {
		this.foregroundPointerCapture = handler;
	}

	/** The browser keyboard retains native key-contact leases, independently of the canvas pointer. */
	setOnscreenKeyboard(keyboard: BrowserOnscreenKeyboard): void {
		this.onscreenKeyboard = keyboard;
	}

	/** Direct host commands are separate from both guest input and keyboard keys. */
	setHostControls(controls: BrowserHostControls): void {
		this.hostControls = controls;
	}

	/** Host controls may admit native clipboard events without injecting a guest key. */
	setNativeClipboardEnabled(enabled: ((action: ClipboardAction) => boolean) | undefined): void { this.nativeClipboardEnabled = enabled; }

	/** Browser gestures belong to the entire player surface, including control misses. */
	private readonly onTouchGesture = (event: TouchEvent): void => {
		if (event.cancelable) event.preventDefault();
	};

	private onKeyDown = (event: KeyboardEvent) => {
		if (this.keyScreen !== null) {
			this.keyScreen(event);
			return;
		}
		const action = clipboardAction(event.code, event.ctrlKey, event.metaKey, event.shiftKey, event.altKey);
		if (action !== undefined && this.nativeClipboardEnabled?.(action)) {
			this.nativeClipboardKeys.add(event.code);
			return; // Exactly one native action, never a duplicate polled editor/guest key.
		}
		const native = this.nativeKeyHandler?.(event);
		const captured = event.code === this.supervisorRequestKeyCode
			|| !native && this.keyboardCapture && this.keyboardCapture(event.code);
		if (captured || !native && this.shouldBlockBrowserShortcut(event)) {
			event.preventDefault();
			event.stopPropagation();
			event.stopImmediatePropagation();
			event.returnValue = false;
		}
		if (this.activeKeyPressIds.has(event.code)) {
			if (native) this.sink.capturePhysicalKeyHold(event.code);
			return;
		}
		const now = this.clock.now();
		const pressId = this.nextPressId++;
		this.activeKeyPressIds.set(event.code, pressId);
		if (event.code === this.supervisorRequestKeyCode) {
			this.sink.setSupervisorRequestLine(true);
			return;
		}
		this.sink.inputButton('keyboard:0', event.code, true, 1, now, pressId);
		if (native) this.sink.capturePhysicalKeyHold(event.code);
	};

	private onKeyUp = (event: KeyboardEvent) => {
		if (this.keyScreen !== null) {
			this.keyScreen(event);
			return;
		}
		if (this.nativeClipboardKeys.delete(event.code)) return;
		const native = this.nativeKeyHandler?.(event);
		const captured = event.code === this.supervisorRequestKeyCode
			|| !native && this.keyboardCapture && this.keyboardCapture(event.code);
		if (captured || !native && this.shouldBlockBrowserShortcut(event)) {
			event.preventDefault();
			event.stopPropagation();
			event.stopImmediatePropagation();
			event.returnValue = false;
		}
		const now = this.clock.now();
		const wasPressed = this.activeKeyPressIds.has(event.code);
		let pressId = this.activeKeyPressIds.get(event.code);
		if (!pressId) {
			pressId = this.nextPressId++;
		}
		this.activeKeyPressIds.delete(event.code);
		if (event.code === this.supervisorRequestKeyCode) {
			if (wasPressed) {
				this.sink.setSupervisorRequestLine(false);
			}
			return;
		}
		this.sink.inputButton('keyboard:0', event.code, false, 0, now, pressId);
	};

	private readonly cancelInput = (): void => {
		this.attachmentPointerPending = false;
		this.hostControls?.cancelContacts();
		this.onscreenKeyboard?.cancelContacts();
		this.onscreenGamepad?.cancelContacts();
		this.nativeClipboardKeys.clear();
		const supervisorRequestLineHigh = this.activeKeyPressIds.has(this.supervisorRequestKeyCode);
		this.activeKeyPressIds.clear();
		for (let index = 0; index < this.activePointerCount; index += 1) {
			const id = this.activePointerIds[index];
			if (this.surface.hasPointerCapture(id)) this.surface.releasePointerCapture(id);
		}
		this.activePointerCount = 0;
		this.pointerButtonCounts.fill(0);
		this.canvasButtons = 0;
		if (supervisorRequestLineHigh) this.sink.setSupervisorRequestLine(false);
		this.sink.resetInput();
	};

	private readonly onVisibilityChange = (): void => {
		if (this.ownerDocument.hidden) this.cancelInput();
	};

	private readonly onPointerDown = (event: PointerEvent): void => {
		const touch = event.pointerType === 'touch';
		const active = touch || (event.buttons & 1) !== 0;
		if (this.hostControls?.beginContact(event.pointerId, event.target, event.clientX, event.clientY,
			active && !this.onscreenKeyboard?.visible)) {
			event.preventDefault();
			event.stopImmediatePropagation();
			this.gestureSurface.setPointerCapture(event.pointerId);
			return;
		}
		if (this.onscreenKeyboard?.beginContact(event.pointerId, event.target, event.clientX, event.clientY, active)) {
			event.preventDefault();
			event.stopImmediatePropagation();
			this.gestureSurface.setPointerCapture(event.pointerId);
			return;
		}
		const foreground = this.foregroundPointerCapture !== null
			&& this.foregroundPointerCapture(event.clientX, event.clientY);
		if (!foreground && !this.onscreenKeyboard?.visible && this.onscreenGamepad) {
			const estimated = touch && event.width === 1 && event.height === 1;
			const halfWidth = touch ? estimated ? ESTIMATED_TOUCH_HALF_SIZE : event.width / 2 : 0;
			const halfHeight = touch ? estimated ? ESTIMATED_TOUCH_HALF_SIZE : event.height / 2 : 0;
			if (this.onscreenGamepad.beginContact(event.pointerId, event.clientX, event.clientY, halfWidth, halfHeight, active)) {
				event.preventDefault();
				event.stopImmediatePropagation();
				this.gestureSurface.setPointerCapture(event.pointerId);
				return;
			}
		}
		if (!this.surface.contains(event.target as Node)) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		const index = this.activePointerCount++;
		const buttons = event.pointerType === 'touch' ? 1 : event.buttons;
		this.activePointerIds[index] = event.pointerId;
		this.activePointerButtonMasks[index] = buttons;
		this.surface.setPointerCapture(event.pointerId);
		const now = this.clock.now();
		this.updateCanvasButtons(0, buttons, now, false);
		this.publishPointerPosition(event, now);
		this.publishNativePointer(event, now, 0, buttons);
	};

	private readonly onPointerUp = (event: PointerEvent): void => {
		if (this.hostControls?.endContact(event.pointerId, event.clientX, event.clientY, this.onscreenKeyboard?.visible === true)) {
			event.preventDefault();
			event.stopImmediatePropagation();
			return;
		}
		if (this.onscreenKeyboard?.endContact(event.pointerId, event.clientX, event.clientY, false)) {
			event.preventDefault();
			event.stopImmediatePropagation();
			return;
		}
		if (this.onscreenGamepad?.endContact(event.pointerId)) {
			event.preventDefault();
			event.stopImmediatePropagation();
			return;
		}
		this.endCanvasPointer(event, false);
	};

	private readonly onPointerCancel = (event: PointerEvent): void => {
		if (this.hostControls?.endContact(event.pointerId, event.clientX, event.clientY, true)) {
			event.preventDefault();
			event.stopImmediatePropagation();
			return;
		}
		if (this.onscreenKeyboard?.endContact(event.pointerId, event.clientX, event.clientY, true)) {
			event.preventDefault();
			event.stopImmediatePropagation();
			return;
		}
		if (this.onscreenGamepad?.endContact(event.pointerId)) {
			event.preventDefault();
			event.stopImmediatePropagation();
			return;
		}
		this.endCanvasPointer(event, true);
	};

	/** DOM capture loss ends canvas continuations, not native device contact leases. */
	private readonly onCanvasCaptureLost = (event: PointerEvent): void => {
		this.endCanvasPointer(event, true);
	};

	/** Canvas contacts contribute independently to one normalized logical pointer. */
	private updateCanvasButtons(previous: number, buttons: number, now: number, cancelled: boolean): void {
		const changed = previous ^ buttons;
		if (changed === 0) return;
		let cancelledButtons = 0;
		for (let bit = 0; bit < POINTER_BUTTON_CODES.length; bit += 1) {
			const mask = POINTER_NATIVE_BUTTON_MASKS[bit];
			if ((changed & mask) === 0) continue;
			if ((buttons & mask) !== 0) {
				this.pointerButtonCounts[bit] += 1;
				if (this.pointerButtonCounts[bit] === 1) {
					this.canvasButtons |= mask;
					const pressId = this.nextPressId++;
					this.pointerPressIds[bit] = pressId;
					this.sink.inputButton('pointer:0', POINTER_BUTTON_CODES[bit], true, 1, now, pressId);
				}
			} else {
				this.pointerButtonCounts[bit] -= 1;
				if (this.pointerButtonCounts[bit] === 0) {
					this.canvasButtons &= ~mask;
					if (cancelled) cancelledButtons |= 1 << bit;
					else this.sink.inputButton('pointer:0', POINTER_BUTTON_CODES[bit], false, 0, now, this.pointerPressIds[bit]);
				}
			}
		}
		if (cancelledButtons !== 0) this.sink.cancelPointerButtons('pointer:0', cancelledButtons, now);
	}

	private activePointerIndex(pointerId: number): number {
		for (let index = 0; index < this.activePointerCount; index += 1) {
			if (this.activePointerIds[index] === pointerId) return index;
		}
		return -1;
	}

	private endCanvasPointer(event: PointerEvent, cancelled: boolean): void {
		const index = this.activePointerIndex(event.pointerId);
		if (index < 0) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		const now = this.clock.now();
		const previousButtons = this.activePointerButtonMasks[index];
		this.updateCanvasButtons(previousButtons, 0, now, cancelled);
		const last = --this.activePointerCount;
		this.activePointerIds[index] = this.activePointerIds[last];
		this.activePointerButtonMasks[index] = this.activePointerButtonMasks[last];
		if (!cancelled) this.publishPointerPosition(event, now);
		this.publishNativePointer(event, now, previousButtons, 0, cancelled ? previousButtons : 0);
	}

	private readonly onPointerMove = (event: PointerEvent): void => {
		const touch = event.pointerType === 'touch';
		const active = touch || (event.buttons & 1) !== 0;
		if (this.hostControls?.moveContact(event.pointerId, event.clientX, event.clientY,
			active && !this.onscreenKeyboard?.visible)) {
			event.preventDefault();
			event.stopImmediatePropagation();
			return;
		}
		if (this.onscreenKeyboard?.moveContact(event.pointerId, event.clientX, event.clientY, active)) {
			event.preventDefault();
			event.stopImmediatePropagation();
			return;
		}
		if (this.onscreenGamepad) {
			const estimated = touch && event.width === 1 && event.height === 1;
			const halfWidth = touch ? estimated ? ESTIMATED_TOUCH_HALF_SIZE : event.width / 2 : 0;
			const halfHeight = touch ? estimated ? ESTIMATED_TOUCH_HALF_SIZE : event.height / 2 : 0;
			if (this.onscreenGamepad.moveContact(event.pointerId, event.clientX, event.clientY, halfWidth, halfHeight, active)) {
				event.preventDefault();
				event.stopImmediatePropagation();
				return;
			}
		}
		const index = this.activePointerIndex(event.pointerId);
		if (index >= 0) {
			event.preventDefault();
			event.stopImmediatePropagation();
			const now = this.clock.now();
			const buttons = event.pointerType === 'touch' ? 1 : event.buttons;
			const previousButtons = this.activePointerButtonMasks[index];
			this.updateCanvasButtons(previousButtons, buttons, now, false);
			this.activePointerButtonMasks[index] = buttons;
			this.publishPointerPosition(event, now);
			this.publishNativePointer(event, now, previousButtons, buttons);
			return;
		}
		if (event.pointerType !== 'touch' && event.buttons === 0 && this.surface.contains(event.target as Node)) {
			const now = this.clock.now();
			this.publishPointerPosition(event, now);
			this.publishNativePointer(event, now, 0, 0);
		}
	};

	private publishNativePointer(event: PointerEvent, now: number, previousButtons: number, buttons: number, cancelledButtons = 0): void {
		if (this.nativePointerHandler === undefined) return;
		const pointer = this.nativePointer;
		pointer.pointerId = event.pointerId;
		pointer.pointerType = event.pointerType;
		pointer.x = event.clientX;
		pointer.y = event.clientY;
		pointer.buttons = buttons;
		pointer.pressedButtons = buttons & ~previousButtons;
		pointer.releasedButtons = previousButtons & ~buttons & ~cancelledButtons;
		pointer.cancelledButtons = cancelledButtons;
		pointer.modifiers = (event.shiftKey ? KeyModifier.shift : 0) | (event.ctrlKey ? KeyModifier.ctrl : 0)
			| (event.altKey ? KeyModifier.alt : 0) | (event.metaKey ? KeyModifier.meta : 0);
		pointer.spaceDown = this.activeKeyPressIds.has('Space');
		pointer.timestamp = now;
		this.nativePointerHandler(pointer);
	}

	private publishPointerPosition(event: PointerEvent, now: number): void {
		this.sink.inputAxis2('pointer:0', 'pointer_position', event.clientX, event.clientY, now);
		this.pointerClientX = event.clientX;
		this.pointerClientY = event.clientY;
		this.attachmentPointerPending = true;
	}

	private onWheel = (event: WheelEvent) => {
		event.preventDefault();
		event.stopPropagation();
		event.stopImmediatePropagation();
		const now = this.clock.now();
		this.sink.inputAxis1('pointer:0', 'pointer_wheel', event.deltaY, now);
		const unitsPerStep = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 120
			: event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 3 : 1;
		if (this.nativeWheelHandler === undefined) {
			this.sink.inputAxis1('pointer:0', 'pointer_attachment_wheel', event.deltaY / unitsPerStep, now);
			return;
		}
		const wheel = this.nativeWheel;
		wheel.x = event.clientX;
		wheel.y = event.clientY;
		// UI units are independent of the guest attachment's wheel representation.
		const scaleX = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 1
			: event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? this.surface.clientWidth / UI_WHEEL_PIXELS_PER_STEP : 1 / UI_WHEEL_PIXELS_PER_STEP;
		const scaleY = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 1
			: event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? this.surface.clientHeight / UI_WHEEL_PIXELS_PER_STEP : 1 / UI_WHEEL_PIXELS_PER_STEP;
		wheel.deltaX = event.deltaX * scaleX;
		wheel.deltaY = event.deltaY * scaleY;
		wheel.attachmentDeltaY = event.deltaY / unitsPerStep;
		wheel.modifiers = (event.shiftKey ? KeyModifier.shift : 0) | (event.ctrlKey ? KeyModifier.ctrl : 0)
			| (event.altKey ? KeyModifier.alt : 0) | (event.metaKey ? KeyModifier.meta : 0);
		wheel.timestamp = now;
		if (!this.nativeWheelHandler(wheel)) this.sink.inputAxis1('pointer:0', 'pointer_attachment_wheel', event.deltaY / unitsPerStep, now);
	};

	private onContextMenu = (event: MouseEvent) => {
		event.preventDefault();
		event.stopPropagation();
		event.stopImmediatePropagation();
	};

	private onPointerLeave = (event: PointerEvent) => {
		if (event.pointerType === 'touch' || this.hostControls?.ownsContact(event.pointerId)
			|| this.onscreenGamepad?.ownsContact(event.pointerId)) return;
		if (event.buttons !== 0 && this.activePointerIndex(event.pointerId) < 0) return;
		const now = this.clock.now();
		this.publishPointerPosition(event, now);
		this.publishNativePointer(event, now, event.buttons, event.buttons);
	};

	private scanInitialGamepads(): void {
		const pads = navigator.getGamepads();
		for (let i = 0; i < pads.length; i++) {
			const gp = pads[i];
			if (!gp) continue;
			if (this.gamepads[gp.index]) continue;
			const device = new GamepadDevice(gp, this.clock);
			this.gamepads[gp.index] = device;
			this.devicesList.push(device);
		}
	}

	private onGamepadConnected = (event: GamepadEvent) => {
		const source = event.gamepad;
		if (this.gamepads[source.index]) return;
		const device = new GamepadDevice(source, this.clock);
		this.gamepads[source.index] = device;
		this.devicesList.push(device);
		this.sink.connectInputDevice(device);
	};

	private onGamepadDisconnected = (event: GamepadEvent) => {
		const source = event.gamepad;
		const id = 'gamepad:' + source.index;
		const device = this.gamepads[source.index];
		device.disconnect();
		delete this.gamepads[source.index];
		this.devicesList.splice(this.devicesList.indexOf(device), 1);
		this.sink.disconnectInputDevice(id);
	};

	/** Unless the host or Studio captures them, these stay the browser's own: reload, fullscreen, developer tools. */
	private shouldBlockBrowserShortcut(event: KeyboardEvent): boolean {
		return event.code !== 'F5' && event.code !== 'F11' && event.code !== 'F12';
	}
}
