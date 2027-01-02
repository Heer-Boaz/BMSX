import { HostPauseReason, type HostExecutionControl } from './execution_control';
import { RectRenderKind, type GlyphRenderSubmission, type RectRenderSubmission } from 'bmsx-machine/render/shared/submissions';
import { LAYER_2D_IDE } from 'bmsx-machine/render/shared/layers';
import { Host2DKind, type Host2DCommandList, type Host2DRef } from 'bmsx-machine/render/host_overlay/commands';
import { Input, type PlayerDevice } from './input/manager';
import { KEY_NAMES } from './input/key_names';
import { hidKeyUsageForCode } from './input/hid_keys';
import { HostUiInput, HostUiInputSource } from './input/ui';
import { InputControllerGamepadButtonBit } from 'bmsx-machine/machine/devices/input/contracts';
import { HostControlsAction, HostControlsView } from './controls_view';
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
import { Font } from 'bmsx-machine/render/shared/bmsx_font';
import { clamp } from 'bmsx-common/clamp';
import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import type { HostRewind } from './rewind';
import { HostRewindTimeline, TimelineAction } from './rewind_timeline';
import { ConfirmChoice, HostConfirmDialog } from './confirm_dialog';
import { HostSaves } from './saves';
import { HostSavesAction, HostSavesPurpose, HostSavesView } from './saves_view';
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

type HostMenuActionOption = {
	readonly kind: 'action';
	readonly label: string;
	readonly action: HostMenuInput.RebootSystem | HostMenuInput.ExitGame;
	readonly question: string;
	readonly acceptText: string;
};

type HostMenuPageOption = {
	readonly kind: 'page';
	readonly label: string;
	readonly page: HostMenuPage;
};

type HostMenuCommandOption = {
	readonly kind: 'continue' | 'save' | 'load' | 'keyboard' | 'rewind' | 'controls' | 'back';
	readonly label: string;
};

/** A line that says how things stand. The player reads it and cannot choose it. */
export type HostMenuNote = {
	readonly kind: 'note';
	readonly label: string;
};

/** A row of one frontend: A does what it says. */
export type HostMenuFrontendCommand = {
	readonly kind: 'command';
	readonly label: string;
	readonly run: () => void;
};

/**
 * Up and down choose a row, left and right change its value, A does what it says and B leaves a page.
 * CONTINUE, or the shortcut that opened the menu, goes back to the game.
 */
type HostMenuOption =
	| HostMenuValueOption
	| HostMenuActionOption
	| HostMenuPageOption
	| HostMenuCommandOption
	| HostMenuNote
	| HostMenuFrontendCommand;

type HostMenuPage = {
	readonly title: string;
	readonly options: readonly HostMenuOption[];
	/** Where BACK and B lead. */
	readonly parent: HostMenuPage | null;
	selected: number;
};

/** Where a frontend remembers what the player has set. */
export interface HostMenuSettings {
	load(setting: string): number | null;
	save(setting: string, index: number): void;
}

/** What only one frontend has. */
export type HostMenuFrontendOptions = {
	readonly settings: HostMenuSettings | null;
	readonly main: readonly HostMenuValueOption[];
	/** Playing with someone else, on a page of its own: how things stand and what the player can do
	 * about it. Empty where the frontend has nobody to play with. The frontend puts another list here
	 * when things change, and the page follows while it shows. */
	readonly online: readonly (HostMenuNote | HostMenuFrontendCommand)[];
	readonly display: readonly HostMenuValueOption[];
	/** What the touch controls look like, while there are any. */
	readonly touch: HostMenuValueOption | null;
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

const TITLE_TEXT = 'BMSX';
const PART_INDENT = '  ';
const FPS_PERIOD_MS = 1000;
const NOTICE_MS = 1500;
const USAGE_BAR_COUNT = 2;
const USAGE_LABEL_WIDTH = 28;
const USAGE_BAR_WIDTH = 54;
const USAGE_BAR_HEIGHT = 5;
const USAGE_X = 8;
const USAGE_BAR_X = USAGE_X + USAGE_LABEL_WIDTH;
const USAGE_Y = 8;
const USAGE_Z = 9000;
const USAGE_PANEL_WIDTH = 112;
const USAGE_PANEL_HEIGHT = 25;
const USAGE_ROW_HEIGHT = 10;
const USAGE_LABELS = ['CPU', 'RAM'] as const;
const HOST_MENU_COMMAND_CAPACITY = 128;

const TOGGLE_VALUES: readonly HostMenuValue[] = [{ label: 'OFF' }, { label: 'ON' }];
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

const BUTTONS_TITLES = { device_gamepad: 'GAMEPAD BUTTONS', device_touch: 'TOUCH BUTTONS', device_keyboard: 'KEYBOARD BUTTONS' } as const;
/** The key that closes the dialog that waits for one. */
const CANCEL_USAGE = hidKeyUsageForCode('Escape');

const enum HostOverlayPage {
	Closed,
	Options,
	Controls,
	Gamepad,
	Saves,
	Keyboard,
	Rewind,
}

const enum HostOverlayRequest { None = 0, ToggleMenu = 1, ToggleKeyboard = 2, OpenRewind = 4, QuickSave = 8, QuickLoad = 16, ToggleOnline = 32 }

export const enum HostOverlayOutcome { Cancel, Accept, Discard, Retain }

function boolIndex(value: boolean): number {
	return value ? 1 : 0;
}

function boolFromIndex(index: number): boolean {
	return index !== 0;
}

function usageColor(percent: number): number {
	if (percent >= 90) return COLOR_USAGE_DANGER;
	if (percent >= 70) return COLOR_USAGE_WARN;
	return COLOR_USAGE_OK;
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
	/** The values in the lines; the frontend can change one by itself. */
	private readonly lineValue: number[] = [];
	private readonly panelRect: RectRenderSubmission = { kind: RectRenderKind.Fill, area: { left: 0, top: 0, right: 1, bottom: 1, z: 920 }, color: COLOR_PANEL, layer: LAYER_2D_IDE };
	private readonly highlightRect: RectRenderSubmission = { kind: RectRenderKind.Fill, area: { left: 0, top: 0, right: 1, bottom: 1, z: 921 }, color: COLOR_HIGHLIGHT, layer: LAYER_2D_IDE };
	private readonly titleGlyphs: GlyphRenderSubmission = { x: 0, y: 0, z: 922, items: TITLE_TEXT, item_start: 0, item_end: TITLE_TEXT.length, font: null, color: COLOR_TITLE, has_background_color: false, background_color: 0xff000000, layer: LAYER_2D_IDE };
	private readonly fpsGlyphs: GlyphRenderSubmission = { x: 0, y: 0, z: 922, items: '', item_start: 0, item_end: 0, font: null, color: COLOR_TITLE, has_background_color: true, background_color: COLOR_USAGE_PANEL, layer: LAYER_2D_IDE };
	/** What came of saving or loading, for a moment. */
	private readonly noticeGlyphs: GlyphRenderSubmission = { x: 0, y: 0, z: 922, items: '', item_start: 0, item_end: 0, font: null, color: COLOR_TEXT, has_background_color: true, background_color: COLOR_USAGE_PANEL, layer: LAYER_2D_IDE };
	private noticeEndMs = 0;
	private readonly usagePanelRect: RectRenderSubmission = { kind: RectRenderKind.Fill, area: { left: USAGE_X - 4, top: USAGE_Y - 4, right: USAGE_X - 4 + USAGE_PANEL_WIDTH, bottom: USAGE_Y - 4 + USAGE_PANEL_HEIGHT, z: USAGE_Z }, color: COLOR_USAGE_PANEL, layer: LAYER_2D_IDE };
	private readonly usageBarBackgrounds: RectRenderSubmission[] = new Array(USAGE_BAR_COUNT);
	private readonly usageBarFills: RectRenderSubmission[] = new Array(USAGE_BAR_COUNT);
	private readonly usageLabels: GlyphRenderSubmission[] = new Array(USAGE_BAR_COUNT);
	private readonly usagePercents: GlyphRenderSubmission[] = new Array(USAGE_BAR_COUNT);
	private readonly usagePercentShown: number[] = new Array(USAGE_BAR_COUNT);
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
	private fpsTextWidth = 0;
	private fpsPicture: number | undefined;
	private fpsPictures = 0;
	private fpsPeriodStartMs = 0;
	private showFps = false;
	private pendingRequest = HostOverlayRequest.None;
	/** Whose buttons the page shows. */
	private buttonsDevice!: PlayerDevice;
	/** The action that the dialog asks about, and Inactive while it is closed. */
	private askedAction = HostMenuInput.Inactive;
	private readonly confirmDialog = new HostConfirmDialog();
	private readonly crtFilterOption: HostMenuValueOption = {
		kind: 'value',
		label: 'FILTER',
		setting: 'crt',
		values: TOGGLE_VALUES,
		getIndex: () => boolIndex(this.presenter.crt_postprocessing_enabled),
		setIndex: index => { this.presenter.crt_postprocessing_enabled = boolFromIndex(index); },
	};
	private readonly crtOptions: readonly HostMenuOption[] = [
		this.crtFilterOption,
		{
			kind: 'value',
			label: 'NOISE',
			setting: 'crt-noise',
			values: TOGGLE_VALUES,
			master: this.crtFilterOption,
			getIndex: () => boolIndex(this.presenter.enable_noise),
			setIndex: index => { this.presenter.enable_noise = boolFromIndex(index); },
		},
		{
			kind: 'value',
			label: 'COLOR BLEED',
			setting: 'crt-color-bleed',
			values: TOGGLE_VALUES,
			master: this.crtFilterOption,
			getIndex: () => boolIndex(this.presenter.enable_colorbleed),
			setIndex: index => { this.presenter.enable_colorbleed = boolFromIndex(index); },
		},
		{
			kind: 'value',
			label: 'SCANLINES',
			setting: 'crt-scanlines',
			values: TOGGLE_VALUES,
			master: this.crtFilterOption,
			getIndex: () => boolIndex(this.presenter.enable_scanlines),
			setIndex: index => { this.presenter.enable_scanlines = boolFromIndex(index); },
		},
		{
			kind: 'value',
			label: 'BLUR',
			setting: 'crt-blur',
			values: TOGGLE_VALUES,
			master: this.crtFilterOption,
			getIndex: () => boolIndex(this.presenter.enable_blur),
			setIndex: index => { this.presenter.enable_blur = boolFromIndex(index); },
		},
		{
			kind: 'value',
			label: 'GLOW',
			setting: 'crt-glow',
			values: TOGGLE_VALUES,
			master: this.crtFilterOption,
			getIndex: () => boolIndex(this.presenter.enable_glow),
			setIndex: index => { this.presenter.enable_glow = boolFromIndex(index); },
		},
		{
			kind: 'value',
			label: 'FRINGING',
			setting: 'crt-fringing',
			values: TOGGLE_VALUES,
			master: this.crtFilterOption,
			getIndex: () => boolIndex(this.presenter.enable_fringing),
			setIndex: index => { this.presenter.enable_fringing = boolFromIndex(index); },
		},
		{
			kind: 'value',
			label: 'APERTURE',
			setting: 'crt-aperture',
			values: TOGGLE_VALUES,
			master: this.crtFilterOption,
			getIndex: () => boolIndex(this.presenter.enable_aperture),
			setIndex: index => { this.presenter.enable_aperture = boolFromIndex(index); },
		},
		BACK_OPTION,
	];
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
	private readonly rootOptions: HostMenuOption[] = [];
	private readonly displayPage: HostMenuPage;
	private readonly onlineOptions: HostMenuOption[] = [];
	private readonly onlinePage: HostMenuPage;
	private onlineShown: HostMenuFrontendOptions['online'] = [];
	private menuPage: HostMenuPage;
	private readonly timeline = new HostRewindTimeline();
	private readonly controlsView: HostControlsView;
	private readonly gamepadView = new HostGamepadView();
	private readonly savesView: HostSavesView | null;
	private readonly timelineFont = new Font({ variant: 'tiny' });

	public constructor(
		presenter: VideoPresenter,
		private readonly runtime: Runtime,
		private readonly input: Input,
		private readonly rewind: HostRewind,
		private readonly execution: HostExecutionControl,
		private readonly keyboardInteraction: HostKeyboardInteraction,
		private readonly frontendOptions: HostMenuFrontendOptions = { settings: null, main: [], online: [], display: [], touch: null },
		private readonly saves: HostSaves | null = null,
	) {
		this.presenter = presenter;
		this.uiInput = new HostUiInput(input, presenter);
		this.controlsView = new HostControlsView(input, frontendOptions.touch);
		this.savesView = saves === null ? null : new HostSavesView(saves);
		const rootOptions = this.rootOptions;
		const displayOptions: HostMenuOption[] = [];
		this.rootPage = { title: TITLE_TEXT, options: rootOptions, parent: null, selected: 0 };
		const displayPage = this.displayPage = { title: 'DISPLAY', options: displayOptions, parent: this.rootPage, selected: 0 };
		this.onlinePage = { title: 'ONLINE', options: this.onlineOptions, parent: this.rootPage, selected: 0 };
		const crtPage: HostMenuPage = { title: 'CRT FILTER', options: this.crtOptions, parent: displayPage, selected: 0 };
		displayOptions.push(
			...frontendOptions.display,
			{ kind: 'page', label: crtPage.title, page: crtPage },
			this.fpsOption,
			this.usageOption,
			BACK_OPTION,
		);
		this.fillRoot();
		this.menuPage = this.rootPage;
		for (const option of [...rootOptions, ...displayOptions, ...this.crtOptions]) if (option.kind === 'value') this.loadSetting(option);
		if (frontendOptions.touch !== null) this.loadSetting(frontendOptions.touch);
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
		for (let index = 0; index < USAGE_BAR_COUNT; index += 1) {
			const rowY = USAGE_Y + index * USAGE_ROW_HEIGHT;
			const label = USAGE_LABELS[index];
			this.usageBarBackgrounds[index] = { kind: RectRenderKind.Fill, area: { left: USAGE_BAR_X, top: rowY + 1, right: USAGE_BAR_X + USAGE_BAR_WIDTH, bottom: rowY + 1 + USAGE_BAR_HEIGHT, z: USAGE_Z + 1 }, color: COLOR_USAGE_DIM, layer: LAYER_2D_IDE };
			this.usageBarFills[index] = { kind: RectRenderKind.Fill, area: { left: USAGE_BAR_X, top: rowY + 1, right: USAGE_BAR_X, bottom: rowY + 1 + USAGE_BAR_HEIGHT, z: USAGE_Z + 2 }, color: COLOR_USAGE_OK, layer: LAYER_2D_IDE };
			this.usageLabels[index] = { x: USAGE_X, y: rowY + 1, z: USAGE_Z + 3, items: label, item_start: 0, item_end: label.length, font: null, color: COLOR_USAGE_DIM, has_background_color: false, background_color: 0xff000000, layer: LAYER_2D_IDE };
			this.usagePercents[index] = { x: USAGE_BAR_X + USAGE_BAR_WIDTH + 1, y: rowY + 1, z: USAGE_Z + 3, items: '', item_start: 0, item_end: 0, font: null, color: COLOR_USAGE_TEXT, has_background_color: false, background_color: 0xff000000, layer: LAYER_2D_IDE };
			this.usagePercentShown[index] = -1;
		}
	}

	private fillRoot(): void {
		const { rootOptions, onlinePage, frontendOptions } = this;
		const online = frontendOptions.online;
		this.fillOnline(0);
		rootOptions.length = 0;
		rootOptions.push({ kind: 'continue', label: 'CONTINUE' }, { kind: 'rewind', label: 'REWIND' });
		if (this.saves !== null) rootOptions.push({ kind: 'save', label: 'SAVE…' }, { kind: 'load', label: 'LOAD…' });
		rootOptions.push(
			{ kind: 'keyboard', label: 'ON-SCREEN KEYBOARD' },
			{ kind: 'controls', label: 'CONTROLS…' },
			{ kind: 'page', label: this.displayPage.title, page: this.displayPage },
			...frontendOptions.main,
		);
		if (online.length !== 0) rootOptions.push({ kind: 'page', label: onlinePage.title, page: onlinePage });
		rootOptions.push(
			{ kind: 'action', label: 'REBOOT SYSTEM', action: HostMenuInput.RebootSystem, question: 'REBOOT THE SYSTEM?', acceptText: 'REBOOT' },
			{ kind: 'action', label: 'EXIT GAME', action: HostMenuInput.ExitGame, question: 'EXIT THE GAME?', acceptText: 'EXIT' },
		);
	}

	/** The online page as its frontend has it now, with `selected` chosen where the player can choose it. */
	private fillOnline(selected: number): void {
		const { onlineOptions, onlinePage } = this;
		const online = this.onlineShown = this.frontendOptions.online;
		onlineOptions.length = 0;
		onlineOptions.push(...online, BACK_OPTION);
		onlinePage.selected = selected < onlineOptions.length ? selected : 0;
		while (onlineOptions[onlinePage.selected].kind === 'note') onlinePage.selected += 1;
		this.dirtyText = true;
	}

	/** Opens the menu at the page about playing with someone else. */
	public openOnline(): void {
		this.showPage(this.onlinePage);
	}

	public get executionMode(): HostMenuExecution {
		switch (this.page) {
			case HostOverlayPage.Closed:
			case HostOverlayPage.Keyboard: return HostMenuExecution.Live;
			case HostOverlayPage.Rewind: return HostMenuExecution.Rewind;
			case HostOverlayPage.Options:
			case HostOverlayPage.Controls:
			case HostOverlayPage.Gamepad:
			case HostOverlayPage.Saves: return HostMenuExecution.Paused;
		}
	}

	/** Options and rewind own host input; the on-screen keyboard still types into Studio's editor. */
	public get exclusiveInput(): boolean {
		return this.page !== HostOverlayPage.Closed && this.page !== HostOverlayPage.Keyboard;
	}

	/** Host frontends and physical shortcuts enter the same frame-boundary transition. The menu and rewind
	 * belong to whoever plays the game; Studio's own controls have the input at other times. */
	public readonly requestToggleMenu = (): void => { if (this.input.playsGame) this.pendingRequest |= HostOverlayRequest.ToggleMenu; };
	/** Straight to the page about playing with someone else, or away from it. */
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
			if (this.page !== HostOverlayPage.Rewind && this.rewind.available) {
				this.transitionTo(HostOverlayPage.Rewind);
			}
		} else if ((request & HostOverlayRequest.ToggleKeyboard) !== 0) {
			this.transitionTo(this.page === HostOverlayPage.Keyboard ? HostOverlayPage.Closed : HostOverlayPage.Keyboard);
		} else if ((request & HostOverlayRequest.ToggleMenu) !== 0) {
			this.transitionTo(this.page === HostOverlayPage.Closed ? HostOverlayPage.Options : HostOverlayPage.Closed);
		} else if ((request & HostOverlayRequest.ToggleOnline) !== 0) {
			if (this.page === HostOverlayPage.Options && this.menuPage === this.onlinePage) this.transitionTo(HostOverlayPage.Closed);
			else this.openPage(this.onlinePage);
		} else if (request !== HostOverlayRequest.None && this.page === HostOverlayPage.Closed && this.saves!.ready) {
			if ((request & HostOverlayRequest.QuickSave) !== 0) void this.save(this.saves!, HostSaves.QUICK);
			else if (this.saves!.pictures[HostSaves.QUICK] === null) this.showNotice('NO QUICK SAVE');
			else void this.load(this.saves!, HostSaves.QUICK);
		}
		if (this.frontendOptions.online !== this.onlineShown && this.page !== HostOverlayPage.Closed) this.fillOnline(this.onlinePage.selected);
		const currentTimeMs = this.input.getPlayerInput(1).pollTimestampMs;
		this.measureFps(currentTimeMs);
		this.uiInput.update(currentTimeMs);
		const result = this.handleInput();
		this.uiInput.consume();
		return result;
	}

	private async save(saves: HostSaves, slot: number): Promise<void> {
		this.showNotice(await saves.save(slot) ? 'SAVED' : 'NOT SAVED');
	}

	private async load(saves: HostSaves, slot: number): Promise<void> {
		this.showNotice(await saves.load(slot) ? 'LOADED' : 'NOT LOADED');
	}

	public showNotice(text: string): void {
		this.noticeGlyphs.items = text;
		this.noticeGlyphs.item_end = text.length;
		this.noticeEndMs = this.input.getPlayerInput(1).pollTimestampMs + NOTICE_MS;
	}

	/** Counts the new pictures of the game; a paused game keeps its last count. */
	private measureFps(currentTimeMs: number): void {
		const picture = this.presenter.gameFrameSequence;
		const elapsedMs = currentTimeMs - this.fpsPeriodStartMs;
		if (picture !== this.fpsPicture) this.fpsPictures += 1;
		this.fpsPicture = picture;
		const paused = this.executionMode === HostMenuExecution.Paused;
		if (!paused && elapsedMs < FPS_PERIOD_MS) return;
		if (!paused) {
			const font = this.presenter.default_font;
			const text = `${Math.round(this.fpsPictures * 1000 / elapsedMs)} FPS`;
			this.fpsGlyphs.items = text;
			this.fpsGlyphs.item_end = text.length;
			this.fpsGlyphs.font = font;
			this.fpsTextWidth = font.measure(text);
		}
		this.fpsPictures = 0;
		this.fpsPeriodStartMs = currentTimeMs;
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
		if (this.page === HostOverlayPage.Controls) return this.tickControlsInput();
		if (this.page === HostOverlayPage.Gamepad) return this.tickGamepadInput();
		if (this.page === HostOverlayPage.Saves) return this.tickSavesInput(this.savesView!);
		if (this.askedAction !== HostMenuInput.Inactive) return this.tickConfirmInput();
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
			this.move(page, page.options.length - 1);
		}
		if (this.uiInput.buttonRepeatEdge(BUTTON_DOWN)) {
			this.move(page, 1);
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

	/** To the next row the player can choose, past the lines that only say something. */
	private move(page: HostMenuPage, step: number): void {
		let index = page.selected;
		do index = (index + step) % page.options.length; while (page.options[index].kind === 'note');
		this.select(index);
	}

	private select(index: number): void {
		this.menuPage.selected = index;
		this.dirtyText = true;
	}

	private tickConfirmInput(): HostMenuInput {
		const choice = this.confirmDialog.tickInput(this.uiInput), action = this.askedAction;
		if (choice === ConfirmChoice.Cancel) this.askedAction = HostMenuInput.Inactive;
		if (choice !== ConfirmChoice.Accept) return HostMenuInput.Active;
		this.transitionTo(HostOverlayPage.Closed);
		return action;
	}

	private tickSavesInput(view: HostSavesView): HostMenuInput {
		switch (view.tickInput(this.uiInput)) {
			case HostSavesAction.Stay: break;
			case HostSavesAction.Back: this.transitionTo(HostOverlayPage.Options); break;
			case HostSavesAction.Save: void this.save(this.saves!, view.selected); break;
			case HostSavesAction.Load:
				void this.load(this.saves!, view.selected);
				this.transitionTo(HostOverlayPage.Closed);
				break;
		}
		return HostMenuInput.Active;
	}

	private tickControlsInput(): HostMenuInput {
		const { controlsView: view } = this;
		switch (view.tickInput(this.uiInput)) {
			case HostControlsAction.Stay: break;
			case HostControlsAction.Back: this.transitionTo(HostOverlayPage.Options); break;
			case HostControlsAction.Touch: this.changeOption(this.frontendOptions.touch!, 1); break;
			case HostControlsAction.Buttons:
				this.buttonsDevice = view.buttonsDevice;
				this.gamepadView.open(BUTTONS_TITLES[this.buttonsDevice.icon], (this.buttonsDevice.gamepad ?? this.input.keyboardInput).remap);
				this.transitionTo(HostOverlayPage.Gamepad);
		}
		return HostMenuInput.Active;
	}

	private tickGamepadInput(): HostMenuInput {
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
		if (!stays) {
			this.controlsView.open();
			this.transitionTo(HostOverlayPage.Controls);
		}
		return HostMenuInput.Active;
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
		if (this.page === HostOverlayPage.Controls) {
			this.controlsView.update(this.presenter.visibleViewportBounds, this.presenter.default_font, this.uiInput);
			this.publishRenderCommands(this.controlsView.frame);
			return;
		}
		if (this.page === HostOverlayPage.Gamepad) {
			this.gamepadView.update(this.presenter.visibleViewportBounds, this.presenter.default_font,
				this.buttonsDevice.gamepad?.buttons ?? this.input.keyboardInput.physicalPadButtonsWord());
			this.publishRenderCommands(this.gamepadView.frame);
			return;
		}
		if (this.page === HostOverlayPage.Saves) {
			const view = this.savesView!;
			view.update(this.presenter.visibleViewportBounds, this.presenter.default_font, this.uiInput);
			if (this.layoutNotice()) view.queue(Host2DKind.Glyphs, this.noticeGlyphs);
			this.publishRenderCommands(view.frame);
			return;
		}
		this.clearRenderCommands();
		const page = this.menuPage;
		const textWasDirty = this.dirtyText || page.options.some((option, index) => option.kind === 'value' && option.getIndex() !== this.lineValue[index]);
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
		this.queueMeters();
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
			line.color = off ? COLOR_OFF : index === page.selected || option.kind === 'note' ? COLOR_TEXT : COLOR_DIM;
			this.queueCommand(Host2DKind.Glyphs, line);
		}
		if (this.askedAction !== HostMenuInput.Inactive) {
			this.confirmDialog.update(bounds, font, this.uiInput);
			this.confirmDialog.queue(this.commandKinds, this.commandRefs, this.commandCount);
			this.commandCount += HostConfirmDialog.COMMANDS;
		}
		this.publishRenderCommands({ commandKinds: this.commandKinds, commandRefs: this.commandRefs, commandCount: this.commandCount });
	}

	public queueFrameOverlayCommands(): boolean {
		if (this.page !== HostOverlayPage.Closed
			&& !(this.page === HostOverlayPage.Keyboard && this.keyboardInteraction.bitmapView === undefined)) {
			this.queueRenderCommands();
			return true;
		}
		this.clearRenderCommands();
		this.queueMeters();
		if (this.commandCount === 0) return false;
		this.publishRenderCommands({ commandKinds: this.commandKinds, commandRefs: this.commandRefs, commandCount: this.commandCount });
		return true;
	}

	private queueMeters(): void {
		const presenter = this.presenter;
		// There is no count in the first second.
		if (this.showFps && this.fpsGlyphs.font !== null) {
			this.fpsGlyphs.x = presenter.visibleViewportBounds.right - 8 - this.fpsTextWidth;
			this.fpsGlyphs.y = presenter.visibleViewportBounds.top + 8;
			this.queueCommand(Host2DKind.Glyphs, this.fpsGlyphs);
		}
		if (this.layoutNotice()) this.queueCommand(Host2DKind.Glyphs, this.noticeGlyphs);
		if (presenter.show_resource_usage_gizmo) {
			const { frameScheduler, machine } = this.runtime;
			const font = presenter.default_font;
			this.layoutUsageGizmo(presenter.visibleViewportBounds);
			this.queueCommand(Host2DKind.Rect, this.usagePanelRect);
			this.queueUsageBar(0, frameScheduler.lastTickCpuUsedCycles, frameScheduler.lastTickCpuBudgetGranted, font);
			this.queueUsageBar(
				1,
				machine.cpu.heapAllocator.floorAddress() - RAM_BASE + RUNTIME_MANAGEMENT_SIZE + machine.cpu.heapAllocator.occupiedBytes(),
				machine.memory.ramByteCount(),
				font,
			);
		}
	}

	/** Whether there is still one to show. */
	private layoutNotice(): boolean {
		if (this.input.getPlayerInput(1).pollTimestampMs >= this.noticeEndMs) return false;
		const { noticeGlyphs: notice, presenter } = this, bounds = presenter.visibleViewportBounds;
		notice.font = presenter.default_font;
		notice.x = bounds.left + 8;
		notice.y = bounds.bottom - 8 - notice.font.lineHeight;
		return true;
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
		const percent = used === 0 ? 0 : Math.min(100, Math.ceil(used * 100 / total));
		const fill = this.usageBarFills[index];
		fill.area.right = fill.area.left + ((USAGE_BAR_WIDTH * percent / 100) | 0);
		fill.color = usageColor(percent);
		this.usageLabels[index].font = font;
		const pct = this.usagePercents[index];
		pct.font = font;
		if (this.usagePercentShown[index] !== percent) {
			this.usagePercentShown[index] = percent;
			pct.items = `${percent}%`;
			pct.item_end = pct.items.length;
		}
		this.queueCommand(Host2DKind.Rect, this.usageBarBackgrounds[index]);
		if (percent > 0) this.queueCommand(Host2DKind.Rect, fill);
		this.queueCommand(Host2DKind.Glyphs, this.usageLabels[index]);
		this.queueCommand(Host2DKind.Glyphs, pct);
	}

	private changeSelected(direction: number): void {
		const option = this.menuPage.options[this.menuPage.selected];
		if (option.kind !== 'value') return;
		this.changeOption(option, direction);
		this.dirtyText = true;
	}

	private changeOption(option: HostMenuValueOption, direction: number): void {
		const next = (option.getIndex() + option.values.length + direction) % option.values.length;
		option.setIndex(next);
		if (option.setting !== undefined) this.frontendOptions.settings?.save(option.setting, next);
	}

	private loadSetting(option: HostMenuValueOption): void {
		const saved = option.setting === undefined ? undefined : this.frontendOptions.settings?.load(option.setting);
		if (typeof saved === 'number') option.setIndex(saved);
	}

	private activateSelected(): HostMenuInput {
		const option = this.menuPage.options[this.menuPage.selected];
		switch (option.kind) {
			case 'page':
				this.openPage(option.page);
				return HostMenuInput.Active;
			case 'controls':
				this.controlsView.open();
				this.transitionTo(HostOverlayPage.Controls);
				return HostMenuInput.Active;
			case 'save':
			case 'load':
				this.savesView!.open(option.kind === 'save' ? HostSavesPurpose.Save : HostSavesPurpose.Load);
				this.transitionTo(HostOverlayPage.Saves);
				return HostMenuInput.Active;
			case 'rewind':
				if (this.rewind.available) this.transitionTo(HostOverlayPage.Rewind);
				return HostMenuInput.Active;
			case 'keyboard':
				this.transitionTo(HostOverlayPage.Keyboard);
				return HostMenuInput.Inactive;
			case 'command':
				option.run();
				return HostMenuInput.Active;
			case 'note':
				return HostMenuInput.Active;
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
		while (page.options[page.selected].kind === 'note') page.selected += 1;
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
			case HostOverlayPage.Controls:
			case HostOverlayPage.Gamepad:
			case HostOverlayPage.Saves:
				break;
		}
		if (this.page === HostOverlayPage.Closed && next !== HostOverlayPage.Closed) this.fillRoot();
		this.page = next;
		this.askedAction = HostMenuInput.Inactive;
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
		this.dirtyText = true;
		switch (next) {
			case HostOverlayPage.Closed:
				this.menuPage = this.rootPage;
				this.rootPage.selected = 0;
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
					line += '…';
					break;
				case 'value': {
					line = line.padEnd(labelWidth);
					this.lineValue[index] = option.getIndex();
					const value = option.values[this.lineValue[index]].label;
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
		if (this.menuPage.options[index].kind === 'note') return -1;
		if (index !== this.menuPage.selected) this.select(index);
		return index;
	}

}
