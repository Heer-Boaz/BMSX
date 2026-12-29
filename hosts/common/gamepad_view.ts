import { create_rect_bounds, point_in_rect, write_rect_bounds, type RectBounds } from 'bmsx-common/rect';
import { INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT, InputControllerGamepadButtonBit as Button } from 'bmsx-machine/machine/devices/input/contracts';
import { Host2DKind, type Host2DCommandList, type Host2DRef } from 'bmsx-machine/render/host_overlay/commands';
import type { BFont } from 'bmsx-machine/render/shared/bitmap_font';
import { LAYER_2D_IDE } from 'bmsx-machine/render/shared/layers';
import { RectRenderKind, type GlyphRenderSubmission, type HostImageRenderSubmission, type RectRenderSubmission } from 'bmsx-machine/render/shared/submissions';
import type { GamepadPortRemap } from './input/gamepad_port_remap';
import { createIcon, createLabel, ICON_SIZE, setLabelText, textWidth } from './marked_button';

const BUTTON_COUNT = INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT;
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
const COLOR_SELECTED = 0xff5bc6ff, COLOR_TEXT_BUTTON = 0xff46525e, COLOR_CHANGED = 0xffffb030;

/** Where each button is on the gamepad, by its middle, and what it is called. */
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
	[Button.LeftStick]: { shape: STICK, x: 68, y: 80, name: 'LS', label: 'LS' },
	[Button.RightStick]: { shape: STICK, x: 124, y: 80, name: 'RS', label: 'RS' },
	[Button.Up]: { shape: ARM, x: 38, y: 37, name: 'UP', label: '↑' },
	[Button.Down]: { shape: ARM, x: 38, y: 63, flipV: true, name: 'DOWN', label: '↓' },
	[Button.Left]: { shape: SIDE_ARM, x: 25, y: 50, name: 'LEFT', label: '←' },
	[Button.Right]: { shape: SIDE_ARM, x: 51, y: 50, flipH: true, name: 'RIGHT', label: '→' },
	[Button.Home]: { shape: FACE, x: 96, y: 76, name: 'HOME', icon: 'pad_home' },
	[Button.Touchpad]: { shape: TOUCHPAD, x: 96, y: 38, name: 'TOUCHPAD', icon: 'pad_touchpad' },
};
const PAD_WIDTH = 192, PAD_HEIGHT = 106, BODY_TOP = 22, HALF_WIDTH = PAD_WIDTH / 2;
const HUB = { left: 32, top: 44, right: 45, bottom: 57 } as const;
const PADDING = 6, GAP = 5, NAME_GAP = 4;
type Place = { readonly x: number; readonly y: number };
/** The middles of all that can be selected on the page: the buttons by their bit, and the two below them. */
const RESET = BUTTON_COUNT, BACK = BUTTON_COUNT + 1;
const PLACES: readonly Place[] = [
	...Array.from({ length: BUTTON_COUNT }, (_, button) => PAD_BUTTONS[button as Button]),
	{ x: 125, y: PAD_HEIGHT + GAP + 7 }, { x: 170, y: PAD_HEIGHT + GAP + 7 },
];
/** The dialog shows what a button can do in rows, each in the round shape of A. */
const CHOICES: readonly Button[] = [
	Button.A, Button.B, Button.X, Button.Y, Button.LeftBumper, Button.RightBumper,
	Button.Up, Button.Down, Button.Left, Button.Right, Button.LeftTrigger, Button.RightTrigger,
	Button.Select, Button.Start, Button.Home, Button.Touchpad, Button.LeftStick, Button.RightStick,
];
const CHOICE_COLUMNS = 6, CHOICE_SIZE = 22, CHOICES_WIDTH = CHOICE_COLUMNS * CHOICE_SIZE, CHOICES_HEIGHT = CHOICES.length / CHOICE_COLUMNS * CHOICE_SIZE;
const CANCEL = CHOICES.length;
const CHOICE_PLACES: readonly Place[] = [
	...CHOICES.map((_, index) => ({ x: (index % CHOICE_COLUMNS + 0.5) * CHOICE_SIZE, y: (Math.floor(index / CHOICE_COLUMNS) + 0.5) * CHOICE_SIZE })),
	{ x: CHOICES_WIDTH - 23, y: CHOICES_HEIGHT + GAP + 7 },
];

/** The nearest place that way, or -1; one straight ahead goes before one to the side. */
function nearestPlace(places: readonly Place[], from: number, stepX: number, stepY: number): number {
	const start = places[from];
	let nearest = -1, nearestDistance = Infinity;
	for (let index = 0; index < places.length; index += 1) {
		const { x, y } = places[index];
		const ahead = (x - start.x) * stepX + (y - start.y) * stepY;
		if (ahead <= 0) continue;
		const distance = ahead + 2 * Math.abs((x - start.x) * stepY + (y - start.y) * stepX);
		if (distance < nearestDistance) {
			nearestDistance = distance;
			nearest = index;
		}
	}
	return nearest;
}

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

class PadButtonDrawing {
	public static readonly COMMANDS = 2;
	public readonly image: HostImageRenderSubmission;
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
	public layout(button: PadButton, shape: Shape, x: number, y: number, font: BFont, held: boolean): void {
		const { image, icon, label } = this;
		const color = button.color ?? COLOR_BUTTON, contentColor = held ? COLOR_DARK : button.labelColor ?? COLOR_WHITE;
		image.imgid = shape.imgid;
		// The arms of the d-pad share images; the round shape is never turned.
		image.flip.flip_h = shape !== FACE && button.flipH === true; image.flip.flip_v = shape !== FACE && button.flipV === true;
		image.colorize = held ? lighter(color) : color;
		placeImage(image, x - (shape.width >> 1), y - (shape.height >> 1));
		this.showsIcon = button.icon !== undefined;
		if (this.showsIcon) {
			icon.imgid = button.icon!;
			icon.colorize = contentColor;
			placeImage(icon, x - (ICON_SIZE >> 1), y - (ICON_SIZE >> 1));
		} else {
			setLabelText(label, button.label!);
			label.font = font;
			label.color = contentColor;
			label.x = x - (textWidth(font, button.label!) >> 1); label.y = y - (font.lineHeight >> 1) + 1;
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

/** The gamepad of one player as it is, and what the selected button does in the game. A dialog lets it do something else. */
export class HostGamepadView {
	/** An index in PLACES. */
	private selected = 0;
	/** An index in CHOICE_PLACES, or -1 while the dialog is closed. */
	private choice = -1;
	private left = 0;
	private top = 0;
	private readonly panel = createRect(920, RectRenderKind.Fill, COLOR_PANEL);
	private readonly hub = createRect(922, RectRenderKind.Fill, COLOR_HUB);
	private readonly title = createLabel(921, COLOR_TITLE);
	private readonly halves = [createIcon(921, 'pad_half'), createIcon(921, 'pad_half')];
	private readonly buttons = Array.from({ length: BUTTON_COUNT }, () => new PadButtonDrawing(923));
	private readonly changedDots = Array.from({ length: BUTTON_COUNT }, () => createRect(926, RectRenderKind.Fill, COLOR_CHANGED));
	private readonly changedDotEdges = Array.from({ length: BUTTON_COUNT }, () => createRect(925, RectRenderKind.Fill, COLOR_DARK));
	private readonly selectedButton = new PadButtonDrawing(921);
	private readonly arrow = createLabel(921, COLOR_TEXT);
	private readonly selectedAction = new PadButtonDrawing(921);
	private readonly actionName = createLabel(921, COLOR_TEXT);
	private readonly reset = new TextButton(921, 'RESET');
	private readonly back = new TextButton(921, 'BACK');
	private readonly dialogBorder = createRect(927, RectRenderKind.Fill, COLOR_SELECTED);
	private readonly dialogPanel = createRect(928, RectRenderKind.Fill, COLOR_DARK);
	private readonly dialogTitle = createLabel(929, COLOR_TITLE);
	private readonly choiceButtons = CHOICES.map(() => new PadButtonDrawing(929));
	private readonly choiceName = createLabel(929, COLOR_TEXT);
	private readonly cancel = new TextButton(929, 'CANCEL');
	private readonly cursor = [createRect(931, RectRenderKind.Rect, COLOR_SELECTED), createRect(931, RectRenderKind.Rect, COLOR_SELECTED)];
	private readonly commandKinds: Host2DKind[] = [];
	private readonly commandRefs: Host2DRef[] = [];
	public readonly frame: Host2DCommandList & { commandCount: number } = { commandKinds: this.commandKinds, commandRefs: this.commandRefs, commandCount: 0 };

	public constructor() {
		for (const half of this.halves) half.colorize = COLOR_WHITE;
		this.halves[1].flip.flip_h = true;
		setLabelText(this.arrow, '→');
	}

	public open(title: string): void {
		setLabelText(this.title, title);
		this.selected = Button.A;
		this.choice = -1;
	}

	public move(stepX: number, stepY: number): void {
		const asking = this.choice >= 0;
		const next = nearestPlace(asking ? CHOICE_PLACES : PLACES, asking ? this.choice : this.selected, stepX, stepY);
		if (next >= 0) this.select(next);
	}

	/** A target of targetAt. */
	public select(target: number): void {
		if (this.choice >= 0) this.choice = target;
		else this.selected = target;
	}

	/** Does what the selection says. False leaves the page. */
	public activate(remap: GamepadPortRemap): boolean {
		if (this.choice >= 0) {
			if (this.choice !== CANCEL) remap.assign(this.selected, CHOICES[this.choice]);
			this.choice = -1;
		} else if (this.selected === BACK) return false;
		else if (this.selected === RESET) remap.reset();
		else this.choice = CHOICES.indexOf(remap.target(this.selected));
		return true;
	}

	/** Closes the dialog. False leaves the page. */
	public goBack(): boolean {
		const asking = this.choice >= 0;
		this.choice = -1;
		return asking;
	}

	/** What can be selected there, or -1. */
	public targetAt(x: number, y: number): number {
		if (this.choice >= 0) {
			if (point_in_rect(x, y, this.cancel.rect.area)) return CANCEL;
			return this.choiceButtons.findIndex(({ image }) => x >= image.pos.x && x < image.pos.x + FACE.width && y >= image.pos.y && y < image.pos.y + FACE.height);
		}
		if (point_in_rect(x, y, this.reset.rect.area)) return RESET;
		if (point_in_rect(x, y, this.back.rect.area)) return BACK;
		return this.buttons.findIndex(({ image }, button) => {
			const { width, height } = PAD_BUTTONS[button as Button].shape;
			return x >= image.pos.x && x < image.pos.x + width && y >= image.pos.y && y < image.pos.y + height;
		});
	}

	/** `held` are the buttons that are down on the gamepad. */
	public update(bounds: Readonly<RectBounds>, font: BFont, remap: GamepadPortRemap, held: number): void {
		const { title, panel, selected } = this;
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
		const rowTop = panelTop + height - PADDING - TextButton.HEIGHT, backLeft = this.left + PAD_WIDTH - this.back.width(font);
		this.back.layout(backLeft, rowTop, font, selected === BACK);
		this.reset.layout(backLeft - GAP - this.reset.width(font), rowTop, font, selected === RESET);

		this.frame.commandCount = 0;
		this.queue(Host2DKind.Rect, panel);
		this.queue(Host2DKind.Glyphs, title);
		for (const half of this.halves) this.queue(Host2DKind.Img, half);
		this.queue(Host2DKind.Rect, this.hub);
		for (let button = 0; button < BUTTON_COUNT; button += 1) {
			const place = PAD_BUTTONS[button as Button], x = this.left + place.x, y = this.top + place.y;
			this.queueButton(this.buttons[button], place, place.shape, x, y, font, (held & (1 << button)) !== 0);
			if (remap.target(button) !== button) {
				const right = x + (place.shape.width >> 1), top = y - (place.shape.height >> 1);
				write_rect_bounds(this.changedDotEdges[button].area, right - 3, top - 2, right + 3, top + 4);
				write_rect_bounds(this.changedDots[button].area, right - 2, top - 1, right + 2, top + 3);
				this.queue(Host2DKind.Rect, this.changedDotEdges[button]);
				this.queue(Host2DKind.Rect, this.changedDots[button]);
			}
		}
		this.queueTextButton(this.reset);
		this.queueTextButton(this.back);
		if (selected < BUTTON_COUNT) {
			const place = PAD_BUTTONS[selected as Button];
			this.queueAction(place, PAD_BUTTONS[remap.target(selected)], rowTop, font);
			if (this.choice < 0) this.queueCursor(this.left + place.x, this.top + place.y, place.shape);
			else this.queueDialog(bounds, font, place);
		}
	}

	/** The button, an arrow, and what it does. */
	private queueAction(button: PadButton, action: PadButton, top: number, font: BFont): void {
		const { arrow, actionName } = this;
		const middle = top + (FACE.height >> 1), arrowLeft = this.left + FACE.width + NAME_GAP, actionLeft = arrowLeft + textWidth(font, '→') + NAME_GAP;
		this.queueButton(this.selectedButton, button, FACE, this.left + (FACE.width >> 1), middle, font, false);
		this.queueButton(this.selectedAction, action, FACE, actionLeft + (FACE.width >> 1), middle, font, false);
		arrow.font = font;
		arrow.x = arrowLeft; arrow.y = this.back.label.y;
		this.queue(Host2DKind.Glyphs, arrow);
		if (action.icon === undefined) return;
		setLabelText(actionName, action.name);
		actionName.font = font;
		actionName.x = actionLeft + FACE.width + NAME_GAP; actionName.y = arrow.y;
		this.queue(Host2DKind.Glyphs, actionName);
	}

	private queueDialog(bounds: Readonly<RectBounds>, font: BFont, button: PadButton): void {
		const { dialogBorder, dialogPanel, dialogTitle, choiceName, cancel, choice } = this;
		const width = CHOICES_WIDTH + 2 * PADDING;
		const height = font.lineHeight + CHOICES_HEIGHT + TextButton.HEIGHT + 2 * GAP + 2 * PADDING;
		const panelLeft = (bounds.left + bounds.right - width) >> 1, panelTop = (bounds.top + bounds.bottom - height) >> 1;
		write_rect_bounds(dialogBorder.area, panelLeft - 1, panelTop - 1, panelLeft + width + 1, panelTop + height + 1);
		write_rect_bounds(dialogPanel.area, panelLeft, panelTop, panelLeft + width, panelTop + height);
		this.queue(Host2DKind.Rect, dialogBorder);
		this.queue(Host2DKind.Rect, dialogPanel);
		const left = panelLeft + PADDING, top = panelTop + PADDING + font.lineHeight + GAP;
		setLabelText(dialogTitle, `CHANGE ${button.name} TO`);
		dialogTitle.font = font;
		dialogTitle.x = left; dialogTitle.y = panelTop + PADDING;
		this.queue(Host2DKind.Glyphs, dialogTitle);
		for (let index = 0; index < CHOICES.length; index += 1) {
			const { x, y } = CHOICE_PLACES[index];
			this.queueButton(this.choiceButtons[index], PAD_BUTTONS[CHOICES[index]], FACE, left + x, top + y, font, false);
		}
		cancel.layout(left + CHOICES_WIDTH - cancel.width(font), top + CHOICES_HEIGHT + GAP, font, choice === CANCEL);
		this.queueTextButton(cancel);
		if (choice === CANCEL) return;
		this.queueCursor(left + CHOICE_PLACES[choice].x, top + CHOICE_PLACES[choice].y, FACE);
		setLabelText(choiceName, PAD_BUTTONS[CHOICES[choice]].name);
		choiceName.font = font;
		choiceName.x = left; choiceName.y = cancel.label.y;
		this.queue(Host2DKind.Glyphs, choiceName);
	}

	private queueCursor(x: number, y: number, { width, height }: Shape): void {
		const left = x - (width >> 1), top = y - (height >> 1);
		for (let index = 0; index < this.cursor.length; index += 1) {
			const rect = this.cursor[index], margin = index + 1;
			write_rect_bounds(rect.area, left - margin, top - margin, left + width + margin, top + height + margin);
			this.queue(Host2DKind.Rect, rect);
		}
	}
	private queue(kind: Host2DKind, ref: Host2DRef): void {
		const at = this.frame.commandCount++;
		this.commandKinds[at] = kind; this.commandRefs[at] = ref;
	}
	private queueButton(drawing: PadButtonDrawing, button: PadButton, shape: Shape, x: number, y: number, font: BFont, held: boolean): void {
		drawing.layout(button, shape, x, y, font, held);
		drawing.queue(this.commandKinds, this.commandRefs, this.frame.commandCount);
		this.frame.commandCount += PadButtonDrawing.COMMANDS;
	}
	private queueTextButton(button: TextButton): void {
		this.queue(Host2DKind.Rect, button.rect);
		this.queue(Host2DKind.Glyphs, button.label);
	}
}
