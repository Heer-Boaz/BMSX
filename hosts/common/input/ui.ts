import { Input } from './manager';
import { ButtonRepeat } from './button_repeat';
import { INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT, InputControllerGamepadAxis, InputControllerGamepadButtonBit } from 'bmsx-machine/machine/devices/input/contracts';
import type { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import type { KeyInputEvent } from './text';

export const enum HostUiInputSource { None = 0, Keyboard = 1, Gamepad = 2, LeftStick = 4, Pointer = 8 }
// The gamepads of all players work the UI as one, so a press that arrives by two of them counts once.
const KEYBOARD = 0, GAMEPADS = 1, SOURCE_COUNT = 2;
const BUTTON_COUNT = INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT;
const ALL_BUTTONS = (1 << BUTTON_COUNT) - 1;
// The keys that play the game work the UI too, next to the usual keys of a menu.
const KEYBOARD_BINDINGS = [
	{ mask: 1 << InputControllerGamepadButtonBit.A, code: 'KeyX' },
	{ mask: 1 << InputControllerGamepadButtonBit.B, code: 'KeyC' },
	{ mask: 1 << InputControllerGamepadButtonBit.B, code: 'Escape' },
	{ mask: 1 << InputControllerGamepadButtonBit.B, code: 'Backspace' },
	{ mask: 1 << InputControllerGamepadButtonBit.X, code: 'KeyZ' },
	{ mask: 1 << InputControllerGamepadButtonBit.X, code: 'Space' },
	{ mask: 1 << InputControllerGamepadButtonBit.LeftBumper, code: 'ShiftLeft' },
	{ mask: 1 << InputControllerGamepadButtonBit.RightBumper, code: 'ShiftRight' },
	{ mask: 1 << InputControllerGamepadButtonBit.Up, code: 'ArrowUp' },
	{ mask: 1 << InputControllerGamepadButtonBit.Down, code: 'ArrowDown' },
	{ mask: 1 << InputControllerGamepadButtonBit.Left, code: 'ArrowLeft' },
	{ mask: 1 << InputControllerGamepadButtonBit.Right, code: 'ArrowRight' },
] as const;
/** How a button looks on the device: a coloured pad button, or a key; the same shape shows the buttons that have a name. */
export type ButtonMark = { label: string; key: boolean; color: number; labelColor: number };
/** The button that does what is chosen, and the one that goes back. */
export const CONFIRM_BUTTON = InputControllerGamepadButtonBit.A, BACK_BUTTON = InputControllerGamepadButtonBit.B;
type MarkedButton = InputControllerGamepadButtonBit.A | InputControllerGamepadButtonBit.B | InputControllerGamepadButtonBit.X;
type MarkedPadButton = MarkedButton | InputControllerGamepadButtonBit.Y | InputControllerGamepadButtonBit.LeftBumper | InputControllerGamepadButtonBit.RightBumper
	| InputControllerGamepadButtonBit.Select | InputControllerGamepadButtonBit.Start;
const keyMark = (label: string): ButtonMark => ({ label, key: true, color: 0xffefefef, labelColor: 0xff070b10 });
const padMark = (label: string, color: number, labelColor = 0xffffffff): ButtonMark => ({ label, key: false, color, labelColor });
const namedMark = (label: string): ButtonMark => ({ label, key: true, color: 0xff54586a, labelColor: 0xffffffff });
const KEYBOARD_MARKS: Readonly<Record<MarkedButton, ButtonMark>> = {
	[InputControllerGamepadButtonBit.A]: keyMark('X'), [InputControllerGamepadButtonBit.B]: keyMark('C'), [InputControllerGamepadButtonBit.X]: keyMark('SPACE'),
};
export const GAMEPAD_MARKS: Readonly<Record<MarkedPadButton, ButtonMark>> = {
	[InputControllerGamepadButtonBit.A]: padMark('A', 0xff1f9a3f), [InputControllerGamepadButtonBit.B]: padMark('B', 0xffe0202c), [InputControllerGamepadButtonBit.X]: padMark('X', 0xff2468e8),
	[InputControllerGamepadButtonBit.Y]: padMark('Y', 0xfff0b414, 0xff070b10),
	[InputControllerGamepadButtonBit.LeftBumper]: namedMark('LB'), [InputControllerGamepadButtonBit.RightBumper]: namedMark('RB'),
	[InputControllerGamepadButtonBit.Select]: namedMark('SELECT'), [InputControllerGamepadButtonBit.Start]: namedMark('START'),
};
const KEYBOARD_BINDING_INDEX_BY_CODE = new Map<string, number>();
for (let index = 0; index < KEYBOARD_BINDINGS.length; index++) KEYBOARD_BINDING_INDEX_BY_CODE.set(KEYBOARD_BINDINGS[index].code, index);

/** Physical UI input lifetime, independent of page actions and guest ICU state. */
export class HostUiInput {
	public readonly pointerPosition = { x: 0, y: 0 };
	public pointerValid = false;
	public pointerChanged = false;
	private pointerDown = false;
	private pointerPressed = false;
	private pointerReleased = false;
	private pointerBlocked = false;
	private pointerTarget = -1;
	private sources = HostUiInputSource.None;
	private keyboardButtons = 0;
	private exitCapturedSources = HostUiInputSource.None;
	private exitCapturedKeyboardKeys = 0;
	private readonly exitCapturedGamepadButtons = new Uint32Array(Input.PLAYERS_MAX);
	private readonly buttons = new Uint32Array(SOURCE_COUNT);
	private readonly blocked = new Uint32Array(SOURCE_COUNT);
	private readonly pressedEdges = new Uint32Array(SOURCE_COUNT);
	private readonly repeatEdges = new Uint32Array(SOURCE_COUNT);
	private keyboardUsedLast = false;
	private readonly repeats: ButtonRepeat[] = Array.from({ length: SOURCE_COUNT * BUTTON_COUNT }, () => new ButtonRepeat());

	public constructor(private readonly input: Input, private readonly presenter: VideoPresenter) {}

	/** Ordered physical events share the menu's sampled entry/exit capture lifetime. */
	public capturesKeyboardEvent(event: KeyInputEvent): boolean {
		const index = KEYBOARD_BINDING_INDEX_BY_CODE.get(event.code);
		if (index === undefined) return false;
		const bit = 1 << index;
		// A fresh DOWN starts a new physical press; only repeats/UP can finish
		// the prior capture, including after cancellation with no synthetic UP.
		const captured = (event.repeat || !event.down) && (this.exitCapturedKeyboardKeys & bit) !== 0
			|| (this.sources & HostUiInputSource.Keyboard) !== 0 && (this.keyboardButtons & KEYBOARD_BINDINGS[index].mask) !== 0;
		if (!event.down || !event.repeat) {
			this.exitCapturedKeyboardKeys &= ~bit;
			if (this.exitCapturedKeyboardKeys === 0) this.exitCapturedSources &= ~HostUiInputSource.Keyboard;
		}
		return captured;
	}

	public reset(nextSources: HostUiInputSource, nextKeyboardButtons: number): void {
		if (((this.sources | nextSources) & HostUiInputSource.Keyboard) !== 0) this.input.getPlayerInput(1).inputHandlers.keyboard!.captureHeldPhysicalKeys();
		this.captureLeavingSources(this.sources & ~nextSources);
		this.consumeSources(this.sources | nextSources, this.keyboardButtons | nextKeyboardButtons);
		this.sources = nextSources;
		this.keyboardButtons = nextKeyboardButtons;
		this.buttons.fill(0);
		this.blocked.fill(ALL_BUTTONS);
		this.pressedEdges.fill(0);
		this.repeatEdges.fill(0);
		for (const repeat of this.repeats) repeat.reset();
		this.pointerTarget = -1;
		this.pointerChanged = false;
		this.pointerDown = false;
		this.pointerPressed = false;
		this.pointerReleased = false;
		this.pointerBlocked = true;
	}

	public update(currentTimeMs: number): void {
		if (this.sources === HostUiInputSource.None) return;
		const clock = this.input.getPlayerInput(1);
		let keyboardButtons = 0;
		if ((this.sources & HostUiInputSource.Keyboard) !== 0) {
			const keyboard = clock.inputHandlers.keyboard!;
			keyboard.captureHeldPhysicalKeys();
			for (let index = 0; index < KEYBOARD_BINDINGS.length; index += 1) {
				const binding = KEYBOARD_BINDINGS[index];
				if ((this.keyboardButtons & binding.mask) !== 0 && keyboard.physicalKeyPressed(binding.code)) keyboardButtons |= binding.mask;
			}
		}
		this.updateButtons(KEYBOARD, keyboardButtons, currentTimeMs, clock.frameDurationMs, clock.pollFrame);
		let buttons = 0;
		if ((this.sources & HostUiInputSource.Gamepad) !== 0) {
			for (let player = 1; player <= Input.PLAYERS_MAX; player += 1) {
				const gamepad = this.input.getPlayerInput(player).inputHandlers.gamepad;
				buttons |= gamepad.physicalGamepadButtonsWord();
				if ((this.sources & HostUiInputSource.LeftStick) !== 0) {
					const x = gamepad.physicalGamepadAxisWord(InputControllerGamepadAxis.LeftX) | 0;
					const y = gamepad.physicalGamepadAxisWord(InputControllerGamepadAxis.LeftY) | 0;
					if (x <= -0x8000) buttons |= 1 << InputControllerGamepadButtonBit.Left;
					if (x >= 0x8000) buttons |= 1 << InputControllerGamepadButtonBit.Right;
					if (y <= -0x8000) buttons |= 1 << InputControllerGamepadButtonBit.Up;
					if (y >= 0x8000) buttons |= 1 << InputControllerGamepadButtonBit.Down;
				}
			}
		}
		this.updateButtons(GAMEPADS, buttons, currentTimeMs, clock.frameDurationMs, clock.pollFrame);
		if ((this.sources & HostUiInputSource.Pointer) !== 0) {
			const pointer = clock.inputHandlers.pointer!;
			const x = this.pointerPosition.x;
			const y = this.pointerPosition.y;
			const valid = this.pointerValid;
			this.pointerValid = pointer.positionValid && this.presenter.mapDisplayPointToViewport(
				pointer.getButtonState('pointer_position').value2d![0],
				pointer.getButtonState('pointer_position').value2d![1],
				this.pointerPosition,
			);
			const physicalDown = pointer.getButtonState('pointer_primary').pressed;
			this.pointerBlocked &&= physicalDown;
			const down = physicalDown && !this.pointerBlocked;
			this.pointerPressed = down && !this.pointerDown;
			this.pointerReleased = !down && this.pointerDown;
			this.pointerDown = down;
			this.pointerChanged = valid !== this.pointerValid || x !== this.pointerPosition.x || y !== this.pointerPosition.y || this.pointerPressed || this.pointerReleased;
		}
	}

	private updateButtons(source: number, physicalButtons: number, now: number, frameDurationMs: number, frameId: number): void {
		this.blocked[source] &= physicalButtons;
		const eligible = physicalButtons & ~this.blocked[source];
		const edges = eligible & ~this.buttons[source];
		let work = eligible | (this.buttons[source] & ~physicalButtons);
		this.buttons[source] = physicalButtons;
		this.pressedEdges[source] = edges;
		if (edges !== 0 && (source === KEYBOARD || this.pressedEdges[KEYBOARD] === 0)) this.keyboardUsedLast = source === KEYBOARD;
		let repeats = 0;
		while (work !== 0) {
			const button = 31 - Math.clz32(work & -work);
			const mask = 1 << button;
			work &= work - 1;
			if (this.repeats[source * BUTTON_COUNT + button].update((eligible & mask) !== 0, (edges & mask) !== 0, now, now, frameDurationMs, frameId)) repeats |= mask;
		}
		this.repeatEdges[source] = repeats;
	}

	public buttonJustPressed(button: InputControllerGamepadButtonBit): boolean {
		const mask = 1 << button;
		for (let source = 0; source < SOURCE_COUNT; source += 1) if ((this.pressedEdges[source] & mask) !== 0) return true;
		return false;
	}
	/** The button on the device that was used last. */
	public buttonMark(button: MarkedButton): ButtonMark { return (this.keyboardUsedLast ? KEYBOARD_MARKS : GAMEPAD_MARKS)[button]; }
	/** The menu buttons whose keys are down. */
	public get keyboardButtonsWord(): number { return this.buttons[KEYBOARD]; }
	public keyboardButtonPressed(button: InputControllerGamepadButtonBit): boolean { return (this.buttons[KEYBOARD] & (1 << button)) !== 0; }
	public keyboardButtonJustPressed(button: InputControllerGamepadButtonBit): boolean { return (this.pressedEdges[KEYBOARD] & (1 << button)) !== 0; }
	public buttonRepeatEdge(button: InputControllerGamepadButtonBit): boolean {
		const mask = 1 << button;
		for (let source = 0; source < SOURCE_COUNT; source += 1) if ((this.repeatEdges[source] & mask) !== 0) return true;
		return false;
	}
	public gamepadButtonPressed(button: InputControllerGamepadButtonBit): boolean { return (this.buttons[GAMEPADS] & (1 << button)) !== 0; }
	public gamepadButtonJustPressed(button: InputControllerGamepadButtonBit): boolean { return (this.pressedEdges[GAMEPADS] & (1 << button)) !== 0; }
	public get pointerJustPressed(): boolean { return this.pointerPressed; }
	public get pointerHeld(): boolean { return this.pointerDown; }

	public activatePointer(target: number): boolean {
		if (this.pointerPressed) this.pointerTarget = target;
		if (!this.pointerReleased) return false;
		const activated = target >= 0 && target === this.pointerTarget;
		this.pointerTarget = -1;
		return activated;
	}
	public pointerCapturedBy(target: number): boolean { return this.pointerDown && this.pointerTarget === target; }

	public consume(): void {
		this.consumeSources(this.sources, this.keyboardButtons);
		if (this.exitCapturedSources !== HostUiInputSource.None) this.consumeExitCapturedInput();
	}

	/** A focus transition owns already-held physical inputs until their actual up. */
	private captureLeavingSources(leaving: HostUiInputSource): void {
		if ((leaving & HostUiInputSource.Gamepad) !== 0) {
			for (let player = 0; player < Input.PLAYERS_MAX; player += 1) {
				const gamepad = this.input.getPlayerInput(player + 1).inputHandlers.gamepad;
				this.exitCapturedGamepadButtons[player] |= gamepad.physicalGamepadButtonsWord();
				if (this.exitCapturedGamepadButtons[player] !== 0) this.exitCapturedSources |= HostUiInputSource.Gamepad;
			}
		}
		if ((leaving & HostUiInputSource.Keyboard) !== 0) {
			const keyboard = this.input.getPlayerInput(1).inputHandlers.keyboard!;
			for (let index = 0; index < KEYBOARD_BINDINGS.length; index += 1) {
				const binding = KEYBOARD_BINDINGS[index];
				if ((this.keyboardButtons & binding.mask) !== 0 && keyboard.physicalKeyPressed(binding.code)) {
					this.exitCapturedKeyboardKeys |= 1 << index;
				}
			}
			if (this.exitCapturedKeyboardKeys !== 0) this.exitCapturedSources |= HostUiInputSource.Keyboard;
		}
		if ((leaving & HostUiInputSource.Pointer) !== 0
			&& this.input.getPlayerInput(1).inputHandlers.pointer!.getButtonState('pointer_primary').pressed) {
			this.exitCapturedSources |= HostUiInputSource.Pointer;
		}
	}

	private consumeExitCapturedInput(): void {
		if ((this.exitCapturedSources & HostUiInputSource.Gamepad) !== 0) {
			let retained = 0;
			for (let player = 0; player < Input.PLAYERS_MAX; player += 1) {
				if (this.exitCapturedGamepadButtons[player] === 0) continue;
				const gamepad = this.input.getPlayerInput(player + 1).inputHandlers.gamepad;
				this.exitCapturedGamepadButtons[player] &= gamepad.physicalGamepadButtonsWord();
				const buttons = this.exitCapturedGamepadButtons[player];
				retained |= buttons;
				if ((this.sources & HostUiInputSource.Gamepad) !== 0) continue;
				if (buttons !== 0) gamepad.consumeGamepadButtons(buttons);
			}
			if (retained === 0) this.exitCapturedSources &= ~HostUiInputSource.Gamepad;
		}
		if ((this.exitCapturedSources & HostUiInputSource.Keyboard) !== 0) {
			const keyboard = this.input.getPlayerInput(1).inputHandlers.keyboard!;
			let keys = this.exitCapturedKeyboardKeys;
			while (keys !== 0) {
				const index = 31 - Math.clz32(keys & -keys);
				const mask = 1 << index;
				keys &= keys - 1;
				const binding = KEYBOARD_BINDINGS[index];
				if (!keyboard.physicalKeyPressed(binding.code)) this.exitCapturedKeyboardKeys &= ~mask;
				else if ((this.sources & HostUiInputSource.Keyboard) === 0 || (this.keyboardButtons & binding.mask) === 0) keyboard.consumePhysicalKey(binding.code);
			}
			if (this.exitCapturedKeyboardKeys === 0) this.exitCapturedSources &= ~HostUiInputSource.Keyboard;
		}
		if ((this.exitCapturedSources & HostUiInputSource.Pointer) !== 0) {
			const pointer = this.input.getPlayerInput(1).inputHandlers.pointer!;
			if (!pointer.getButtonState('pointer_primary').pressed) this.exitCapturedSources &= ~HostUiInputSource.Pointer;
			else if ((this.sources & HostUiInputSource.Pointer) === 0) pointer.consumeButton('pointer_primary');
		}
	}

	private consumeSources(sources: HostUiInputSource, keyboardButtons: number): void {
		if ((sources & HostUiInputSource.Gamepad) !== 0) {
			for (let player = 1; player <= Input.PLAYERS_MAX; player += 1) this.input.getPlayerInput(player).inputHandlers.gamepad.consumeAllInput();
		}
		if ((sources & HostUiInputSource.Keyboard) !== 0) {
			const keyboard = this.input.getPlayerInput(1).inputHandlers.keyboard!;
			for (let index = 0; index < KEYBOARD_BINDINGS.length; index += 1) {
				const binding = KEYBOARD_BINDINGS[index];
				if ((keyboardButtons & binding.mask) !== 0) keyboard.consumePhysicalKey(binding.code);
			}
		}
		if ((sources & HostUiInputSource.Pointer) !== 0) this.input.getPlayerInput(1).inputHandlers.pointer!.consumeButton('pointer_primary');
	}
}
