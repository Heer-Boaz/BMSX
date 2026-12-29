import { create_rect_bounds, point_in_rect, write_rect_bounds, type RectBounds } from 'bmsx-common/rect';
import { INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT, InputControllerGamepadButtonBit as Button } from 'bmsx-machine/machine/devices/input/contracts';
import { Host2DKind, type Host2DCommandList, type Host2DRef } from 'bmsx-machine/render/host_overlay/commands';
import type { BFont } from 'bmsx-machine/render/shared/bitmap_font';
import { LAYER_2D_IDE } from 'bmsx-machine/render/shared/layers';
import { RectRenderKind, type GlyphRenderSubmission, type HostImageRenderSubmission, type RectRenderSubmission } from 'bmsx-machine/render/shared/submissions';
import type { GamepadPortRemap } from './input/gamepad_port_remap';
import { createIcon, createLabel, ICON_SIZE, setLabelText, textWidth } from './marked_button';

const BUTTON_COUNT = INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT;
/** The buttons of the gamepad go by their bit, which is below these. */
export const enum GamepadViewTarget { None = -1, Reset = 18, Back = 19, Cancel = 20 }

type Shape = { readonly imgid: string; readonly width: number; readonly height: number };
const FACE: Shape = { imgid: 'pad_face', width: 15, height: 15 };
const SHOULDER: Shape = { imgid: 'pad_shoulder', width: 32, height: 11 };
const PILL: Shape = { imgid: 'pad_pill', width: 19, height: 11 };
const TOUCHPAD: Shape = { imgid: 'pad_touch', width: 46, height: 17 };
const STICK: Shape = { imgid: 'pad_stick', width: 25, height: 25 };
const ARM: Shape = { imgid: 'pad_arm', width: 13, height: 14 };
const SIDE_ARM: Shape = { imgid: 'pad_arm_side', width: 14, height: 13 };

const COLOR_PANEL = 0xe8070b10, COLOR_TITLE = 0xff5bc6ff, COLOR_WHITE = 0xffffffff, COLOR_TEXT = 0xffefefef;
const COLOR_DARK = 0xff070b10, COLOR_BUTTON = 0xff54586a, COLOR_HUB = 0xff4a4e5e;
const COLOR_SELECTED = 0xff5bc6ff, COLOR_TEXT_BUTTON = 0xff46525e;

/** Where each button is on the gamepad, by its middle, and what the one that works there is called. */
type PadButton = {
	readonly shape: Shape; readonly x: number; readonly y: number; readonly flipH?: boolean; readonly flipV?: boolean;
	readonly name: string; readonly label?: string; readonly icon?: string; readonly color?: number; readonly labelColor?: number;
};
const PAD_BUTTONS: Readonly<Record<Button, PadButton>> = {
	[Button.A]: { shape: FACE, x: 153, y: 64, name: 'A', label: 'A', color: 0xff1f9a3f },
	[Button.B]: { shape: FACE, x: 167, y: 50, name: 'B', label: 'B', color: 0xffe0202c },
	[Button.X]: { shape: FACE, x: 139, y: 50, name: 'X', label: 'X', color: 0xff2468e8 },
	[Button.Y]: { shape: FACE, x: 153, y: 36, name: 'Y', label: 'Y', color: 0xfff0b414, labelColor: COLOR_DARK },
	[Button.LeftBumper]: { shape: SHOULDER, x: 38, y: 17, name: 'LB', label: 'LB' },
	[Button.RightBumper]: { shape: SHOULDER, x: 153, y: 17, name: 'RB', label: 'RB' },
	[Button.LeftTrigger]: { shape: SHOULDER, x: 38, y: 5, name: 'LT', label: 'LT' },
	[Button.RightTrigger]: { shape: SHOULDER, x: 153, y: 5, name: 'RT', label: 'RT' },
	[Button.Select]: { shape: PILL, x: 81, y: 57, name: 'SELECT', icon: 'pad_select' },
	[Button.Start]: { shape: PILL, x: 111, y: 57, name: 'START', icon: 'pad_start' },
	[Button.LeftStick]: { shape: STICK, x: 68, y: 80, name: 'LEFT STICK', label: 'LS' },
	[Button.RightStick]: { shape: STICK, x: 124, y: 80, name: 'RIGHT STICK', label: 'RS' },
	[Button.Up]: { shape: ARM, x: 38, y: 37, name: 'UP', label: '↑' },
	[Button.Down]: { shape: ARM, x: 38, y: 63, flipV: true, name: 'DOWN', label: '↓' },
	[Button.Left]: { shape: SIDE_ARM, x: 25, y: 50, name: 'LEFT', label: '←' },
	[Button.Right]: { shape: SIDE_ARM, x: 51, y: 50, flipH: true, name: 'RIGHT', label: '→' },
	[Button.Home]: { shape: FACE, x: 96, y: 76, name: 'HOME', icon: 'pad_home' },
	[Button.Touchpad]: { shape: TOUCHPAD, x: 96, y: 38, name: 'TOUCHPAD', icon: 'pad_touchpad' },
};
const PAD_WIDTH = 192, PAD_HEIGHT = 106, BODY_TOP = 22, HALF_WIDTH = PAD_WIDTH / 2;
const HUB = { left: 32, top: 44, right: 45, bottom: 57 } as const;
const PADDING = 6, GAP = 5;
const DIALOG_PADDING = 10, DIALOG_GAP = 8;
/** The middles of all that can be selected, to move between them. */
const PLACES: readonly { readonly x: number; readonly y: number }[] = [
	...Array.from({ length: BUTTON_COUNT }, (_, button) => PAD_BUTTONS[button as Button]),
	{ x: 125, y: PAD_HEIGHT + GAP + 7 }, { x: 170, y: PAD_HEIGHT + GAP + 7 },
];
const STICKS = (1 << Button.LeftStick) | (1 << Button.RightStick);

function createRect(z: number, kind: RectRenderKind, color: number): RectRenderSubmission {
	return { kind, area: { ...create_rect_bounds(), z }, color, layer: LAYER_2D_IDE };
}
function placeImage(image: HostImageRenderSubmission, x: number, y: number): void {
	image.pos.x = x; image.pos.y = y;
}
function lighter(color: number): number {
	const channel = (shift: number) => Math.min(255, ((color >> shift) & 0xff) * 1.5 + 40) << shift;
	return (0xff000000 | channel(16) | channel(8) | channel(0)) >>> 0;
}

/** The shape belongs to the place on the gamepad; its colour and what is on it come from what it does. */
class PadButtonDrawing {
	public static readonly COMMANDS = 2;
	private readonly image: HostImageRenderSubmission;
	private readonly icon: HostImageRenderSubmission;
	private readonly label: GlyphRenderSubmission;
	private showsIcon = false;

	/** Takes the layers z and z + 1. */
	public constructor(z: number) {
		this.image = createIcon(z, 'pad_face');
		this.icon = createIcon(z + 1, 'pad_start');
		this.label = createLabel(z + 1, COLOR_WHITE);
	}
	/** Around the middle x, y. */
	public layout(place: PadButton, action: PadButton, x: number, y: number, font: BFont, held: boolean): void {
		const { image, icon, label } = this;
		const color = action.color ?? COLOR_BUTTON, contentColor = held ? COLOR_DARK : action.labelColor ?? COLOR_WHITE;
		image.imgid = place.shape.imgid;
		image.flip.flip_h = place.flipH === true; image.flip.flip_v = place.flipV === true;
		image.colorize = held ? lighter(color) : color;
		placeImage(image, x - (place.shape.width >> 1), y - (place.shape.height >> 1));
		this.showsIcon = action.icon !== undefined;
		if (this.showsIcon) {
			icon.imgid = action.icon!;
			icon.colorize = contentColor;
			placeImage(icon, x - (ICON_SIZE >> 1), y - (ICON_SIZE >> 1));
		} else {
			setLabelText(label, action.label!);
			label.font = font;
			label.color = contentColor;
			label.x = x - (textWidth(font, action.label!) >> 1); label.y = y - (font.lineHeight >> 1) + 1;
		}
	}
	public queue(kinds: Host2DKind[], refs: Host2DRef[], at: number): void {
		kinds[at] = Host2DKind.Img; refs[at] = this.image;
		kinds[at + 1] = this.showsIcon ? Host2DKind.Img : Host2DKind.Glyphs; refs[at + 1] = this.showsIcon ? this.icon : this.label;
	}
}

class TextButton {
	public static readonly HEIGHT = 15;
	private static readonly PADDING = 6;
	public readonly rect: RectRenderSubmission;
	public readonly label: GlyphRenderSubmission;

	/** Takes the layers z and z + 1. */
	public constructor(z: number, text: string) {
		this.rect = createRect(z, RectRenderKind.Fill, COLOR_TEXT_BUTTON);
		this.label = createLabel(z + 1, COLOR_TEXT);
		setLabelText(this.label, text);
	}
	public width(font: BFont): number { return textWidth(font, this.label.items as string) + 2 * TextButton.PADDING; }
	public layout(left: number, top: number, font: BFont, selected: boolean): void {
		const { rect, label } = this;
		write_rect_bounds(rect.area, left, top, left + this.width(font), top + TextButton.HEIGHT);
		rect.color = selected ? COLOR_SELECTED : COLOR_TEXT_BUTTON;
		label.font = font;
		label.color = selected ? COLOR_DARK : COLOR_TEXT;
		label.x = left + TextButton.PADDING; label.y = top + ((TextButton.HEIGHT - font.lineHeight + 1) >> 1);
	}
}

/** The gamepad of one player, with on each button what it does in the game. A dialog asks which button is to change places with the selected one. */
export class HostGamepadView {
	/** By where it is on the gamepad. */
	public selected: number = Button.A;
	public hovered: number = GamepadViewTarget.None;
	/** The dialog is open. */
	public asking = false;
	private left = 0;
	private top = 0;
	private readonly panel = createRect(920, RectRenderKind.Fill, COLOR_PANEL);
	private readonly hub = createRect(922, RectRenderKind.Fill, COLOR_HUB);
	private readonly title = createLabel(921, COLOR_TITLE);
	private readonly name = createLabel(921, COLOR_TEXT);
	private readonly halves = [createIcon(921, 'pad_half'), createIcon(921, 'pad_half')];
	private readonly buttons = Array.from({ length: BUTTON_COUNT }, () => new PadButtonDrawing(923));
	private readonly reset = new TextButton(921, 'RESET');
	private readonly back = new TextButton(921, 'BACK');
	private readonly cursor = [createRect(925, RectRenderKind.Rect, COLOR_SELECTED), createRect(925, RectRenderKind.Rect, COLOR_SELECTED)];
	private readonly dialogBorder = createRect(926, RectRenderKind.Fill, COLOR_SELECTED);
	private readonly dialogPanel = createRect(927, RectRenderKind.Fill, COLOR_DARK);
	private readonly dialogButton = new PadButtonDrawing(928);
	private readonly dialogText = createLabel(928, COLOR_TEXT);
	private readonly cancel = new TextButton(928, 'CANCEL');
	private readonly commandKinds: Host2DKind[] = [];
	private readonly commandRefs: Host2DRef[] = [];
	private commandCount = 0;
	public readonly frame: Host2DCommandList & { commandCount: number } = { commandKinds: this.commandKinds, commandRefs: this.commandRefs, commandCount: 0 };

	public constructor() {
		for (const half of this.halves) half.colorize = COLOR_WHITE;
		this.halves[1].flip.flip_h = true;
	}

	public open(title: string): void {
		setLabelText(this.title, title);
		this.selected = Button.A;
		this.asking = false;
	}

	/** The buttons that can change places with the selected one: a stick only does with the other stick. */
	public get exchangeable(): number { return ((1 << this.selected) & STICKS) !== 0 ? STICKS : ~STICKS; }

	/** To the nearest one that way; one straight ahead goes before one to the side. */
	public move(stepX: number, stepY: number): void {
		const from = PLACES[this.selected];
		let nearest = Infinity;
		for (let target = 0; target < PLACES.length; target += 1) {
			const { x, y } = PLACES[target];
			const ahead = (x - from.x) * stepX + (y - from.y) * stepY;
			if (ahead <= 0) continue;
			const distance = ahead + 2 * Math.abs((x - from.x) * stepY + (y - from.y) * stepX);
			if (distance < nearest) {
				nearest = distance;
				this.selected = target;
			}
		}
	}

	public targetAt(x: number, y: number): number {
		if (this.asking) return point_in_rect(x, y, this.cancel.rect.area) ? GamepadViewTarget.Cancel : GamepadViewTarget.None;
		if (point_in_rect(x, y, this.reset.rect.area)) return GamepadViewTarget.Reset;
		if (point_in_rect(x, y, this.back.rect.area)) return GamepadViewTarget.Back;
		for (let button = 0; button < BUTTON_COUNT; button += 1) {
			const place = PAD_BUTTONS[button as Button], { width, height } = place.shape;
			const left = this.left + place.x - (width >> 1), top = this.top + place.y - (height >> 1);
			if (x >= left && x < left + width && y >= top && y < top + height) return button;
		}
		return GamepadViewTarget.None;
	}

	/** `held` are the buttons that are down on the gamepad. */
	public update(bounds: Readonly<RectBounds>, font: BFont, remap: GamepadPortRemap, held: number): void {
		const { title, name, panel, selected } = this;
		const width = PAD_WIDTH + 2 * PADDING;
		const height = font.lineHeight + PAD_HEIGHT + TextButton.HEIGHT + 2 * GAP + 2 * PADDING;
		const panelLeft = (bounds.left + bounds.right - width) >> 1, panelTop = (bounds.top + bounds.bottom - height) >> 1;
		write_rect_bounds(panel.area, panelLeft, panelTop, panelLeft + width, panelTop + height);
		this.left = panelLeft + PADDING;
		title.font = font;
		title.x = this.left; title.y = panelTop + PADDING;
		this.top = title.y + font.lineHeight + GAP;
		placeImage(this.halves[0], this.left, this.top + BODY_TOP);
		placeImage(this.halves[1], this.left + HALF_WIDTH, this.top + BODY_TOP);
		write_rect_bounds(this.hub.area, this.left + HUB.left, this.top + HUB.top, this.left + HUB.right, this.top + HUB.bottom);
		const rowTop = panelTop + height - PADDING - TextButton.HEIGHT;
		const backLeft = this.left + PAD_WIDTH - this.back.width(font);
		this.back.layout(backLeft, rowTop, font, selected === GamepadViewTarget.Back);
		this.reset.layout(backLeft - GAP - this.reset.width(font), rowTop, font, selected === GamepadViewTarget.Reset);

		this.commandCount = 0;
		this.queue(Host2DKind.Rect, panel);
		this.queue(Host2DKind.Glyphs, title);
		for (const half of this.halves) this.queue(Host2DKind.Img, half);
		this.queue(Host2DKind.Rect, this.hub);
		for (let button = 0; button < BUTTON_COUNT; button += 1) {
			const place = PAD_BUTTONS[button as Button];
			this.queueButton(this.buttons[button], place, PAD_BUTTONS[remap.target(button)], this.left + place.x, this.top + place.y, font, (held & (1 << button)) !== 0);
		}
		this.queueTextButton(this.reset);
		this.queueTextButton(this.back);
		if (selected < BUTTON_COUNT) {
			const place = PAD_BUTTONS[selected as Button], action = PAD_BUTTONS[remap.target(selected)];
			const left = this.left + place.x - (place.shape.width >> 1), top = this.top + place.y - (place.shape.height >> 1);
			this.cursor.forEach(({ area }, index) => {
				const margin = index + 1;
				write_rect_bounds(area, left - margin, top - margin, left + place.shape.width + margin, top + place.shape.height + margin);
			});
			for (const rect of this.cursor) this.queue(Host2DKind.Rect, rect);
			setLabelText(name, action.name);
			name.font = font;
			name.x = this.left; name.y = this.back.label.y;
			this.queue(Host2DKind.Glyphs, name);
			if (this.asking) this.queueDialog(bounds, font, place, action);
		}
		this.frame.commandCount = this.commandCount;
	}

	private queueDialog(bounds: Readonly<RectBounds>, font: BFont, place: PadButton, action: PadButton): void {
		const { dialogBorder, dialogPanel, dialogText, cancel } = this;
		setLabelText(dialogText, place.shape === STICK ? 'PRESS THE OTHER STICK' : 'PRESS THE NEW BUTTON');
		const textLength = textWidth(font, dialogText.items as string);
		const width = textLength + 2 * DIALOG_PADDING;
		const height = place.shape.height + font.lineHeight + TextButton.HEIGHT + 2 * DIALOG_GAP + 2 * DIALOG_PADDING;
		const left = (bounds.left + bounds.right - width) >> 1, top = (bounds.top + bounds.bottom - height) >> 1, middle = left + (width >> 1);
		write_rect_bounds(dialogBorder.area, left - 1, top - 1, left + width + 1, top + height + 1);
		write_rect_bounds(dialogPanel.area, left, top, left + width, top + height);
		dialogText.font = font;
		dialogText.x = left + DIALOG_PADDING; dialogText.y = top + DIALOG_PADDING + place.shape.height + DIALOG_GAP;
		cancel.layout(middle - (cancel.width(font) >> 1), top + height - DIALOG_PADDING - TextButton.HEIGHT, font, this.hovered === GamepadViewTarget.Cancel);
		this.queue(Host2DKind.Rect, dialogBorder);
		this.queue(Host2DKind.Rect, dialogPanel);
		this.queueButton(this.dialogButton, place, action, middle, top + DIALOG_PADDING + (place.shape.height >> 1), font, false);
		this.queue(Host2DKind.Glyphs, dialogText);
		this.queueTextButton(cancel);
	}

	private queue(kind: Host2DKind, ref: Host2DRef): void {
		this.commandKinds[this.commandCount] = kind; this.commandRefs[this.commandCount] = ref;
		this.commandCount += 1;
	}
	private queueButton(drawing: PadButtonDrawing, place: PadButton, action: PadButton, x: number, y: number, font: BFont, held: boolean): void {
		drawing.layout(place, action, x, y, font, held);
		drawing.queue(this.commandKinds, this.commandRefs, this.commandCount);
		this.commandCount += PadButtonDrawing.COMMANDS;
	}
	private queueTextButton(button: TextButton): void {
		this.queue(Host2DKind.Rect, button.rect);
		this.queue(Host2DKind.Glyphs, button.label);
	}
}
