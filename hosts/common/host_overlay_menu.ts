import { HostPauseReason, type HostExecutionControl } from './execution_control';
import { RectRenderKind, type GlyphRenderSubmission, type RectRenderSubmission } from 'bmsx-machine/render/shared/submissions';
import { LAYER_2D_IDE } from 'bmsx-machine/render/shared/layers';
import { Host2DKind, type Host2DCommandList, type Host2DRef } from 'bmsx-machine/render/host_overlay/commands';
import { Input } from './input/manager';
import { HostUiInput, HostUiInputSource } from './input/ui';
import { InputControllerGamepadAxis, InputControllerGamepadButtonBit } from 'bmsx-machine/machine/devices/input/contracts';
import { GamepadViewTarget, HostGamepadView } from './gamepad_view';
import {
	ControlSource,
	HOST_MENU_BUTTON,
	HOST_MENU_KEY_CODE,
	HOST_ON_SCREEN_KEYBOARD_BUTTON,
	HOST_MENU_HOLD_MS,
} from './input/shortcuts';
import { Font } from 'bmsx-machine/render/shared/bmsx_font';
import { clamp } from 'bmsx-common/clamp';
import { FIX16_ONE } from 'bmsx-machine/machine/common/numeric';
import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import type { HostRewind } from './rewind';
import { HostRewindTimeline, TimelineAction } from './rewind_timeline';
import { ConfirmChoice, HostConfirmDialog } from './confirm_dialog';
import type { DeviceQuantizeMode } from 'bmsx-machine/render/post/device_quantize/mode';
import type { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import type { HostOverlayFrame } from 'bmsx-machine/render/host_overlay/overlay_queue';
import { RAM_BASE, RUNTIME_MANAGEMENT_SIZE } from 'bmsx-spec/bmsx/memory_map';
import { HostKeyboardInteraction } from './input/host_keyboard_interaction';
import {
	create_rect_bounds,
	point_in_rect,
	write_rect_bounds,
	type RectBounds,
} from 'bmsx-common/rect';

type HostMenuValue = {
	readonly label: string;
};

export type HostMenuValueOption = {
	readonly kind: 'value';
	readonly label: string;
	readonly values: readonly HostMenuValue[];
	/** The switch this option is a part of: it has no effect while that is off, but can still be set. */
	readonly master?: HostMenuValueOption;
	getIndex(): number;
	setIndex(index: number): void;
};

export const enum HostMenuInput {
	Inactive,
	Active,
	RebootCart,
	ExitGame,
}

export const enum HostMenuExecution {
	Live,
	Paused,
	Rewind,
}

type HostMenuActionOption = {
	readonly kind: 'action';
	readonly label: string;
	readonly action: HostMenuInput.RebootCart | HostMenuInput.ExitGame;
	readonly question: string;
	readonly acceptText: string;
};

/** Opens the buttons of one player's gamepads. */
type HostMenuPlayerOption = {
	readonly kind: 'player';
	readonly label: string;
	readonly playerIndex: number;
};

type HostMenuPageOption = {
	readonly kind: 'page';
	readonly label: string;
	readonly page: HostMenuPage;
};

type HostMenuCommandOption = {
	readonly kind: 'continue' | 'keyboard' | 'rewind' | 'back';
	readonly label: string;
};

/**
 * Up and down choose a row, left and right change its value, A does what it says and B leaves a page.
 * CONTINUE, or the shortcut that opened the menu, goes back to the game.
 */
type HostMenuOption =
	| HostMenuValueOption
	| HostMenuPlayerOption
	| HostMenuActionOption
	| HostMenuPageOption
	| HostMenuCommandOption;

type HostMenuPage = {
	readonly title: string;
	readonly options: readonly HostMenuOption[];
	/** Where BACK and B lead. */
	readonly parent: HostMenuPage | null;
	selected: number;
};

/** Options that only one frontend has, for the page they belong to. */
export type HostMenuFrontendOptions = {
	readonly display: readonly HostMenuValueOption[];
	readonly controls: readonly HostMenuValueOption[];
};

type HostMenuButton = InputControllerGamepadButtonBit;

const BUTTON_UP: HostMenuButton = InputControllerGamepadButtonBit.Up;
const BUTTON_DOWN: HostMenuButton = InputControllerGamepadButtonBit.Down;
const BUTTON_LEFT: HostMenuButton = InputControllerGamepadButtonBit.Left;
const BUTTON_RIGHT: HostMenuButton = InputControllerGamepadButtonBit.Right;
const BUTTON_A = InputControllerGamepadButtonBit.A;
const BUTTON_B = InputControllerGamepadButtonBit.B;
const BUTTON_X = InputControllerGamepadButtonBit.X;
const BUTTON_LEFT_BUMPER: HostMenuButton = InputControllerGamepadButtonBit.LeftBumper;
const BUTTON_RIGHT_BUMPER: HostMenuButton = InputControllerGamepadButtonBit.RightBumper;
const KEYBOARD_HOST_SHORTCUT_MASK = (1 << InputControllerGamepadButtonBit.X) | (1 << InputControllerGamepadButtonBit.Start);
const MENU_KEYBOARD_BUTTONS = (1 << BUTTON_UP) | (1 << BUTTON_DOWN) | (1 << BUTTON_LEFT) | (1 << BUTTON_RIGHT)
	| (1 << BUTTON_A) | (1 << BUTTON_B) | (1 << BUTTON_X) | (1 << BUTTON_LEFT_BUMPER) | (1 << BUTTON_RIGHT_BUMPER);

const ON_SCREEN_KEYBOARD_BUTTONS = (1 << BUTTON_UP) | (1 << BUTTON_DOWN) | (1 << BUTTON_LEFT) | (1 << BUTTON_RIGHT) | (1 << BUTTON_A);

const MENU_SOURCES = HostUiInputSource.Gamepad | HostUiInputSource.LeftStick | HostUiInputSource.Keyboard | HostUiInputSource.Pointer;
const STICK_BUTTONS = (1 << InputControllerGamepadButtonBit.LeftStick) | (1 << InputControllerGamepadButtonBit.RightStick);

const TITLE_TEXT = 'BMSX';
const PART_INDENT = '  ';
const FPS_PREFIX = 'HOST: ';
const USAGE_BAR_COUNT = 3;
const USAGE_LABEL_WIDTH = 28;
const USAGE_BAR_WIDTH = 54;
const USAGE_BAR_HEIGHT = 5;
const USAGE_X = 8;
const USAGE_BAR_X = USAGE_X + USAGE_LABEL_WIDTH;
const USAGE_Y = 8;
const USAGE_Z = 9000;
const USAGE_PANEL_WIDTH = 112;
const USAGE_PANEL_HEIGHT = 32;
const USAGE_ROW_HEIGHT = 10;
const USAGE_LABELS = ['CPU', 'RAM', 'VRAM'] as const;
const USAGE_LOW_PERCENT_TENTHS_LIMIT = 100;
const USAGE_PERCENT_TENTHS_FLAG = 1000000;
const FPS_TEXT_TENTHS_INVALID = -1;
const HOST_MENU_COMMAND_CAPACITY = 128;

const TOGGLE_VALUES: readonly HostMenuValue[] = [{ label: 'OFF' }, { label: 'ON' }];
const DEVICE_QUANTIZE_VALUES: readonly HostMenuValue[] = [
	{ label: 'FULL' },
	{ label: 'RGB565' },
	{ label: 'MSX10 3:4:3' },
];
const PLAYER_VALUES: readonly HostMenuValue[] = Array.from({ length: Input.PLAYERS_MAX }, (_, index) => ({ label: `PLAYER ${index + 1}` }));
const PLAYER_OPTIONS: readonly HostMenuPlayerOption[] = PLAYER_VALUES.map(({ label }, index) => (
	{ kind: 'player', label: `${label} BUTTONS`, playerIndex: index + 1 }));
const BACK_OPTION: HostMenuCommandOption = { kind: 'back', label: 'BACK' };

const COLOR_PANEL = 0xcc070707;
const COLOR_HIGHLIGHT = 0xdb1e3f60;
const COLOR_TEXT = 0xffefefef;
const COLOR_DIM = 0xffb2b2b2;
const COLOR_OFF = 0xff6c6c6c;
const COLOR_TITLE = 0xff5bc6ff;
const COLOR_USAGE_PANEL = 0xff000000;
const COLOR_USAGE_TEXT = 0xffffffff;
const COLOR_USAGE_DIM = 0xffd0d0d0;
const COLOR_USAGE_OK = 0xff04d413;
const COLOR_USAGE_WARN = 0xffe2d204;
const COLOR_USAGE_DANGER = 0xffff5134;

const enum HostOverlayPage {
	Closed,
	Options,
	Gamepad,
	Keyboard,
	Rewind,
}

const enum HostOverlayRequest { None = 0, ToggleMenu = 1, ToggleKeyboard = 2, OpenRewind = 4 }

export const enum HostOverlayOutcome { Cancel, Accept, Discard, Retain }

function boolIndex(value: boolean): number {
	return value ? 1 : 0;
}

function boolFromIndex(index: number): boolean {
	return index !== 0;
}

function usageColor(ratio: number): number {
	if (ratio >= 0.9) return COLOR_USAGE_DANGER;
	if (ratio >= 0.7) return COLOR_USAGE_WARN;
	return COLOR_USAGE_OK;
}

function usageFillWidth(used: number, total: number): number {
	let fillWidth = (USAGE_BAR_WIDTH * used / total) | 0;
	if (used > 0 && fillWidth === 0) {
		fillWidth = 1;
	}
	if (fillWidth > USAGE_BAR_WIDTH) {
		fillWidth = USAGE_BAR_WIDTH;
	}
	return fillWidth;
}

function usagePercentCode(used: number, total: number): number {
	if (used === 0) {
		return 0;
	}
	let tenths = ((used * 1000 / total) + 0.5) | 0;
	if (tenths < USAGE_LOW_PERCENT_TENTHS_LIMIT) {
		if (tenths === 0) {
			tenths = 1;
		}
		return USAGE_PERCENT_TENTHS_FLAG + tenths;
	}
	return ((used * 100 / total) + 0.5) | 0;
}

function usagePercentCodeText(code: number): string {
	if (code >= USAGE_PERCENT_TENTHS_FLAG) {
		const tenths = code - USAGE_PERCENT_TENTHS_FLAG;
		const whole = (tenths / 10) | 0;
		return `${whole}.${tenths - whole * 10}%`;
	}
	return `${code}%`;
}

export class HostOverlayMenu {
	private readonly presenter: VideoPresenter;
	private page = HostOverlayPage.Closed;
	private readonly uiInput: HostUiInput;
	private readonly optionHitRect = create_rect_bounds();
	private optionLineHeight = 0;
	private optionFirstRow = 0;
	private optionVisibleRows = 0;
	private layoutFont: GlyphRenderSubmission['font'] = null;
	private optionTextWidth = 0;
	private titleTextWidth = 0;
	private dirtyText = true;
	private readonly lineText: string[] = [];
	private readonly panelRect: RectRenderSubmission = { kind: RectRenderKind.Fill, area: { left: 0, top: 0, right: 1, bottom: 1, z: 920 }, color: COLOR_PANEL, layer: LAYER_2D_IDE };
	private readonly highlightRect: RectRenderSubmission = { kind: RectRenderKind.Fill, area: { left: 0, top: 0, right: 1, bottom: 1, z: 921 }, color: COLOR_HIGHLIGHT, layer: LAYER_2D_IDE };
	private readonly titleGlyphs: GlyphRenderSubmission = { x: 0, y: 0, z: 922, items: TITLE_TEXT, item_start: 0, item_end: TITLE_TEXT.length, font: null, color: COLOR_TITLE, has_background_color: false, background_color: 0xff000000, layer: LAYER_2D_IDE };
	private readonly fpsGlyphs: GlyphRenderSubmission = { x: 0, y: 0, z: 922, items: '', item_start: 0, item_end: 0, font: null, color: COLOR_TITLE, has_background_color: false, background_color: 0xff000000, layer: LAYER_2D_IDE };
	private readonly usagePanelRect: RectRenderSubmission = { kind: RectRenderKind.Fill, area: { left: USAGE_X - 4, top: USAGE_Y - 4, right: USAGE_X - 4 + USAGE_PANEL_WIDTH, bottom: USAGE_Y - 4 + USAGE_PANEL_HEIGHT, z: USAGE_Z }, color: COLOR_USAGE_PANEL, layer: LAYER_2D_IDE };
	private readonly usageBarBackgrounds: RectRenderSubmission[] = new Array(USAGE_BAR_COUNT);
	private readonly usageBarFills: RectRenderSubmission[] = new Array(USAGE_BAR_COUNT);
	private readonly usageLabels: GlyphRenderSubmission[] = new Array(USAGE_BAR_COUNT);
	private readonly usagePercents: GlyphRenderSubmission[] = new Array(USAGE_BAR_COUNT);
	private readonly usagePercentCode: number[] = new Array(USAGE_BAR_COUNT);
	private usageOriginLeft = -1;
	private usageOriginTop = -1;
	private readonly optionGlyphs: GlyphRenderSubmission[] = [];
	private readonly commandKinds = new Array<Host2DKind>(HOST_MENU_COMMAND_CAPACITY);
	private readonly commandRefs = new Array<Host2DRef>(HOST_MENU_COMMAND_CAPACITY);
	private readonly renderFrame: HostOverlayFrame = {
		logicalWidth: 0, logicalHeight: 0,
		commandKinds: this.commandKinds,
		commandRefs: this.commandRefs,
		commandCount: 0,
	};
	private commandCount = 0;
	private fpsTextTenths = FPS_TEXT_TENTHS_INVALID;
	private fpsTextWidth = 0;
	private showFps = false;
	private playerDeviceRevision = -1;
	private pendingRequest = HostOverlayRequest.None;
	private remapPlayerIndex = 1;
	/** The action that the dialog asks about, and Inactive while it is closed. */
	private askedAction = HostMenuInput.Inactive;
	private readonly confirmDialog = new HostConfirmDialog();
	private readonly crtFilterOption: HostMenuValueOption = {
		kind: 'value',
		label: 'FILTER',
		values: TOGGLE_VALUES,
		getIndex: () => boolIndex(this.presenter.crt_postprocessing_enabled),
		setIndex: index => { this.presenter.crt_postprocessing_enabled = boolFromIndex(index); },
	};
	private readonly crtOptions: readonly HostMenuOption[] = [
		this.crtFilterOption,
		{
			kind: 'value',
			label: 'NOISE',
			values: TOGGLE_VALUES,
			master: this.crtFilterOption,
			getIndex: () => boolIndex(this.presenter.enable_noise),
			setIndex: index => { this.presenter.enable_noise = boolFromIndex(index); },
		},
		{
			kind: 'value',
			label: 'COLOR BLEED',
			values: TOGGLE_VALUES,
			master: this.crtFilterOption,
			getIndex: () => boolIndex(this.presenter.enable_colorbleed),
			setIndex: index => { this.presenter.enable_colorbleed = boolFromIndex(index); },
		},
		{
			kind: 'value',
			label: 'SCANLINES',
			values: TOGGLE_VALUES,
			master: this.crtFilterOption,
			getIndex: () => boolIndex(this.presenter.enable_scanlines),
			setIndex: index => { this.presenter.enable_scanlines = boolFromIndex(index); },
		},
		{
			kind: 'value',
			label: 'BLUR',
			values: TOGGLE_VALUES,
			master: this.crtFilterOption,
			getIndex: () => boolIndex(this.presenter.enable_blur),
			setIndex: index => { this.presenter.enable_blur = boolFromIndex(index); },
		},
		{
			kind: 'value',
			label: 'GLOW',
			values: TOGGLE_VALUES,
			master: this.crtFilterOption,
			getIndex: () => boolIndex(this.presenter.enable_glow),
			setIndex: index => { this.presenter.enable_glow = boolFromIndex(index); },
		},
		{
			kind: 'value',
			label: 'FRINGING',
			values: TOGGLE_VALUES,
			master: this.crtFilterOption,
			getIndex: () => boolIndex(this.presenter.enable_fringing),
			setIndex: index => { this.presenter.enable_fringing = boolFromIndex(index); },
		},
		{
			kind: 'value',
			label: 'APERTURE',
			values: TOGGLE_VALUES,
			master: this.crtFilterOption,
			getIndex: () => boolIndex(this.presenter.enable_aperture),
			setIndex: index => { this.presenter.enable_aperture = boolFromIndex(index); },
		},
		BACK_OPTION,
	];
	private readonly quantizeOption: HostMenuValueOption = {
		kind: 'value',
		label: 'COLORS',
		values: DEVICE_QUANTIZE_VALUES,
		getIndex: () => this.presenter.deviceQuantizeMode,
		setIndex: index => { this.presenter.deviceQuantizeMode = index as DeviceQuantizeMode; },
	};
	private readonly fpsOption: HostMenuValueOption = {
		kind: 'value',
		label: 'SHOW FPS',
		values: TOGGLE_VALUES,
		getIndex: () => boolIndex(this.showFps),
		setIndex: index => { this.showFps = boolFromIndex(index); },
	};
	private readonly usageOption: HostMenuValueOption = {
		kind: 'value',
		label: 'SHOW USAGE',
		values: TOGGLE_VALUES,
		getIndex: () => boolIndex(this.presenter.show_resource_usage_gizmo),
		setIndex: index => { this.presenter.show_resource_usage_gizmo = boolFromIndex(index); },
	};
	private readonly rootPage: HostMenuPage;
	private readonly controlsPage: HostMenuPage;
	private readonly controlsOptions: HostMenuOption[] = [];
	private menuPage: HostMenuPage;
	private readonly timeline = new HostRewindTimeline();
	private readonly gamepadView = new HostGamepadView();
	private readonly timelineFont = new Font({ variant: 'tiny' });

	public constructor(
		presenter: VideoPresenter,
		private readonly runtime: Runtime,
		private readonly input: Input,
		private readonly rewind: HostRewind,
		private readonly execution: HostExecutionControl,
		private readonly keyboardInteraction: HostKeyboardInteraction,
		private readonly frontendOptions: HostMenuFrontendOptions = { display: [], controls: [] },
	) {
		this.presenter = presenter;
		this.uiInput = new HostUiInput(input, presenter);
		const rootOptions: HostMenuOption[] = [];
		const displayOptions: HostMenuOption[] = [];
		this.rootPage = { title: TITLE_TEXT, options: rootOptions, parent: null, selected: 0 };
		const displayPage: HostMenuPage = { title: 'DISPLAY', options: displayOptions, parent: this.rootPage, selected: 0 };
		const crtPage: HostMenuPage = { title: 'CRT FILTER', options: this.crtOptions, parent: displayPage, selected: 0 };
		this.controlsPage = { title: 'CONTROLS', options: this.controlsOptions, parent: this.rootPage, selected: 0 };
		displayOptions.push(
			...frontendOptions.display,
			{ kind: 'page', label: crtPage.title, page: crtPage },
			this.quantizeOption,
			this.fpsOption,
			this.usageOption,
			BACK_OPTION,
		);
		rootOptions.push(
			{ kind: 'continue', label: 'CONTINUE' },
			{ kind: 'rewind', label: 'REWIND' },
			{ kind: 'keyboard', label: 'ON-SCREEN KEYBOARD' },
			{ kind: 'page', label: this.controlsPage.title, page: this.controlsPage },
			{ kind: 'page', label: displayPage.title, page: displayPage },
			{ kind: 'action', label: 'REBOOT CART', action: HostMenuInput.RebootCart, question: 'REBOOT THE CART?', acceptText: 'REBOOT' },
			{ kind: 'action', label: 'EXIT GAME', action: HostMenuInput.ExitGame, question: 'EXIT THE GAME?', acceptText: 'EXIT' },
		);
		this.menuPage = this.rootPage;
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
		for (let index = 0; index < USAGE_BAR_COUNT; index += 1) {
			const rowY = USAGE_Y + index * USAGE_ROW_HEIGHT;
			const label = USAGE_LABELS[index];
			this.usageBarBackgrounds[index] = { kind: RectRenderKind.Fill, area: { left: USAGE_BAR_X, top: rowY + 1, right: USAGE_BAR_X + USAGE_BAR_WIDTH, bottom: rowY + 1 + USAGE_BAR_HEIGHT, z: USAGE_Z + 1 }, color: COLOR_USAGE_DIM, layer: LAYER_2D_IDE };
			this.usageBarFills[index] = { kind: RectRenderKind.Fill, area: { left: USAGE_BAR_X, top: rowY + 1, right: USAGE_BAR_X, bottom: rowY + 1 + USAGE_BAR_HEIGHT, z: USAGE_Z + 2 }, color: COLOR_USAGE_OK, layer: LAYER_2D_IDE };
			this.usageLabels[index] = { x: USAGE_X, y: rowY + 1, z: USAGE_Z + 3, items: label, item_start: 0, item_end: label.length, font: null, color: COLOR_USAGE_DIM, has_background_color: false, background_color: 0xff000000, layer: LAYER_2D_IDE };
			this.usagePercents[index] = { x: USAGE_BAR_X + USAGE_BAR_WIDTH + 1, y: rowY + 1, z: USAGE_Z + 3, items: '', item_start: 0, item_end: 0, font: null, color: COLOR_USAGE_TEXT, has_background_color: false, background_color: 0xff000000, layer: LAYER_2D_IDE };
			this.usagePercentCode[index] = -1;
		}
	}

	public get executionMode(): HostMenuExecution {
		return this.page === HostOverlayPage.Options || this.page === HostOverlayPage.Gamepad ? HostMenuExecution.Paused
			: this.page === HostOverlayPage.Rewind ? HostMenuExecution.Rewind : HostMenuExecution.Live;
	}

	/** Options and rewind own host input; the on-screen keyboard still types into Studio's editor. */
	public get exclusiveInput(): boolean {
		return this.page !== HostOverlayPage.Closed && this.page !== HostOverlayPage.Keyboard;
	}

	/** Host frontends and physical shortcuts enter the same frame-boundary transition. The menu and rewind
	 * belong to whoever plays the game; Studio's own controls have the input at other times. */
	public readonly requestToggleMenu = (): void => { if (this.input.playsGame) this.pendingRequest |= HostOverlayRequest.ToggleMenu; };
	public readonly requestToggleKeyboard = (): void => { this.pendingRequest |= HostOverlayRequest.ToggleKeyboard; };
	public readonly requestOpenRewind = (): void => { if (this.input.playsGame) this.pendingRequest |= HostOverlayRequest.OpenRewind; };

	public tickInput(): HostMenuInput {
		const request = this.pendingRequest;
		this.pendingRequest = HostOverlayRequest.None;
		// Match native priority even when different players request competing pages.
		if ((request & HostOverlayRequest.OpenRewind) !== 0) {
			if (this.page !== HostOverlayPage.Rewind && this.rewind.available) {
				this.transitionTo(HostOverlayPage.Rewind);
			}
		} else if ((request & HostOverlayRequest.ToggleKeyboard) !== 0) {
			this.transitionTo(this.page === HostOverlayPage.Keyboard ? HostOverlayPage.Closed : HostOverlayPage.Keyboard);
		} else if ((request & HostOverlayRequest.ToggleMenu) !== 0) {
			this.transitionTo(this.page === HostOverlayPage.Closed ? HostOverlayPage.Options : HostOverlayPage.Closed);
		}
		const currentTimeMs = this.input.getPlayerInput(1).pollTimestampMs;
		this.uiInput.update(currentTimeMs);
		const result = this.handleInput();
		this.uiInput.consume();
		return result;
	}

	private handleInput(): HostMenuInput {
		if (this.page === HostOverlayPage.Closed) {
			return HostMenuInput.Inactive;
		}
		if (this.page === HostOverlayPage.Keyboard) {
			this.keyboardInteraction.tickInput(this.uiInput);
			return HostMenuInput.Inactive;
		}
		if (this.page === HostOverlayPage.Rewind) {
			return this.tickTimelineInput();
		}
		if (this.page === HostOverlayPage.Gamepad) return this.tickGamepadInput();
		if (this.askedAction !== HostMenuInput.Inactive) return this.tickConfirmInput();
		if (this.playerDeviceRevision !== this.input.playerDeviceRevision) this.rebuildControls();
		const pointerActivated = this.tickPointerInput();
		if (this.uiInput.buttonJustPressed(BUTTON_B)) {
			const { parent } = this.menuPage;
			if (parent !== null) this.showPage(parent);
			return HostMenuInput.Active;
		}
		if (pointerActivated) {
			return this.activateSelected();
		}
		const page = this.menuPage;
		if (this.uiInput.buttonRepeatEdge(BUTTON_UP)) {
			this.select((page.selected + page.options.length - 1) % page.options.length);
		}
		if (this.uiInput.buttonRepeatEdge(BUTTON_DOWN)) {
			this.select((page.selected + 1) % page.options.length);
		}
		// A change is one press: a held direction must not run through the values.
		if (this.uiInput.buttonJustPressed(BUTTON_LEFT)) {
			this.changeSelected(-1);
		}
		if (this.uiInput.buttonJustPressed(BUTTON_RIGHT)) {
			this.changeSelected(1);
		}
		return this.uiInput.buttonJustPressed(BUTTON_A)
			? this.activateSelected()
			: HostMenuInput.Active;
	}

	private select(index: number): void {
		this.menuPage.selected = index;
		this.dirtyText = true;
	}

	/** While the dialog asks, the menu under it gets no input. */
	private tickConfirmInput(): HostMenuInput {
		const pointerTarget = this.uiInput.pointerValid
			? this.confirmDialog.selectAt(this.uiInput.pointerPosition.x, this.uiInput.pointerPosition.y) : ConfirmChoice.None;
		const pointerChoice = this.uiInput.activatePointer(pointerTarget) ? pointerTarget : ConfirmChoice.None;
		this.confirmDialog.hoveredChoice = pointerTarget;
		if (this.uiInput.buttonJustPressed(BUTTON_B) || pointerChoice === ConfirmChoice.Cancel) {
			this.askedAction = HostMenuInput.Inactive;
		} else if (this.uiInput.buttonJustPressed(BUTTON_A) || pointerChoice === ConfirmChoice.Accept) {
			const action = this.askedAction;
			this.transitionTo(HostOverlayPage.Closed);
			return action;
		}
		return HostMenuInput.Active;
	}

	/** A button on the picture changes places with the next one that is pressed; the two sticks with each other. */
	private tickGamepadInput(): HostMenuInput {
		const { uiInput: ui, gamepadView: view } = this;
		const remap = this.input.gamepadPortRemaps[this.remapPlayerIndex - 1];
		if (view.waiting) {
			const pressed = ui.gamepadButtonsJustPressed() & ~STICK_BUTTONS;
			// The same button again, going back on the keyboard or a pointer press leave it as it was.
			if (pressed !== 0) remap.exchange(view.selected, 31 - Math.clz32(pressed & -pressed));
			if (pressed !== 0 || ui.keyboardButtonJustPressed(BUTTON_B) || ui.pointerJustPressed) this.waitForGamepadButton(false);
			return HostMenuInput.Active;
		}
		const target = ui.pointerValid ? view.targetAt(ui.pointerPosition.x, ui.pointerPosition.y) : GamepadViewTarget.None;
		const clicked = ui.activatePointer(target) ? target : GamepadViewTarget.None;
		const pointsAtButton = target !== GamepadViewTarget.None && target < GamepadViewTarget.Reset;
		view.hovered = target;
		if (ui.pointerChanged && pointsAtButton) view.selected = target;
		if (ui.buttonJustPressed(BUTTON_B) || clicked === GamepadViewTarget.Back) {
			this.transitionTo(HostOverlayPage.Options);
		} else if (ui.buttonJustPressed(BUTTON_X) || clicked === GamepadViewTarget.Reset) {
			remap.reset();
		} else if (ui.buttonJustPressed(BUTTON_A) || clicked !== GamepadViewTarget.None) {
			if ((STICK_BUTTONS & (1 << view.selected)) !== 0) remap.exchange(InputControllerGamepadButtonBit.LeftStick, InputControllerGamepadButtonBit.RightStick);
			else this.waitForGamepadButton(true);
		} else if (ui.buttonRepeatEdge(BUTTON_UP)) view.move(0, -1);
		else if (ui.buttonRepeatEdge(BUTTON_DOWN)) view.move(0, 1);
		else if (ui.buttonRepeatEdge(BUTTON_LEFT)) view.move(-1, 0);
		else if (ui.buttonRepeatEdge(BUTTON_RIGHT)) view.move(1, 0);
		return HostMenuInput.Active;
	}

	/** The left stick works the menu as the d-pad does, but is not a press of it. */
	private waitForGamepadButton(waiting: boolean): void {
		this.gamepadView.wait(waiting);
		this.uiInput.reset(waiting ? MENU_SOURCES & ~HostUiInputSource.LeftStick : MENU_SOURCES, MENU_KEYBOARD_BUTTONS);
	}

	/** What is down on the gamepads of the player, with a stick that is pushed away. */
	private heldGamepadButtons(): number {
		const gamepad = this.input.getPlayerInput(this.remapPlayerIndex).inputHandlers.gamepad;
		const pushed = (axis: InputControllerGamepadAxis) => Math.abs(gamepad.physicalGamepadAxisWord(axis) | 0) >= FIX16_ONE / 2;
		let held = gamepad.physicalGamepadButtonsWord();
		if (pushed(InputControllerGamepadAxis.LeftX) || pushed(InputControllerGamepadAxis.LeftY)) held |= 1 << InputControllerGamepadButtonBit.LeftStick;
		if (pushed(InputControllerGamepadAxis.RightX) || pushed(InputControllerGamepadAxis.RightY)) held |= 1 << InputControllerGamepadButtonBit.RightStick;
		return held;
	}

	/** The selection stays on the same row when devices come or go. */
	private rebuildControls(): void {
		this.playerDeviceRevision = this.input.playerDeviceRevision;
		const { controlsPage: page, controlsOptions: options } = this;
		const selected = options[page.selected]?.label;
		options.length = 0;
		for (const device of this.input.playerDevices) {
			options.push({
				kind: 'value',
				label: device.label,
				values: PLAYER_VALUES,
				getIndex: () => device.playerIndex - 1,
				setIndex: index => this.input.movePlayerDevice(device, index + 1),
			});
		}
		options.push(...this.frontendOptions.controls,
			...PLAYER_OPTIONS.filter(({ playerIndex }) => this.input.getPlayerInput(playerIndex).inputHandlers.gamepad.connected), BACK_OPTION);
		page.selected = Math.max(0, options.findIndex(option => option.label === selected));
		this.dirtyText = true;
	}

	private tickTimelineInput(): HostMenuInput {
		const pointerTarget = this.uiInput.pointerValid
			? this.timeline.selectAt(this.uiInput.pointerPosition.x, this.uiInput.pointerPosition.y) : TimelineAction.None;
		const pointerAction = this.uiInput.activatePointer(pointerTarget) ? pointerTarget : TimelineAction.None;
		this.timeline.state.hoveredAction = this.uiInput.pointerCapturedBy(TimelineAction.Seek) ? TimelineAction.Seek : pointerTarget;
		let result = HostMenuInput.Active;
		if (this.uiInput.buttonJustPressed(BUTTON_B)) {
			this.transitionTo(HostOverlayPage.Options);
		} else if (this.uiInput.buttonJustPressed(BUTTON_A) || pointerAction === TimelineAction.Resume) {
			this.transitionTo(HostOverlayPage.Closed, HostOverlayOutcome.Accept);
			result = HostMenuInput.Inactive;
		} else if (this.uiInput.buttonJustPressed(BUTTON_X) || pointerAction === TimelineAction.Playback) {
			if (!this.rewind.playing) this.execution.setPauseReason(HostPauseReason.Requested, false);
			this.rewind.togglePlayback();
		} else if (pointerAction === TimelineAction.Seek || this.uiInput.pointerChanged && this.uiInput.pointerCapturedBy(TimelineAction.Seek)) {
			this.rewind.seekTo(this.timeline.cyclesAt(this.uiInput.pointerPosition.x));
		} else {
			const leftBumper = this.uiInput.buttonRepeatEdge(BUTTON_LEFT_BUMPER);
			const rightBumper = this.uiInput.buttonRepeatEdge(BUTTON_RIGHT_BUMPER);
			const left = this.uiInput.buttonRepeatEdge(BUTTON_LEFT);
			const right = this.uiInput.buttonRepeatEdge(BUTTON_RIGHT);
			if (leftBumper !== rightBumper && !this.rewind.seeking && !this.rewind.playing) {
				const direction = leftBumper ? -1 : 1;
				if (this.rewind.frameStepCycles(direction) !== this.rewind.positionCycles) this.rewind.stepFrame(direction);
			} else if (left !== right) {
				const history = this.runtime.history;
				this.rewind.seekTo(clamp(this.rewind.positionCycles + (left ? -1 : 1) * this.runtime.timing.cpuHz,
					history.earliestCycles, history.latestCycles));
			}
		}

		return result;
	}

	private clearRenderCommands(): void {
		this.commandCount = 0;
		this.presenter.hostOverlayQueue.clearHostMenuFrame();
	}

	private publishRenderCommands({ commandKinds, commandRefs, commandCount }: Host2DCommandList): void {
		this.renderFrame.logicalWidth = this.presenter.displayedViewportSize.x;
		this.renderFrame.logicalHeight = this.presenter.displayedViewportSize.y;
		this.renderFrame.commandKinds = commandKinds;
		this.renderFrame.commandRefs = commandRefs;
		this.renderFrame.commandCount = commandCount;
		this.presenter.hostOverlayQueue.publishHostMenuFrame(this.renderFrame);
	}

	private queueCommand(kind: Host2DKind, ref: Host2DRef): void {
		if (this.commandCount === HOST_MENU_COMMAND_CAPACITY) {
			throw new Error('[HostOverlayMenu] Command buffer capacity exhausted.');
		}
		this.commandKinds[this.commandCount] = kind;
		this.commandRefs[this.commandCount] = ref;
		this.commandCount += 1;
	}

	public queueRenderCommands(): void {
		if (this.page === HostOverlayPage.Keyboard) {
			if (this.keyboardInteraction.bitmapView !== undefined) this.keyboardInteraction.bitmapView.queueRenderCommands();
			else this.clearRenderCommands();
			return;
		}
		if (this.page === HostOverlayPage.Rewind) {
			const state = this.timeline.state, history = this.runtime.history;
			state.earliestCycles = history.earliestCycles; state.latestCycles = history.latestCycles;
			state.positionCycles = this.rewind.positionCycles; state.cpuHz = this.runtime.timing.cpuHz;
			state.seeking = this.rewind.seeking; state.playing = this.rewind.playing;
			const bounds = this.presenter.visibleViewportBounds;
			this.timeline.update(bounds.left + 6, bounds.bottom - HostRewindTimeline.HEIGHT - 6,
				bounds.right - 6, this.timelineFont,
				this.uiInput.buttonMark(BUTTON_X), this.uiInput.buttonMark(BUTTON_A));
			this.publishRenderCommands(this.timeline.frame);
			return;
		}
		if (this.page === HostOverlayPage.Gamepad) {
			this.gamepadView.update(this.presenter.visibleViewportBounds, this.presenter.default_font,
				this.input.gamepadPortRemaps[this.remapPlayerIndex - 1], this.heldGamepadButtons(),
				this.uiInput.buttonMark(BUTTON_X), this.uiInput.buttonMark(BUTTON_B));
			this.publishRenderCommands(this.gamepadView.frame);
			return;
		}
		this.clearRenderCommands();
		const page = this.menuPage;
		const textWasDirty = this.dirtyText;
		if (textWasDirty) {
			this.rebuildText();
		}
		const presenter = this.presenter;
		const font = presenter.default_font;
		const fontChanged = this.layoutFont !== font;
		if (textWasDirty || fontChanged) {
			this.layoutFont = font;
			this.optionTextWidth = 0;
			for (let index = 0; index < page.options.length; index += 1) {
				this.optionTextWidth = Math.max(this.optionTextWidth, font.measure(this.lineText[index]));
			}
		}
		const lineHeight = Math.min(font.lineHeight, 8) + 2;
		const padding = 4;
		const titleHeight = lineHeight;
		const titleGap = 4;
		const topBezel = 2;
		const bounds = presenter.visibleViewportBounds;
		const visibleRows = Math.min(page.options.length,
			((bounds.bottom - bounds.top - titleHeight - titleGap - padding * 2 - topBezel) / lineHeight) | 0);
		let firstRow = Math.min(this.optionFirstRow, page.options.length - visibleRows);
		if (page.selected < firstRow) firstRow = page.selected;
		else if (page.selected >= firstRow + visibleRows) firstRow = page.selected - visibleRows + 1;
		if (textWasDirty || fontChanged || firstRow !== this.optionFirstRow || visibleRows !== this.optionVisibleRows) {
			const title = visibleRows === page.options.length ? page.title
				: `${page.title} [${firstRow + 1}-${firstRow + visibleRows}/${page.options.length}]`;
			this.titleGlyphs.items = title;
			this.titleGlyphs.item_end = title.length;
			this.titleTextWidth = font.measure(title);
		}
		this.optionFirstRow = firstRow;
		this.optionVisibleRows = visibleRows;
		const boxWidth = Math.max(this.optionTextWidth, this.titleTextWidth) + padding * 2;
		const boxHeight = visibleRows * lineHeight + padding * 2;
		const totalHeight = titleHeight + titleGap + boxHeight;
		const left = (bounds.left + bounds.right - boxWidth) / 2;
		const top = (bounds.top + bounds.bottom - totalHeight - topBezel) / 2 + topBezel;
		const boxTop = top + titleHeight + titleGap;
		write_rect_bounds(
			this.optionHitRect,
			left,
			boxTop + padding,
			left + boxWidth,
			boxTop + padding + visibleRows * lineHeight,
		);
		this.optionLineHeight = lineHeight;
		this.panelRect.area.left = left;
		this.panelRect.area.top = top - topBezel;
		this.panelRect.area.right = left + boxWidth;
		this.panelRect.area.bottom = boxTop + boxHeight;
		this.queueCommand(Host2DKind.Rect, this.panelRect);
		this.titleGlyphs.font = font;
		this.titleGlyphs.x = left + padding;
		this.titleGlyphs.y = top;
		this.queueCommand(Host2DKind.Glyphs, this.titleGlyphs);
		for (let row = 0; row < visibleRows; row += 1) {
			const index = firstRow + row;
			const y = boxTop + padding + row * lineHeight;
			if (index === page.selected) {
				this.highlightRect.area.left = left;
				this.highlightRect.area.top = y - 2;
				this.highlightRect.area.right = left + boxWidth;
				this.highlightRect.area.bottom = y + lineHeight - 2;
				this.queueCommand(Host2DKind.Rect, this.highlightRect);
			}
			const line = this.optionGlyphs[index];
			line.font = font;
			line.x = left + padding;
			line.y = y;
			const option = page.options[index];
			const off = option.kind === 'value' && option.master?.getIndex() === 0;
			line.color = off ? COLOR_OFF : index === page.selected ? COLOR_TEXT : COLOR_DIM;
			this.queueCommand(Host2DKind.Glyphs, line);
		}
		if (this.askedAction !== HostMenuInput.Inactive) {
			this.confirmDialog.update(bounds, font, this.uiInput.buttonMark(BUTTON_A), this.uiInput.buttonMark(BUTTON_B));
			this.confirmDialog.queue(this.commandKinds, this.commandRefs, this.commandCount);
			this.commandCount += HostConfirmDialog.COMMANDS;
		}
		this.publishRenderCommands({ commandKinds: this.commandKinds, commandRefs: this.commandRefs, commandCount: this.commandCount });
	}

	public queueFrameOverlayCommands(hostFps: number): boolean {
		if (this.page !== HostOverlayPage.Closed
			&& !(this.page === HostOverlayPage.Keyboard && this.keyboardInteraction.bitmapView === undefined)) {
			this.queueRenderCommands();
			return true;
		}
		this.clearRenderCommands();
		const presenter = this.presenter;
		const font = presenter.default_font;
		let queued = false;
		if (this.showFps) {
			const fpsTenths = ((hostFps * 10) + 0.5) | 0;
			const fpsTextChanged = this.fpsTextTenths !== fpsTenths || this.fpsGlyphs.font !== font;
			this.fpsGlyphs.font = font;
			if (fpsTextChanged) {
				this.fpsTextTenths = fpsTenths;
				const whole = (fpsTenths / 10) | 0;
				const text = `${FPS_PREFIX}${whole}.${fpsTenths - whole * 10}`;
				this.fpsGlyphs.items = text;
				this.fpsGlyphs.item_start = 0;
				this.fpsGlyphs.item_end = text.length;
				this.fpsTextWidth = font.measure(text);
			}
			this.fpsGlyphs.x = presenter.visibleViewportBounds.right - 8 - this.fpsTextWidth;
			this.fpsGlyphs.y = presenter.visibleViewportBounds.top + 8;
			this.queueCommand(Host2DKind.Glyphs, this.fpsGlyphs);
			queued = true;
		}
		if (presenter.show_resource_usage_gizmo) {
			this.layoutUsageGizmo(presenter.visibleViewportBounds);
			const runtime = this.runtime;
			const gxGpuVramBytes = runtime.machine.gxGpu.readVramSnapshotBytes().byteLength;
			this.queueCommand(Host2DKind.Rect, this.usagePanelRect);
			this.queueUsageBar(0, runtime.cpuUsageCyclesUsed(), runtime.cpuUsageCyclesGranted(), font);
			this.queueUsageBar(
				1,
				runtime.machine.cpu.heapAllocator.floorAddress() - RAM_BASE + RUNTIME_MANAGEMENT_SIZE + runtime.machine.cpu.heapAllocator.occupiedBytes(),
				runtime.machine.memory.ramByteCount(),
				font,
			);
			this.queueUsageBar(2, gxGpuVramBytes, gxGpuVramBytes, font);
			queued = true;
		}
		if (queued) {
			this.publishRenderCommands({ commandKinds: this.commandKinds, commandRefs: this.commandRefs, commandCount: this.commandCount });
		}
		return queued;
	}

	private layoutUsageGizmo(bounds: Readonly<RectBounds>): void {
		if (bounds.left === this.usageOriginLeft && bounds.top === this.usageOriginTop) return;
		this.usageOriginLeft = bounds.left;
		this.usageOriginTop = bounds.top;
		write_rect_bounds(this.usagePanelRect.area, bounds.left + USAGE_X - 4, bounds.top + USAGE_Y - 4,
			bounds.left + USAGE_X - 4 + USAGE_PANEL_WIDTH, bounds.top + USAGE_Y - 4 + USAGE_PANEL_HEIGHT);
		for (let index = 0; index < USAGE_BAR_COUNT; index += 1) {
			const left = bounds.left + USAGE_BAR_X;
			const top = bounds.top + USAGE_Y + index * USAGE_ROW_HEIGHT + 1;
			write_rect_bounds(this.usageBarBackgrounds[index].area, left, top, left + USAGE_BAR_WIDTH, top + USAGE_BAR_HEIGHT);
			const fill = this.usageBarFills[index].area;
			fill.left = left;
			fill.top = top;
			fill.bottom = top + USAGE_BAR_HEIGHT;
			this.usageLabels[index].x = bounds.left + USAGE_X;
			this.usageLabels[index].y = top;
			this.usagePercents[index].x = left + USAGE_BAR_WIDTH + 1;
			this.usagePercents[index].y = top;
		}
	}

	private queueUsageBar(index: number, used: number, total: number, font: NonNullable<GlyphRenderSubmission['font']>): void {
		const ratio = used / total;
		const fillWidth = usageFillWidth(used, total);
		const fill = this.usageBarFills[index];
		const percentCode = usagePercentCode(used, total);
		fill.area.right = fill.area.left + fillWidth;
		fill.color = usageColor(ratio);
		this.usageLabels[index].font = font;
		const pct = this.usagePercents[index];
		pct.font = font;
		if (this.usagePercentCode[index] !== percentCode) {
			this.usagePercentCode[index] = percentCode;
			const percentText = usagePercentCodeText(percentCode);
			pct.items = percentText;
			pct.item_start = 0;
			pct.item_end = percentText.length;
		}
		this.queueCommand(Host2DKind.Rect, this.usageBarBackgrounds[index]);
		if (fillWidth > 0) {
			this.queueCommand(Host2DKind.Rect, fill);
		}
		this.queueCommand(Host2DKind.Glyphs, this.usageLabels[index]);
		this.queueCommand(Host2DKind.Glyphs, pct);
	}

	private changeSelected(direction: number): void {
		const option = this.menuPage.options[this.menuPage.selected];
		switch (option.kind) {
			case 'value': {
				const next = (option.getIndex() + option.values.length + direction) % option.values.length;
				option.setIndex(next);
				this.dirtyText = true;
				return;
			}
		}
	}

	private activateSelected(): HostMenuInput {
		const option = this.menuPage.options[this.menuPage.selected];
		switch (option.kind) {
			case 'page':
				this.openPage(option.page);
				return HostMenuInput.Active;
			case 'player':
				this.remapPlayerIndex = option.playerIndex;
				this.gamepadView.open(option.label);
				this.transitionTo(HostOverlayPage.Gamepad);
				return HostMenuInput.Active;
			case 'rewind':
				if (this.rewind.available) this.transitionTo(HostOverlayPage.Rewind);
				return HostMenuInput.Active;
			case 'keyboard':
				this.transitionTo(HostOverlayPage.Keyboard);
				return HostMenuInput.Inactive;
			case 'continue':
				this.transitionTo(HostOverlayPage.Closed);
				return HostMenuInput.Inactive;
			case 'action':
				this.askedAction = option.action;
				this.confirmDialog.ask(option.question, option.acceptText);
				return HostMenuInput.Active;
			case 'back':
				this.showPage(this.menuPage.parent!);
				return HostMenuInput.Active;
		}
		this.changeSelected(1);
		return HostMenuInput.Active;
	}

	private openPage(page: HostMenuPage): void {
		page.selected = 0;
		this.showPage(page);
	}

	/** Changing page re-enters the menu, so a held button acts there only after its release. */
	private showPage(page: HostMenuPage): void {
		this.menuPage = page;
		this.transitionTo(HostOverlayPage.Options);
	}

	/** Yield modal focus without accepting a branch or cancelling back to the present. */
	public dismiss(outcome = HostOverlayOutcome.Retain): void {
		this.transitionTo(HostOverlayPage.Closed, outcome);
	}

	private transitionTo(next: HostOverlayPage, outcome = HostOverlayOutcome.Cancel): void {
		switch (this.page) {
			case HostOverlayPage.Keyboard:
				this.keyboardInteraction.close();
				break;
			case HostOverlayPage.Rewind:
				if (outcome === HostOverlayOutcome.Accept) {
					this.execution.setPauseReason(HostPauseReason.Requested, false);
					this.rewind.resumeHere();
				}
				else if (outcome === HostOverlayOutcome.Cancel) this.rewind.returnToPresent();
				else if (outcome === HostOverlayOutcome.Retain && this.rewind.active) this.rewind.pauseSeek();
				break;
			case HostOverlayPage.Closed:
			case HostOverlayPage.Options:
			case HostOverlayPage.Gamepad:
				break;
		}
		this.page = next;
		this.gamepadView.wait(false);
		this.askedAction = HostMenuInput.Inactive;
		const sources = next === HostOverlayPage.Closed ? HostUiInputSource.None
			: next === HostOverlayPage.Keyboard ? HostUiInputSource.Gamepad | HostUiInputSource.LeftStick
				// The physical keyboard types in Studio's editor, but over a game it works the on-screen keyboard.
				| (this.input.playsGame ? HostUiInputSource.Keyboard : HostUiInputSource.None)
				| (this.keyboardInteraction.bitmapView !== undefined ? HostUiInputSource.Pointer : HostUiInputSource.None)
				: MENU_SOURCES;
		this.input.getGlobalShortcutRegistry().cancelControlShortcutGestures();
		this.uiInput.reset(sources, next === HostOverlayPage.Keyboard ? ON_SCREEN_KEYBOARD_BUTTONS : MENU_KEYBOARD_BUTTONS);
		this.input.setForegroundInput(this.uiInput, this.exclusiveInput);
		this.input.getGlobalShortcutRegistry().setGamepadControlShortcutMask(
			next === HostOverlayPage.Keyboard ? KEYBOARD_HOST_SHORTCUT_MASK : null,
		);
		this.dirtyText = true;
		switch (next) {
			case HostOverlayPage.Closed:
				this.menuPage = this.rootPage;
				this.rootPage.selected = 0;
				break;
			case HostOverlayPage.Options:
				if (this.playerDeviceRevision !== this.input.playerDeviceRevision) this.rebuildControls();
				break;
			case HostOverlayPage.Keyboard:
				this.keyboardInteraction.open();
				break;
			case HostOverlayPage.Rewind:
				this.timeline.state.hoveredAction = TimelineAction.None;
				break;
		}
	}

	private rebuildText(): void {
		const { options, selected } = this.menuPage;
		let labelWidth = 0;
		for (let index = 0; index < options.length; index += 1) {
			const option = options[index];
			this.lineText[index] = option.kind === 'value' && option.master !== undefined ? PART_INDENT + option.label : option.label;
			if (option.kind === 'value') labelWidth = Math.max(labelWidth, this.lineText[index].length);
		}
		for (let index = 0; index < options.length; index += 1) {
			const option = options[index];
			let line = this.lineText[index];
			switch (option.kind) {
				case 'page':
				case 'player':
					line += '…';
					break;
				case 'value': {
					line = line.padEnd(labelWidth);
					const value = option.values[option.getIndex()].label;
					line += index === selected ? `  ← ${value} →` : `    ${value}  `;
					break;
				}
			}
			this.lineText[index] = line;
			const items = this.optionGlyphs[index] ??= { x: 0, y: 0, z: 922, items: '', item_start: 0, item_end: 0, font: null, color: COLOR_TEXT, has_background_color: false, background_color: 0xff000000, layer: LAYER_2D_IDE };
			items.items = line;
			items.item_start = 0;
			items.item_end = line.length;
		}
		this.dirtyText = false;
	}

	private tickPointerInput(): boolean {
		const input = this.uiInput;
		const target = input.pointerValid && input.pointerChanged
			? this.selectPointerTargetAt(input.pointerPosition.x, input.pointerPosition.y) : -1;
		return input.activatePointer(target);
	}

	private selectPointerTargetAt(x: number, y: number): number {
		if (!point_in_rect(x, y, this.optionHitRect)) {
			return -1;
		}
		const index = this.optionFirstRow + (((y - this.optionHitRect.top) / this.optionLineHeight) | 0);
		if (index !== this.menuPage.selected) this.select(index);
		return index;
	}

}
