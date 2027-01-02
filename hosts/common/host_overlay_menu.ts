import type { HostExecutionControl } from './execution_control';
import type { HostOverlayFrame } from 'bmsx-machine/render/host_overlay/overlay_queue';
import type { Host2DCommandList } from 'bmsx-machine/render/host_overlay/commands';
import { Input, type PlayerDevice } from './input/manager';
import { KEY_NAMES } from './input/key_names';
import { hidKeyUsageForCode } from './input/hid_keys';
import { HostUiInput, HostUiInputSource } from './input/ui';
import { InputControllerGamepadButtonBit } from 'bmsx-machine/machine/devices/input/contracts';
import { HostGamepadView } from './gamepad_view';
import {
	ControlSource,
	HOST_MENU_BUTTON,
	HOST_MENU_KEY_CODE,
	HOST_ON_SCREEN_KEYBOARD_BUTTON,
	HOST_MENU_HOLD_MS,
	HOST_QUICK_LOAD_KEY_CODE,
	HOST_QUICK_SAVE_KEY_CODE,
} from './input/shortcuts';
import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import type { HostRewind } from './rewind';
import { HostMenuCanvas, MenuColor } from './menu_canvas';
import { HostPauseMenu } from './pause_menu';
import { HostSaves } from './saves';
import type { HostMenuSwitch } from './setup_rows';
import type { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import { RAM_BASE, RUNTIME_MANAGEMENT_SIZE } from 'bmsx-spec/bmsx/memory_map';
import { HostKeyboardInteraction } from './input/host_keyboard_interaction';

/** Something the player can set to one of some values. */
export type HostMenuChoice = {
	readonly values: readonly string[];
	/** The name under which the frontend remembers the value for the next game. */
	readonly setting?: string;
	getIndex(): number;
	setIndex(index: number): void;
};

export const enum HostMenuInput {
	Inactive,
	Active,
	RebootSystem,
	ExitGame,
}

export const enum HostMenuExecution {
	Live,
	Paused,
	Rewind,
}

/** Where a frontend remembers what the player has set. */
export interface HostMenuSettings {
	load(setting: string): number | null;
	save(setting: string, index: number): void;
}

/** Playing with someone else: what the player can do about it, and under that how things stand. */
export type HostMenuOnline = { readonly icon: string; readonly label: string; readonly line: string | null; run(): void };

/** What not every frontend has: null where it is absent. */
export type HostMenuFrontendOptions = {
	readonly settings: HostMenuSettings | null;
	/** From silence to full volume. */
	readonly sound: HostMenuChoice | null;
	readonly screen: HostMenuChoice | null;
	readonly overscan: HostMenuChoice | null;
	/** What the touch controls look like, while there are any. */
	readonly touch: HostMenuChoice | null;
	/** The frontend puts something else here when things change. */
	readonly online: HostMenuOnline | null;
	/** Whether the frontend can close the game. */
	readonly canExit: boolean;
};

const NO_FRONTEND_OPTIONS: HostMenuFrontendOptions = { settings: null, sound: null, screen: null, overscan: null, touch: null, online: null, canExit: false };

type HostMenuButton = InputControllerGamepadButtonBit;

const BUTTON_UP: HostMenuButton = InputControllerGamepadButtonBit.Up;
const BUTTON_DOWN: HostMenuButton = InputControllerGamepadButtonBit.Down;
const BUTTON_LEFT: HostMenuButton = InputControllerGamepadButtonBit.Left;
const BUTTON_RIGHT: HostMenuButton = InputControllerGamepadButtonBit.Right;
const BUTTON_A = InputControllerGamepadButtonBit.A;
const BUTTON_B = InputControllerGamepadButtonBit.B;
const KEYBOARD_HOST_SHORTCUT_MASK = (1 << InputControllerGamepadButtonBit.X) | (1 << InputControllerGamepadButtonBit.Start);
const ON_SCREEN_KEYBOARD_BUTTONS = (1 << BUTTON_UP) | (1 << BUTTON_DOWN) | (1 << BUTTON_LEFT) | (1 << BUTTON_RIGHT) | (1 << BUTTON_A);
const MENU_KEYBOARD_BUTTONS = ON_SCREEN_KEYBOARD_BUTTONS | (1 << BUTTON_B) | (1 << InputControllerGamepadButtonBit.X)
	| (1 << InputControllerGamepadButtonBit.LeftBumper) | (1 << InputControllerGamepadButtonBit.RightBumper);

const FPS_PERIOD_MS = 1000;
const NOTICE_MS = 1500;
const METERS_MARGIN = 8, METER_PADDING = 4;
const USAGE_LABELS = ['CPU', 'RAM'] as const;
const USAGE_LABEL_WIDTH = 28, USAGE_BAR_WIDTH = 54, USAGE_BAR_HEIGHT = 5, USAGE_ROW_HEIGHT = 10, USAGE_WIDTH = 112, USAGE_HEIGHT = 25;
const COLOR_METER = 0xff000000, COLOR_USAGE_BAR = 0xffd0d0d0;
const COLOR_USAGE_OK = 0xff04d413;
const COLOR_USAGE_WARN = 0xffe2d204;
const COLOR_USAGE_DANGER = 0xffff5134;

const BUTTONS_TITLES = { device_gamepad: 'GAMEPAD BUTTONS', device_touch: 'TOUCH BUTTONS', device_keyboard: 'KEYBOARD BUTTONS' } as const;
/** The key that closes the dialog that waits for one. */
const CANCEL_USAGE = hidKeyUsageForCode('Escape');

const enum HostOverlayPage {
	Closed,
	Menu,
	/** What the buttons of a device do. */
	Gamepad,
	Keyboard,
}

const enum HostOverlayRequest { None = 0, ToggleMenu = 1, ToggleKeyboard = 2, OpenRewind = 4, QuickSave = 8, QuickLoad = 16, ToggleOnline = 32 }

export const enum HostOverlayOutcome { Cancel, Accept, Discard, Retain }

function usageColor(percent: number): number {
	if (percent >= 90) return COLOR_USAGE_DANGER;
	if (percent >= 70) return COLOR_USAGE_WARN;
	return COLOR_USAGE_OK;
}

/** What the host shows over the game, and which of it has the input: the menu, the on-screen keyboard, the meters and notices. */
export class HostOverlayMenu {
	private page = HostOverlayPage.Closed;
	private readonly uiInput: HostUiInput;
	private readonly canvas = new HostMenuCanvas();
	private readonly pauseMenu: HostPauseMenu;
	private readonly gamepadView = new HostGamepadView();
	private readonly gamepadFrame: HostOverlayFrame;
	/** Whose buttons the page shows. */
	private buttonsDevice!: PlayerDevice;
	/** What the menu ended with in this frame. */
	private finished = HostMenuInput.Inactive;
	private pendingRequest = HostOverlayRequest.None;
	private readonly pressPoint = { x: 0, y: 0 };
	/** What came of saving or loading, for a moment. */
	private notice = '';
	private noticeEndMs = 0;
	private showFps = false;
	/** There is no count in the first second. */
	private fpsText = '';
	private fpsPicture: number | undefined;
	private fpsPictures = 0;
	private fpsPeriodStartMs = 0;
	private readonly usagePercents = [-1, -1];
	private readonly usageTexts = ['', ''];

	public constructor(
		private readonly presenter: VideoPresenter,
		private readonly runtime: Runtime,
		private readonly input: Input,
		private readonly rewind: HostRewind,
		execution: HostExecutionControl,
		private readonly keyboardInteraction: HostKeyboardInteraction,
		frontendOptions = NO_FRONTEND_OPTIONS,
		private readonly saves: HostSaves | null = null,
	) {
		this.uiInput = new HostUiInput(input, presenter);
		const { commandKinds, commandRefs } = this.gamepadView.frame;
		this.gamepadFrame = { logicalWidth: 0, logicalHeight: 0, commandKinds, commandRefs, commandCount: 0 };
		const meters: readonly HostMenuSwitch[] = [
			{ icon: 'menu_fps', label: 'FPS', values: ['OFF', 'ON'], getIndex: () => this.showFps ? 1 : 0, setIndex: index => { this.showFps = index !== 0; } },
			{ icon: 'menu_fps', label: 'USAGE', values: ['OFF', 'ON'], getIndex: () => presenter.show_resource_usage_gizmo ? 1 : 0, setIndex: index => { presenter.show_resource_usage_gizmo = index !== 0; } },
		];
		this.pauseMenu = new HostPauseMenu(presenter, runtime, input, rewind, execution, this, this.uiInput, frontendOptions, saves, meters);
		const shortcuts = input.getGlobalShortcutRegistry();
		execution.onWillExecute(() => this.dismiss(HostOverlayOutcome.Discard));
		const menuShortcut = {
			kind: 'short-hold' as const,
			holdDurationMs: HOST_MENU_HOLD_MS,
			onShortPress: this.requestToggleMenu,
			onLongPress: this.requestOpenRewind,
		};
		shortcuts.registerHostKey(HOST_MENU_KEY_CODE, this.requestToggleMenu);
		for (let playerIndex = 1; playerIndex <= Input.PLAYERS_MAX; playerIndex += 1) {
			shortcuts.registerControlShortcut(playerIndex, HOST_MENU_BUTTON, menuShortcut);
			shortcuts.registerControlShortcut(playerIndex, HOST_ON_SCREEN_KEYBOARD_BUTTON,
				{ kind: 'press', onPressed: this.requestToggleKeyboard }, ControlSource.Gamepad);
		}
		if (saves !== null) {
			shortcuts.registerHostKey(HOST_QUICK_SAVE_KEY_CODE, this.requestQuickSave);
			shortcuts.registerHostKey(HOST_QUICK_LOAD_KEY_CODE, this.requestQuickLoad);
		}
	}

	/** Opens the menu at the row about playing with someone else. */
	public openOnline(): void {
		this.transitionTo(HostOverlayPage.Menu);
		this.pauseMenu.openOnline();
	}

	public openKeyboard(): void { this.transitionTo(HostOverlayPage.Keyboard); }

	/** Shows what the buttons of the device do, over the menu. */
	public editButtons(device: PlayerDevice): void {
		this.buttonsDevice = device;
		this.gamepadView.open(BUTTONS_TITLES[device.icon], (device.gamepad ?? this.input.keyboardInput).remap);
		this.transitionTo(HostOverlayPage.Gamepad);
	}

	/** Closes the menu, and has the host do this. */
	public finish(action: HostMenuInput.RebootSystem | HostMenuInput.ExitGame): void {
		this.dismiss(HostOverlayOutcome.Cancel);
		this.finished = action;
	}

	public get executionMode(): HostMenuExecution {
		switch (this.page) {
			case HostOverlayPage.Closed:
			case HostOverlayPage.Keyboard: return HostMenuExecution.Live;
			case HostOverlayPage.Menu: return this.pauseMenu.rewinding ? HostMenuExecution.Rewind : HostMenuExecution.Paused;
			case HostOverlayPage.Gamepad: return HostMenuExecution.Paused;
		}
	}

	/** The menu owns host input; the on-screen keyboard still types into Studio's editor. */
	public get exclusiveInput(): boolean {
		return this.page === HostOverlayPage.Menu || this.page === HostOverlayPage.Gamepad;
	}

	/** Whether the overlay shows something to press at a place of the display. */
	public readonly coversPoint = (x: number, y: number): boolean => {
		const { pressPoint } = this;
		if (!this.exclusiveInput || !this.presenter.mapDisplayPointToViewport(x, y, pressPoint)) return false;
		return this.page === HostOverlayPage.Menu ? this.pauseMenu.covers(this.canvas, pressPoint.x, pressPoint.y)
			: this.gamepadView.targetAt(pressPoint.x, pressPoint.y) >= 0;
	};

	/** Host frontends and physical shortcuts enter the same frame-boundary transition. The menu and rewind
	 * belong to whoever plays the game; Studio's own controls have the input at other times. */
	public readonly requestToggleMenu = (): void => { if (this.input.playsGame) this.pendingRequest |= HostOverlayRequest.ToggleMenu; };
	/** Straight to playing with someone else, or away from it. */
	public readonly requestToggleOnline = (): void => { if (this.input.playsGame) this.pendingRequest |= HostOverlayRequest.ToggleOnline; };
	public readonly requestToggleKeyboard = (): void => { this.pendingRequest |= HostOverlayRequest.ToggleKeyboard; };
	public readonly requestOpenRewind = (): void => { if (this.input.playsGame) this.pendingRequest |= HostOverlayRequest.OpenRewind; };

	public readonly requestQuickSave = (): void => { this.pendingRequest |= HostOverlayRequest.QuickSave; };
	public readonly requestQuickLoad = (): void => { this.pendingRequest |= HostOverlayRequest.QuickLoad; };

	public tickInput(): HostMenuInput {
		const request = this.pendingRequest;
		this.pendingRequest = HostOverlayRequest.None;
		// Match native priority even when different players request competing pages.
		if ((request & HostOverlayRequest.OpenRewind) !== 0) {
			if (this.executionMode !== HostMenuExecution.Rewind && this.rewind.available) {
				this.transitionTo(HostOverlayPage.Menu);
				this.pauseMenu.openRewind();
			}
		} else if ((request & HostOverlayRequest.ToggleKeyboard) !== 0) {
			this.transitionTo(this.page === HostOverlayPage.Keyboard ? HostOverlayPage.Closed : HostOverlayPage.Keyboard);
		} else if ((request & HostOverlayRequest.ToggleMenu) !== 0) {
			this.transitionTo(this.page === HostOverlayPage.Closed ? HostOverlayPage.Menu : HostOverlayPage.Closed);
		} else if ((request & HostOverlayRequest.ToggleOnline) !== 0) {
			if (this.page === HostOverlayPage.Menu && this.pauseMenu.showsOnline) this.transitionTo(HostOverlayPage.Closed);
			else this.openOnline();
		} else if (request !== HostOverlayRequest.None && this.page === HostOverlayPage.Closed) {
			if ((request & HostOverlayRequest.QuickSave) !== 0) this.save(HostSaves.QUICK);
			else if (this.saves!.pictures[HostSaves.QUICK] === null) this.showNotice('NO QUICK SAVE');
			else this.load(HostSaves.QUICK);
		}
		const currentTimeMs = this.nowMs;
		this.measureFps(currentTimeMs);
		this.finished = HostMenuInput.Inactive;
		this.uiInput.update(currentTimeMs);
		switch (this.page) {
			case HostOverlayPage.Closed: break;
			case HostOverlayPage.Menu: this.pauseMenu.tickInput(this.canvas, currentTimeMs); break;
			case HostOverlayPage.Gamepad: this.tickGamepadInput(); break;
			case HostOverlayPage.Keyboard: this.keyboardInteraction.tickInput(this.uiInput); break;
		}
		this.uiInput.consume();
		if (this.finished !== HostMenuInput.Inactive) return this.finished;
		return this.exclusiveInput ? HostMenuInput.Active : HostMenuInput.Inactive;
	}

	private get nowMs(): number { return this.input.getPlayerInput(1).pollTimestampMs; }

	public save(slot: number): void {
		if (this.saves!.ready) void this.saves!.save(slot).then(saved => this.showNotice(saved ? 'SAVED' : 'NOT SAVED'));
	}
	/** The game goes on from there. */
	public load(slot: number): void {
		if (this.saves!.ready) this.goOnFrom(this.saves!.load(slot), 'LOADED');
	}
	/** Goes back to where the last load left from. */
	public undoLoad(): void {
		if (this.saves!.ready) this.goOnFrom(this.saves!.undoLoad(), 'BACK AGAIN');
	}
	private goOnFrom(loading: Promise<boolean>, notice: string): void {
		void loading.then(loaded => this.showNotice(loaded ? notice : 'NOT LOADED'));
		this.dismiss(HostOverlayOutcome.Cancel);
	}

	public showNotice(text: string): void {
		this.notice = text;
		this.noticeEndMs = this.nowMs + NOTICE_MS;
	}

	/** Counts the new pictures of the game; a paused game keeps its last count. */
	private measureFps(currentTimeMs: number): void {
		const picture = this.presenter.gameFrameSequence;
		const elapsedMs = currentTimeMs - this.fpsPeriodStartMs;
		if (picture !== this.fpsPicture) this.fpsPictures += 1;
		this.fpsPicture = picture;
		const paused = this.executionMode === HostMenuExecution.Paused;
		if (!paused && elapsedMs < FPS_PERIOD_MS) return;
		if (!paused) this.fpsText = `${Math.round(this.fpsPictures * 1000 / elapsedMs)} FPS`;
		this.fpsPictures = 0;
		this.fpsPeriodStartMs = currentTimeMs;
	}

	private tickGamepadInput(): void {
		const { uiInput: ui, gamepadView: view } = this;
		const target = ui.pointerValid ? view.targetAt(ui.pointerPosition.x, ui.pointerPosition.y) : -1;
		const clicked = ui.activatePointer(target);
		if (ui.pointerChanged && target >= 0) view.select(target);
		let stays = true;
		if (view.asksKey) {
			const usage = this.input.keyboardInput.physicalUsageJustPressed();
			if (clicked || usage === CANCEL_USAGE || ui.gamepadButtonJustPressed(BUTTON_A) || ui.gamepadButtonJustPressed(BUTTON_B)) view.goBack();
			else if (KEY_NAMES.has(usage)) view.assignKey(usage);
		} else if (ui.buttonJustPressed(BUTTON_B)) stays = view.goBack();
		else if (ui.buttonJustPressed(BUTTON_A) || clicked) stays = view.activate();
		else if (ui.buttonRepeatEdge(BUTTON_UP)) view.move(0, -1);
		else if (ui.buttonRepeatEdge(BUTTON_DOWN)) view.move(0, 1);
		else if (ui.buttonRepeatEdge(BUTTON_LEFT)) view.move(-1, 0);
		else if (ui.buttonRepeatEdge(BUTTON_RIGHT)) view.move(1, 0);
		if (!stays) this.transitionTo(HostOverlayPage.Menu);
	}

	/** Draws what is over the game now. False is nothing. */
	public queueFrameOverlayCommands(): boolean {
		const { presenter } = this;
		if (this.page === HostOverlayPage.Keyboard && this.keyboardInteraction.bitmapView !== undefined) {
			this.keyboardInteraction.bitmapView.queueRenderCommands();
			return true;
		}
		if (this.page === HostOverlayPage.Gamepad) {
			this.gamepadView.update(presenter.visibleViewportBounds, presenter.default_font,
				this.buttonsDevice.gamepad?.buttons ?? this.input.keyboardInput.physicalPadButtonsWord());
			this.publish(this.gamepadView.frame);
			return true;
		}
		const { canvas } = this, size = presenter.displayedViewportSize;
		canvas.begin(size.x, size.y, presenter.default_font, this.nowMs);
		const metered = this.drawMeters();
		if (this.page === HostOverlayPage.Menu) {
			this.pauseMenu.draw(canvas);
			if (!metered && this.pauseMenu.showsPlay) this.pauseMenu.drawLogo(canvas);
		}
		if (canvas.timeMs < this.noticeEndMs) this.drawNotice();
		if (canvas.frame.commandCount === 0) {
			presenter.hostOverlayQueue.clearHostMenuFrame();
			return false;
		}
		presenter.hostOverlayQueue.publishHostMenuFrame(canvas.frame);
		return true;
	}

	private publish({ commandCount }: Host2DCommandList): void {
		const { gamepadFrame: frame, presenter } = this;
		frame.logicalWidth = presenter.displayedViewportSize.x;
		frame.logicalHeight = presenter.displayedViewportSize.y;
		frame.commandCount = commandCount;
		presenter.hostOverlayQueue.publishHostMenuFrame(frame);
	}

	private drawNotice(): void {
		const { canvas, notice } = this, width = canvas.textWidth(notice) + 10;
		const left = (canvas.frame.logicalWidth - width) >> 1, top = this.presenter.visibleViewportBounds.top + METERS_MARGIN;
		canvas.fill(left, top, width, 13, MenuColor.Dark);
		canvas.text(notice, left + 5, top + 3, MenuColor.Ink);
	}

	/** Whether there are any. */
	private drawMeters(): boolean {
		const { canvas, presenter } = this, { left, top, right } = presenter.visibleViewportBounds;
		if (this.showFps) {
			const width = canvas.textWidth(this.fpsText) + 2 * METER_PADDING, fpsLeft = right - METERS_MARGIN - width;
			canvas.fill(fpsLeft, top + METER_PADDING, width, 15, COLOR_METER);
			canvas.text(this.fpsText, fpsLeft + METER_PADDING, top + 2 * METER_PADDING, MenuColor.Gold);
		}
		if (presenter.show_resource_usage_gizmo) {
			const { frameScheduler, machine } = this.runtime, { heapAllocator } = machine.cpu;
			canvas.fill(left + METER_PADDING, top + METER_PADDING, USAGE_WIDTH, USAGE_HEIGHT, COLOR_METER);
			this.drawUsage(0, left + METERS_MARGIN, top + METERS_MARGIN + 1, frameScheduler.lastTickCpuUsedCycles, frameScheduler.lastTickCpuBudgetGranted);
			this.drawUsage(1, left + METERS_MARGIN, top + METERS_MARGIN + 1 + USAGE_ROW_HEIGHT,
				heapAllocator.floorAddress() - RAM_BASE + RUNTIME_MANAGEMENT_SIZE + heapAllocator.occupiedBytes(), machine.memory.ramByteCount());
		}
		return this.showFps || presenter.show_resource_usage_gizmo;
	}

	private drawUsage(index: number, left: number, top: number, used: number, total: number): void {
		const { canvas } = this, percent = used === 0 ? 0 : Math.min(100, Math.ceil(used * 100 / total));
		if (percent !== this.usagePercents[index]) {
			this.usagePercents[index] = percent;
			this.usageTexts[index] = `${percent}%`;
		}
		const barLeft = left + USAGE_LABEL_WIDTH;
		canvas.text(USAGE_LABELS[index], left, top, COLOR_USAGE_BAR);
		canvas.fill(barLeft, top, USAGE_BAR_WIDTH, USAGE_BAR_HEIGHT, COLOR_USAGE_BAR);
		canvas.fill(barLeft, top, Math.trunc(USAGE_BAR_WIDTH * percent / 100), USAGE_BAR_HEIGHT, usageColor(percent));
		canvas.text(this.usageTexts[index], barLeft + USAGE_BAR_WIDTH + 1, top, MenuColor.Ink);
	}

	/** What the player does in the overlay ends, and the game has the input again. */
	public dismiss(outcome = HostOverlayOutcome.Retain): void {
		this.transitionTo(HostOverlayPage.Closed, outcome);
	}

	/** Every page starts without the buttons that are still down from the one before it. */
	private transitionTo(next: HostOverlayPage, outcome = HostOverlayOutcome.Cancel): void {
		switch (this.page) {
			case HostOverlayPage.Keyboard:
				this.keyboardInteraction.close();
				break;
			case HostOverlayPage.Menu:
				if (!this.pauseMenu.rewinding) break;
				if (outcome === HostOverlayOutcome.Accept) this.rewind.resumeHere();
				else if (outcome === HostOverlayOutcome.Cancel) this.rewind.returnToPresent();
				else if (outcome === HostOverlayOutcome.Retain && this.rewind.active) this.rewind.pauseSeek();
				break;
			case HostOverlayPage.Closed:
			case HostOverlayPage.Gamepad:
				break;
		}
		this.page = next;
		const sources = next === HostOverlayPage.Closed ? HostUiInputSource.None
			: next === HostOverlayPage.Keyboard ? HostUiInputSource.Gamepad | HostUiInputSource.LeftStick
				// The physical keyboard types in Studio's editor, but over a game it works the on-screen keyboard.
				| (this.input.playsGame ? HostUiInputSource.Keyboard : HostUiInputSource.None)
				| (this.keyboardInteraction.bitmapView !== undefined ? HostUiInputSource.Pointer : HostUiInputSource.None)
				: HostUiInputSource.Gamepad | HostUiInputSource.LeftStick | HostUiInputSource.Keyboard | HostUiInputSource.Pointer;
		this.input.getGlobalShortcutRegistry().cancelControlShortcutGestures();
		this.uiInput.reset(sources, next === HostOverlayPage.Keyboard ? ON_SCREEN_KEYBOARD_BUTTONS : MENU_KEYBOARD_BUTTONS);
		this.input.setForegroundInput(this.uiInput, this.exclusiveInput);
		this.input.getGlobalShortcutRegistry().setGamepadControlShortcutMask(
			next === HostOverlayPage.Keyboard ? KEYBOARD_HOST_SHORTCUT_MASK : null,
		);
		switch (next) {
			case HostOverlayPage.Closed:
				this.pauseMenu.reset();
				break;
			case HostOverlayPage.Keyboard:
				this.pauseMenu.reset();
				this.keyboardInteraction.open();
				break;
			case HostOverlayPage.Menu:
			case HostOverlayPage.Gamepad:
				break;
		}
	}
}
