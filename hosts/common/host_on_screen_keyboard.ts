import { LAYER_2D_IDE } from 'bmsx-machine/render/shared/layers';
import {
	RectRenderKind,
	type GlyphRenderSubmission,
	type HostImageRenderSubmission,
	type RectRenderSubmission,
} from 'bmsx-machine/render/shared/submissions';
import { hostSystemAtlasImage } from 'bmsx-machine/render/host_overlay/atlas';
import { Host2DKind, type Host2DRef } from 'bmsx-machine/render/host_overlay/commands';
import type { HostOverlayFrame } from 'bmsx-machine/render/host_overlay/overlay_queue';
import type { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import { InputControllerGamepadButtonBit as Button } from 'bmsx-machine/machine/devices/input/contracts';
import { Font } from 'bmsx-machine/render/shared/bmsx_font';
import type { BFont } from 'bmsx-machine/render/shared/bitmap_font';
import { point_in_rect } from 'bmsx-common/rect';
import { createLabel, HostButtonMark, setLabelText, textWidth } from './marked_button';
import { GAMEPAD_MARKS, type ButtonMark } from './input/ui';
import { OnScreenKeyboard } from './input/on_screen_keyboard';
import { ON_SCREEN_KEYBOARD_POSITION_TARGET, ON_SCREEN_KEYBOARD_TARGET_COUNT, ON_SCREEN_KEY_INDEX_BY_CODE, type OnScreenKeyboardRow } from './input/on_screen_keyboard_keys';

const TITLE = 'KEYBOARD', WITH = '+', PAGE = 'PAGE', CLOSE = 'CLOSE';
const UNIT_WIDTH = 13;
const KEY_GAP = 1;
const ROW_GAP = 2;
const PANEL_PADDING = 4;
const TITLE_GAP = 3;
const HEADER_HEIGHT = 12;
const MARK_GAP = 2;
const HINT_GAP = 6;
const COLOR_PANEL = 0xc00a0e14;
const COLOR_KEY = 0x80bccbdb;
const COLOR_KEY_SELECTED = 0xff7eb4d9;
const COLOR_KEY_PRESSED = 0xffffe09a;
const COLOR_SHADOW = 0xff080c12;
const COLOR_TEXT = 0xffefefef;
const COLOR_TITLE = 0xff5bc6ff;
/** The keys that a gamepad button presses show that button. */
type KeyIcon = { readonly target: number; readonly image: HostImageRenderSubmission['imgid']; readonly mark?: ButtonMark };
const KEY_ICONS: readonly KeyIcon[] = [
	{ target: ON_SCREEN_KEY_INDEX_BY_CODE.get('Backspace'), image: 'keyboard_backspace', mark: GAMEPAD_MARKS[Button.X] },
	{ target: ON_SCREEN_KEY_INDEX_BY_CODE.get('Tab'), image: 'keyboard_tab' },
	{ target: ON_SCREEN_KEY_INDEX_BY_CODE.get('CapsLock'), image: 'keyboard_caps_lock' },
	{ target: ON_SCREEN_KEY_INDEX_BY_CODE.get('Enter'), image: 'keyboard_enter', mark: GAMEPAD_MARKS[Button.Start] },
	{ target: ON_SCREEN_KEY_INDEX_BY_CODE.get('ShiftLeft'), image: 'keyboard_shift', mark: GAMEPAD_MARKS[Button.Y] },
	{ target: ON_SCREEN_KEY_INDEX_BY_CODE.get('Space'), image: 'keyboard_space', mark: GAMEPAD_MARKS[Button.B] },
	{ target: ON_SCREEN_KEY_INDEX_BY_CODE.get('ArrowLeft'), image: 'keyboard_arrow_left', mark: GAMEPAD_MARKS[Button.LeftBumper] },
	{ target: ON_SCREEN_KEY_INDEX_BY_CODE.get('ArrowDown'), image: 'keyboard_arrow_down' },
	{ target: ON_SCREEN_KEY_INDEX_BY_CODE.get('ArrowUp'), image: 'keyboard_arrow_up' },
	{ target: ON_SCREEN_KEY_INDEX_BY_CODE.get('ArrowRight'), image: 'keyboard_arrow_right', mark: GAMEPAD_MARKS[Button.RightBumper] },
	{ target: ON_SCREEN_KEYBOARD_POSITION_TARGET, image: 'keyboard_dock_bottom' },
];
/** The panel, the title and what closes the keyboard or shows its other keys, then the keys. */
const HEADER_COMMANDS = 6 + 3 * HostButtonMark.COMMANDS;
const COMMAND_COUNT = HEADER_COMMANDS + ON_SCREEN_KEYBOARD_TARGET_COUNT * 3 + KEY_ICONS.length * HostButtonMark.COMMANDS;

/** Bitmap presentation of an explicitly owned keyboard model. */
export class HostOnScreenKeyboard {
	private readonly panelRect: RectRenderSubmission = {
		kind: RectRenderKind.Fill,
		area: { left: 0, top: 0, right: 1, bottom: 1, z: 920 },
		color: COLOR_PANEL,
		layer: LAYER_2D_IDE,
	};
	private readonly titleGlyphs = createLabel(922, COLOR_TITLE);
	private readonly titleShadow = createLabel(921, COLOR_SHADOW);
	private readonly selectMark = new HostButtonMark(921);
	private readonly pageMark = new HostButtonMark(921);
	private readonly closeMark = new HostButtonMark(921);
	private readonly withGlyphs = createLabel(922, COLOR_TEXT);
	private readonly pageGlyphs = createLabel(922, COLOR_TEXT);
	private readonly closeGlyphs = createLabel(922, COLOR_TEXT);
	private readonly markFont = new Font({ variant: 'tiny' });
	private readonly keyRects = new Array<RectRenderSubmission>(ON_SCREEN_KEYBOARD_TARGET_COUNT);
	private readonly keyGlyphs = new Array<GlyphRenderSubmission>(ON_SCREEN_KEYBOARD_TARGET_COUNT);
	private readonly keyShadows = new Array<GlyphRenderSubmission>(ON_SCREEN_KEYBOARD_TARGET_COUNT);
	private readonly keyIconIndices = new Int16Array(ON_SCREEN_KEYBOARD_TARGET_COUNT).fill(-1);
	private readonly keyIcons = new Array<HostImageRenderSubmission>(KEY_ICONS.length);
	private readonly keyIconShadows = new Array<HostImageRenderSubmission>(KEY_ICONS.length);
	private readonly keyMarks = KEY_ICONS.map(() => new HostButtonMark(922));
	private readonly commandKinds = new Array<Host2DKind>(COMMAND_COUNT);
	private readonly commandRefs = new Array<Host2DRef>(COMMAND_COUNT);
	private readonly renderFrame: HostOverlayFrame = {
		logicalWidth: 0, logicalHeight: 0,
		commandKinds: this.commandKinds,
		commandRefs: this.commandRefs,
		commandCount: 0,
	};
	private layoutWidth = -1;
	private layoutLeft = -1;
	private layoutTop = -1;
	private layoutBottom = -1;
	private layoutFont: GlyphRenderSubmission['font'] = null;
	private bottomDocked = false;

	private renderedRevision = -1;
	private renderedPage = -1;
	private publishedRows: readonly OnScreenKeyboardRow[] = [];
	private renderedShift = false;

	public constructor(
		private readonly presenter: VideoPresenter,
		public readonly model: OnScreenKeyboard,
	) {
		setLabelText(this.titleGlyphs, TITLE);
		setLabelText(this.titleShadow, TITLE);
		setLabelText(this.withGlyphs, WITH);
		setLabelText(this.pageGlyphs, PAGE);
		setLabelText(this.closeGlyphs, CLOSE);
		this.renderedShift = model.shiftActive;
		for (let index = 0; index < KEY_ICONS.length; index += 1) {
			const definition = KEY_ICONS[index];
			this.keyIconIndices[definition.target] = index;
			this.keyIcons[index] = {
				imgid: definition.image, pos: { x: 0, y: 0, z: 922 }, scale: { x: 1, y: 1 },
				flip: { flip_h: false, flip_v: false }, colorize: COLOR_TEXT,
				ambient_affected: false, ambient_factor: 1, layer: LAYER_2D_IDE,
			};
			this.keyIconShadows[index] = {
				imgid: definition.image, pos: { x: 0, y: 0, z: 921 }, scale: { x: 1, y: 1 },
				flip: { flip_h: false, flip_v: false }, colorize: COLOR_SHADOW,
				ambient_affected: false, ambient_factor: 1, layer: LAYER_2D_IDE,
			};
		}
		for (let index = 0; index < ON_SCREEN_KEYBOARD_TARGET_COUNT; index += 1) {
			const rect: RectRenderSubmission = {
				kind: RectRenderKind.Rect,
				area: { left: 0, top: 0, right: 1, bottom: 1, z: 921 },
				color: COLOR_KEY,
				layer: LAYER_2D_IDE,
			};
			this.keyRects[index] = rect;
			if (this.keyIconIndices[index] >= 0) continue;
			const label = model.label(index);
			const glyphs: GlyphRenderSubmission = {
				x: 0, y: 0, z: 922, items: label,
				item_start: 0, item_end: label.length, font: null,
				color: COLOR_TEXT, has_background_color: false,
				background_color: 0xff000000,
				layer: LAYER_2D_IDE,
			};
			this.keyGlyphs[index] = glyphs;
			const shadow: GlyphRenderSubmission = { ...glyphs, color: COLOR_SHADOW, z: 921 };
			this.keyShadows[index] = shadow;
		}
	}

	public togglePosition(): void {
		this.bottomDocked = !this.bottomDocked;
		this.layoutWidth = -1;
	}

	public get publishedPage(): number { return this.renderedPage; }

	/** Hit testing consumes the published geometry and never mutates keyboard focus. */
	public hitTestAt(x: number, y: number): number {
		for (const row of this.publishedRows) for (const key of row.keys) {
			if (point_in_rect(x, y, this.keyRects[key].area)) return key;
		}
		return -1;
	}
	public containsPoint(x: number, y: number): boolean { return this.hitTestAt(x, y) >= 0; }
	public queueRenderCommands(): void {
		const model = this.model;
		if (model.page !== this.renderedPage) {
			this.renderedPage = model.page;
			this.publishedRows = model.rows;
			this.layoutWidth = -1;
		}
		if (model.shiftActive !== this.renderedShift) {
			this.renderedShift = model.shiftActive;
			for (let key = 0; key < this.keyGlyphs.length; key += 1) {
				if (this.keyIconIndices[key] >= 0) continue;
				const glyphs = this.keyGlyphs[key], label = model.label(key);
				glyphs.items = label;
				glyphs.item_end = label.length;
				this.keyShadows[key].items = label;
				this.keyShadows[key].item_end = label.length;
			}
			this.layoutWidth = -1;
		}
		if (model.revision !== this.renderedRevision) {
			this.renderedRevision = model.revision;
			this.updateKeyColors();
		}
		const presenter = this.presenter, bounds = presenter.visibleViewportBounds, font = presenter.default_font;
		const width = bounds.right - bounds.left;
		if (this.layoutLeft !== bounds.left || this.layoutTop !== bounds.top || this.layoutBottom !== bounds.bottom
			|| this.layoutWidth !== width || this.layoutFont !== font) {
			this.layoutLeft = bounds.left; this.layoutTop = bounds.top; this.layoutBottom = bounds.bottom;
			this.layoutWidth = width; this.layoutFont = font;
			this.layoutKeys();
		}
		presenter.hostOverlayQueue.clearHostMenuFrame();
		this.renderFrame.logicalWidth = presenter.displayedViewportSize.x;
		this.renderFrame.logicalHeight = presenter.displayedViewportSize.y;
		presenter.hostOverlayQueue.publishHostMenuFrame(this.renderFrame);
	}
	private rebuildCommands(): void {
		const { commandKinds, commandRefs } = this;
		commandKinds[0] = Host2DKind.Rect; commandRefs[0] = this.panelRect;
		commandKinds[1] = Host2DKind.Glyphs; commandRefs[1] = this.titleShadow;
		commandKinds[2] = Host2DKind.Glyphs; commandRefs[2] = this.titleGlyphs;
		commandKinds[3] = Host2DKind.Glyphs; commandRefs[3] = this.withGlyphs;
		commandKinds[4] = Host2DKind.Glyphs; commandRefs[4] = this.pageGlyphs;
		commandKinds[5] = Host2DKind.Glyphs; commandRefs[5] = this.closeGlyphs;
		this.selectMark.queue(commandKinds, commandRefs, 6);
		this.pageMark.queue(commandKinds, commandRefs, 6 + HostButtonMark.COMMANDS);
		this.closeMark.queue(commandKinds, commandRefs, 6 + 2 * HostButtonMark.COMMANDS);
		let command = HEADER_COMMANDS;
		for (const row of this.model.rows) for (const key of row.keys) {
			this.commandKinds[command] = Host2DKind.Rect; this.commandRefs[command++] = this.keyRects[key];
			const icon = this.keyIconIndices[key];
			if (icon >= 0) {
				this.commandKinds[command] = Host2DKind.Img; this.commandRefs[command++] = this.keyIconShadows[icon];
				this.commandKinds[command] = Host2DKind.Img; this.commandRefs[command++] = this.keyIcons[icon];
				if (KEY_ICONS[icon].mark !== undefined) {
					this.keyMarks[icon].queue(this.commandKinds, this.commandRefs, command);
					command += HostButtonMark.COMMANDS;
				}
			} else {
				this.commandKinds[command] = Host2DKind.Glyphs; this.commandRefs[command++] = this.keyShadows[key];
				this.commandKinds[command] = Host2DKind.Glyphs; this.commandRefs[command++] = this.keyGlyphs[key];
			}
		}
		this.renderFrame.commandCount = command;
	}
	private updateKeyColors(): void {
		const model = this.model;
		for (const row of model.rows) for (const key of row.keys) {
			const pressed = model.isKeyHighlighted(key);
			this.keyRects[key].color = pressed ? COLOR_KEY_PRESSED : key === model.selectedKey ? COLOR_KEY_SELECTED : COLOR_KEY;
			const color = pressed ? COLOR_KEY_PRESSED : key === model.selectedKey ? COLOR_KEY_SELECTED : COLOR_TEXT;
			const icon = this.keyIconIndices[key];
			if (icon >= 0) this.keyIcons[icon].colorize = color;
			else this.keyGlyphs[key].color = color;
		}
	}
	private layoutKeys(): void {
		const presenter = this.presenter;
		const bounds = presenter.visibleViewportBounds;
		const viewportWidth = bounds.right - bounds.left;
		const font = presenter.default_font;
		const lineHeight = font.lineHeight > 10 ? 10 : font.lineHeight;
		const keyHeight = lineHeight + 4;
		const rows = this.model.rows;
		let maxUnits = 0;
		for (const row of rows) maxUnits = Math.max(maxUnits, row.units);
		const unitWidth = Math.min(UNIT_WIDTH, (((viewportWidth - PANEL_PADDING * 2 + KEY_GAP) / maxUnits) | 0) - KEY_GAP);
		const keyboardWidth = maxUnits * (unitWidth + KEY_GAP) - KEY_GAP;
		const keysHeight = rows.length * keyHeight + (rows.length - 1) * ROW_GAP;
		const panelWidth = keyboardWidth + PANEL_PADDING * 2;
		const panelHeight = PANEL_PADDING * 2 + HEADER_HEIGHT + TITLE_GAP + keysHeight;
		const left = bounds.left + (((viewportWidth - panelWidth) / 2) | 0);
		const top = this.bottomDocked ? bounds.bottom - PANEL_PADDING - panelHeight : bounds.top + PANEL_PADDING;
		this.panelRect.area.left = left;
		this.panelRect.area.top = top;
		this.panelRect.area.right = left + panelWidth;
		this.panelRect.area.bottom = top + panelHeight;
		this.layoutHeader(left + PANEL_PADDING, top + PANEL_PADDING, left + PANEL_PADDING + keyboardWidth, font);
		const keyTop = top + PANEL_PADDING + HEADER_HEIGHT + TITLE_GAP;
		for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
			const row = rows[rowIndex];
			const rowWidth = row.units * (unitWidth + KEY_GAP) - KEY_GAP;
			const rowLeft = bounds.left + (((viewportWidth - rowWidth) / 2) | 0);
			const keyY = keyTop + rowIndex * (keyHeight + ROW_GAP);
			for (let column = 0; column < row.keys.length; column += 1) {
				const index = row.keys[column];
				const keyLeft = rowLeft + row.starts[column] * (unitWidth + KEY_GAP);
				const width = row.spans[column] * (unitWidth + KEY_GAP) - KEY_GAP;
				const rect = this.keyRects[index];
				rect.area.left = keyLeft;
				rect.area.top = keyY;
				rect.area.right = keyLeft + width;
				rect.area.bottom = keyY + keyHeight;
				const iconIndex = this.keyIconIndices[index];
				if (iconIndex >= 0) {
					const icon = this.keyIcons[iconIndex], shadow = this.keyIconShadows[iconIndex];
					const source = hostSystemAtlasImage(icon.imgid);
					const mark = KEY_ICONS[iconIndex].mark;
					const markWidth = mark === undefined ? 0 : HostButtonMark.width(this.markFont, mark) + MARK_GAP;
					const contentLeft = keyLeft + (((width - markWidth - source.width) / 2) | 0);
					if (mark !== undefined) this.keyMarks[iconIndex].layout(contentLeft, keyY, keyHeight, this.markFont, mark);
					icon.pos.x = contentLeft + markWidth;
					icon.pos.y = keyY + (((keyHeight - source.height) / 2) | 0);
					icon.flip.flip_v = index === ON_SCREEN_KEYBOARD_POSITION_TARGET && this.bottomDocked;
					shadow.pos.x = icon.pos.x + 1;
					shadow.pos.y = icon.pos.y + 1;
					shadow.flip.flip_v = icon.flip.flip_v;
					continue;
				}
				const glyphs = this.keyGlyphs[index];
				glyphs.font = font;
				glyphs.x = keyLeft + (((width - font.measure(glyphs.items as string)) / 2) | 0);
				glyphs.y = keyY + (((keyHeight - lineHeight) / 2) | 0);
				const shadow = this.keyShadows[index];
				shadow.font = font;
				shadow.x = glyphs.x + 1;
				shadow.y = glyphs.y + 1;
			}
		}
		this.rebuildCommands();
	}
	/** The title on the left, and on the right the buttons that no key shows. */
	private layoutHeader(left: number, top: number, right: number, font: BFont): void {
		const textTop = top + ((HEADER_HEIGHT - font.lineHeight + 1) >> 1);
		let x = right;
		const placeText = (glyphs: GlyphRenderSubmission, text: string): void => {
			x -= textWidth(font, text);
			glyphs.font = font; glyphs.x = x; glyphs.y = textTop;
			x -= MARK_GAP;
		};
		const placeMark = (button: HostButtonMark, mark: ButtonMark): void => {
			x -= HostButtonMark.width(this.markFont, mark);
			button.layout(x, top, HEADER_HEIGHT, this.markFont, mark);
			x -= MARK_GAP;
		};
		placeText(this.closeGlyphs, CLOSE);
		placeMark(this.closeMark, GAMEPAD_MARKS[Button.X]);
		x -= HINT_GAP;
		placeText(this.pageGlyphs, PAGE);
		placeMark(this.pageMark, GAMEPAD_MARKS[Button.Y]);
		placeText(this.withGlyphs, WITH);
		placeMark(this.selectMark, GAMEPAD_MARKS[Button.Select]);
		this.titleGlyphs.font = this.titleShadow.font = font;
		this.titleGlyphs.x = left; this.titleGlyphs.y = textTop;
		this.titleShadow.x = left + 1; this.titleShadow.y = textTop + 1;
	}
}
