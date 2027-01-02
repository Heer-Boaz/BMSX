import { point_in_rect, write_rect_bounds, type Polygon, type RectBounds } from 'bmsx-common/rect';
import { INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT, InputControllerGamepadButtonBit as Button } from 'bmsx-machine/machine/devices/input/contracts';
import { Host2DKind, type Host2DCommandList, type Host2DRef } from 'bmsx-machine/render/host_overlay/commands';
import type { BFont } from 'bmsx-machine/render/shared/bitmap_font';
import { LAYER_2D_IDE } from 'bmsx-machine/render/shared/layers';
import type { GlyphRenderSubmission, HostImageRenderSubmission, PolyRenderSubmission } from 'bmsx-machine/render/shared/submissions';
import type { GamepadRemap } from './input/gamepad_remap';
import { KEY_NAMES } from './input/key_names';
import { KeyboardRemap } from './input/keyboard_remap';
import { createIcon, createLabel, setLabelText, textWidth } from './marked_button';
import { createRect, TextButton } from './text_button';

const BUTTON_COUNT = INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT;
/** The ring lies around the image, two pixels wide. */
type Shape = { readonly imgid: string; readonly ring: string; readonly width: number; readonly height: number };
const FACE: Shape = { imgid: 'pad_face', ring: 'pad_face_ring', width: 15, height: 15 };
const SHOULDER: Shape = { imgid: 'pad_shoulder', ring: 'pad_shoulder_ring', width: 32, height: 11 };
const PILL: Shape = { imgid: 'pad_pill', ring: 'pad_pill_ring', width: 19, height: 11 };
const TOUCHPAD: Shape = { imgid: 'pad_touch', ring: 'pad_touch_ring', width: 46, height: 17 };
const STICK: Shape = { imgid: 'pad_stick', ring: 'pad_stick_ring', width: 25, height: 25 };
const ARM: Shape = { imgid: 'pad_arm', ring: 'pad_arm_ring', width: 13, height: 14 };
const SIDE_ARM: Shape = { imgid: 'pad_arm_side', ring: 'pad_arm_side_ring', width: 14, height: 13 };

const COLOR_PANEL = 0xe8070b10, COLOR_TITLE = 0xff5bc6ff, COLOR_WHITE = 0xffffffff, COLOR_TEXT = 0xffefefef;
const COLOR_DARK = 0xff070b10, COLOR_BUTTON = 0xff54586a, COLOR_HUB = 0xff4a4e5e;
const COLOR_SELECTED = 0xff5bc6ff, COLOR_CHANGED = 0xffffa020, COLOR_LINE = 0xffc8ccd8, COLOR_KEY = 0xffefefef;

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
const PAD_WIDTH = 192, BODY_TOP = 22, HALF_WIDTH = PAD_WIDTH / 2;
const HUB = { left: 32, top: 44, right: 45, bottom: 57 } as const;
const PADDING = 6, GAP = 5, RING = 2, ICON_SIZE = 7;
type Place = { readonly x: number; readonly y: number };

/** The gamepad stands between two columns with what its buttons do. A line leads from there to the button. */
const AREA_WIDTH = 240, AREA_HEIGHT = 128, PAD_LEFT = (AREA_WIDTH - PAD_WIDTH) / 2, PAD_TOP = 15, ROW_HEIGHT = 16;
type Callout = Place & { readonly line: Polygon };
const LEFT_BUTTONS = [Button.LeftTrigger, Button.LeftBumper, Button.Select, Button.Up, Button.Left, Button.Down, Button.Right, Button.LeftStick] as const;
const RIGHT_BUTTONS = [Button.RightTrigger, Button.RightBumper, Button.Start, Button.Y, Button.B, Button.A, Button.X, Button.RightStick] as const;
/** Where the line of each row bends, and where it ends; the right side is its mirror image. */
const LINES = [[36, 46, 20], [38, 46, 32], [84, 97, 67], [48, 55, 56], [36, 42, 68], [50, 58, 85], [60, 76, 72], [72, 85, 105]] as const;
const CALLOUTS = {
	[Button.Touchpad]: { x: AREA_WIDTH / 2, y: 8, line: [AREA_WIDTH / 2, 17, AREA_WIDTH / 2, 45] },
	[Button.Home]: { x: AREA_WIDTH / 2, y: 120, line: [AREA_WIDTH / 2, 111, AREA_WIDTH / 2, 99] },
} as Record<Button, Callout>;
LINES.forEach(([bendX, endX, endY], row) => {
	const y = row * ROW_HEIGHT + ROW_HEIGHT / 2;
	CALLOUTS[LEFT_BUTTONS[row]] = { x: 7, y, line: [17, y, bendX, y, endX, endY] };
	CALLOUTS[RIGHT_BUTTONS[row]] = { x: AREA_WIDTH - 8, y, line: [AREA_WIDTH - 17, y, AREA_WIDTH - bendX, y, AREA_WIDTH - endX, endY] };
});

/** The middles of all that can be selected on the page: the buttons by their bit, and the two below them. */
const RESET = BUTTON_COUNT, BACK = BUTTON_COUNT + 1;
const PLACES: readonly Place[] = [
	...Array.from({ length: BUTTON_COUNT }, (_, button) => ({ x: PAD_LEFT + PAD_BUTTONS[button as Button].x, y: PAD_TOP + PAD_BUTTONS[button as Button].y })),
	{ x: 172, y: AREA_HEIGHT + GAP + 7 }, { x: 218, y: AREA_HEIGHT + GAP + 7 },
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

function placeImage(image: HostImageRenderSubmission, x: number, y: number): void {
	image.pos.x = x; image.pos.y = y;
}
function covers({ pos }: HostImageRenderSubmission, { width, height }: Shape, x: number, y: number): boolean {
	return x >= pos.x && x < pos.x + width && y >= pos.y && y < pos.y + height;
}
function lighter(color: number): number {
	const channel = (shift: number) => Math.min(255, ((color >> shift) & 0xff) * 1.5 + 40) << shift;
	return (0xff000000 | channel(16) | channel(8) | channel(0)) >>> 0;
}

/** The arms of the d-pad share images; the round shape is never turned. */
function turnImage({ flip }: HostImageRenderSubmission, button: PadButton, shape: Shape): void {
	flip.flip_h = shape !== FACE && button.flipH === true; flip.flip_v = shape !== FACE && button.flipV === true;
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
		turnImage(image, button, shape);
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

/** The key that plays a button, in the place where a gamepad shows what the button does. */
class KeyDrawing {
	public static readonly HEIGHT = 11;
	private static readonly PADDING = 3;
	public readonly rect = createRect(923, COLOR_KEY);
	private readonly border = createRect(922, COLOR_CHANGED);
	private readonly label = createLabel(924, COLOR_DARK);
	private showsBorder = false;

	/** In the column of the callout. Returns the side of the key that faces the gamepad. */
	public layout(name: string, callout: Callout, left: number, top: number, font: BFont, held: boolean, border: number): number {
		const { rect, label } = this;
		setLabelText(label, name);
		const width = textWidth(font, name) + 2 * KeyDrawing.PADDING, x = callout.x;
		const keyLeft = left + (x === AREA_WIDTH / 2 ? x - (width >> 1) : x < AREA_WIDTH / 2 ? 0 : AREA_WIDTH - width), keyTop = top + callout.y - (KeyDrawing.HEIGHT >> 1);
		write_rect_bounds(rect.area, keyLeft, keyTop, keyLeft + width, keyTop + KeyDrawing.HEIGHT);
		rect.color = held ? COLOR_SELECTED : COLOR_KEY;
		label.font = font;
		label.x = keyLeft + KeyDrawing.PADDING; label.y = keyTop + ((KeyDrawing.HEIGHT - font.lineHeight + 1) >> 1);
		this.showsBorder = border !== 0;
		write_rect_bounds(this.border.area, keyLeft - RING, keyTop - RING, keyLeft + width + RING, keyTop + KeyDrawing.HEIGHT + RING);
		this.border.color = border;
		return x < AREA_WIDTH / 2 ? keyLeft + width : keyLeft;
	}
	public queue(kinds: Host2DKind[], refs: Host2DRef[], at: number): number {
		if (this.showsBorder) { kinds[at] = Host2DKind.Rect; refs[at++] = this.border; }
		kinds[at] = Host2DKind.Rect; refs[at++] = this.rect;
		kinds[at] = Host2DKind.Glyphs; refs[at++] = this.label;
		return at;
	}
}

/**
 * A gamepad, with next to each button what it does in the game. A dialog lets the button do something else.
 * For the keyboard it is the gamepad that the keys play, with next to each button its key.
 */
export class HostGamepadView {
	private remap!: GamepadRemap | KeyboardRemap;
	/** An index in PLACES. */
	private selected = 0;
	/** An index in CHOICE_PLACES, or -1 while the dialog is closed. The keyboard's dialog only has CANCEL. */
	private choice = -1;
	private readonly panel = createRect(920, COLOR_PANEL);
	private readonly title = createLabel(921, COLOR_TITLE);
	private readonly halves = [createIcon(921, 'pad_half'), createIcon(921, 'pad_half')];
	private readonly hub = createRect(922, COLOR_HUB);
	private readonly lines = Array.from({ length: BUTTON_COUNT }, (_, button): PolyRenderSubmission => (
		{ points: new Array(CALLOUTS[button as Button].line.length).fill(0), z: 922, color: COLOR_LINE, thickness: 1, layer: LAYER_2D_IDE }));
	private readonly buttons = Array.from({ length: BUTTON_COUNT }, () => new PadButtonDrawing(923));
	private readonly actions = Array.from({ length: BUTTON_COUNT }, () => new PadButtonDrawing(923));
	private readonly keys = Array.from({ length: BUTTON_COUNT }, () => new KeyDrawing());
	/** Around what a changed button does. */
	private readonly changedRings = Array.from({ length: BUTTON_COUNT }, () => createIcon(923, FACE.ring));
	private readonly selectedRing = createIcon(925, FACE.ring);
	private readonly selectedActionRing = createIcon(925, FACE.ring);
	private readonly reset = new TextButton(921, 'RESET');
	private readonly back = new TextButton(921, 'BACK');
	private readonly dialogBorder = createRect(926, COLOR_SELECTED);
	private readonly dialogPanel = createRect(927, COLOR_DARK);
	private readonly dialogTitle = createLabel(928, COLOR_TITLE);
	private readonly choices = CHOICES.map(() => new PadButtonDrawing(928));
	private readonly choiceRing = createIcon(930, FACE.ring);
	private readonly choiceName = createLabel(928, COLOR_TEXT);
	private readonly cancel = new TextButton(928, 'CANCEL');
	private readonly commandKinds: Host2DKind[] = [];
	private readonly commandRefs: Host2DRef[] = [];
	public readonly frame: Host2DCommandList & { commandCount: number } = { commandKinds: this.commandKinds, commandRefs: this.commandRefs, commandCount: 0 };

	public constructor() {
		for (const half of this.halves) half.colorize = COLOR_WHITE;
		this.halves[1].flip.flip_h = true;
	}

	/** The dialog waits for a key. */
	public get asksKey(): boolean { return this.choice >= 0 && this.remap instanceof KeyboardRemap; }

	public open(title: string, remap: GamepadRemap | KeyboardRemap): void {
		setLabelText(this.title, title);
		this.remap = remap;
		this.selected = Button.A;
		this.choice = -1;
	}

	public move(stepX: number, stepY: number): void {
		if (this.asksKey) return;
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
	public activate(): boolean {
		const { remap } = this;
		if (this.choice >= 0) {
			if (this.choice !== CANCEL) remap.assign(this.selected, CHOICES[this.choice]);
			this.choice = -1;
		} else if (this.selected === BACK) return false;
		else if (this.selected === RESET) remap.reset();
		else this.choice = remap instanceof KeyboardRemap ? CANCEL : CHOICES.indexOf(remap.target(this.selected));
		return true;
	}

	/** Gives the button the key that the dialog waits for. */
	public assignKey(usage: number): void {
		this.remap.assign(this.selected, usage);
		this.choice = -1;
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
			return this.asksKey ? -1 : this.choices.findIndex(({ image }) => covers(image, FACE, x, y));
		}
		if (point_in_rect(x, y, this.reset.rect.area)) return RESET;
		if (point_in_rect(x, y, this.back.rect.area)) return BACK;
		return this.buttons.findIndex(({ image }, button) => covers(image, PAD_BUTTONS[button as Button].shape, x, y) || (this.remap instanceof KeyboardRemap
			? point_in_rect(x, y, this.keys[button].rect.area) : covers(this.actions[button].image, FACE, x, y)));
	}

	/** `held` are the buttons that are down on the device. */
	public update(bounds: Readonly<RectBounds>, font: BFont, held: number): void {
		const { title, panel, selected, remap } = this;
		const width = AREA_WIDTH + 2 * PADDING;
		const height = font.lineHeight + AREA_HEIGHT + TextButton.HEIGHT + 2 * GAP + 2 * PADDING;
		const panelLeft = (bounds.left + bounds.right - width) >> 1, panelTop = (bounds.top + bounds.bottom - height) >> 1;
		write_rect_bounds(panel.area, panelLeft, panelTop, panelLeft + width, panelTop + height);
		const left = panelLeft + PADDING, top = panelTop + PADDING + font.lineHeight + GAP;
		const padLeft = left + PAD_LEFT, padTop = top + PAD_TOP;
		title.font = font;
		title.x = left; title.y = panelTop + PADDING;
		placeImage(this.halves[0], padLeft, padTop + BODY_TOP);
		placeImage(this.halves[1], padLeft + HALF_WIDTH, padTop + BODY_TOP);
		write_rect_bounds(this.hub.area, padLeft + HUB.left, padTop + HUB.top, padLeft + HUB.right, padTop + HUB.bottom);
		const rowTop = top + AREA_HEIGHT + GAP, backLeft = left + AREA_WIDTH - this.back.width(font);
		this.back.layout(backLeft, rowTop, font, selected === BACK);
		this.reset.layout(backLeft - GAP - this.reset.width(font), rowTop, font, selected === RESET);

		this.frame.commandCount = 0;
		this.queue(Host2DKind.Rect, panel);
		this.queue(Host2DKind.Glyphs, title);
		for (const half of this.halves) this.queue(Host2DKind.Img, half);
		this.queue(Host2DKind.Rect, this.hub);
		for (let button = 0; button < BUTTON_COUNT; button += 1) {
			const place = PAD_BUTTONS[button as Button], callout = CALLOUTS[button as Button], down = (held & (1 << button)) !== 0;
			const line = this.lines[button], changed = remap.isChanged(button);
			for (let at = 0; at < callout.line.length; at += 2) {
				line.points[at] = left + callout.line[at];
				line.points[at + 1] = top + callout.line[at + 1];
			}
			line.color = button === selected ? COLOR_SELECTED : changed ? COLOR_CHANGED : COLOR_LINE;
			this.queue(Host2DKind.Poly, line);
			this.queueButton(this.buttons[button], place, place.shape, padLeft + place.x, padTop + place.y, font, down);
			if (remap instanceof KeyboardRemap) {
				const key = this.keys[button];
				const side = key.layout(KEY_NAMES.get(remap.usages[button])!, callout, left, top, font, down, button === selected ? COLOR_SELECTED : changed ? COLOR_CHANGED : 0);
				if (callout.x !== AREA_WIDTH / 2) line.points[0] = side + (callout.x < AREA_WIDTH / 2 ? RING : -RING);
				this.frame.commandCount = key.queue(this.commandKinds, this.commandRefs, this.frame.commandCount);
				continue;
			}
			const action = remap.target(button);
			this.queueButton(this.actions[button], PAD_BUTTONS[action], FACE, left + callout.x, top + callout.y, font, down);
			if (changed) this.queueRing(this.changedRings[button], place, FACE, left + callout.x, top + callout.y, COLOR_CHANGED);
		}
		this.queueTextButton(this.reset);
		this.queueTextButton(this.back);
		if (selected < BUTTON_COUNT) {
			const place = PAD_BUTTONS[selected as Button], callout = CALLOUTS[selected as Button];
			this.queueRing(this.selectedRing, place, place.shape, padLeft + place.x, padTop + place.y, COLOR_SELECTED);
			if (!(remap instanceof KeyboardRemap)) this.queueRing(this.selectedActionRing, place, FACE, left + callout.x, top + callout.y, COLOR_SELECTED);
			if (this.choice >= 0) this.queueDialog(bounds, font, place);
		}
	}

	private queueDialog(bounds: Readonly<RectBounds>, font: BFont, button: PadButton): void {
		const { dialogBorder, dialogPanel, dialogTitle, choiceName, cancel, choice, asksKey } = this;
		const choicesHeight = asksKey ? 0 : CHOICES_HEIGHT;
		const width = CHOICES_WIDTH + 2 * PADDING;
		const height = font.lineHeight + choicesHeight + TextButton.HEIGHT + 2 * GAP + 2 * PADDING;
		// On the other side than the button, which stays in sight.
		const panelLeft = button.x < HALF_WIDTH ? bounds.right - width - GAP : bounds.left + GAP, panelTop = (bounds.top + bounds.bottom - height) >> 1;
		write_rect_bounds(dialogBorder.area, panelLeft - 1, panelTop - 1, panelLeft + width + 1, panelTop + height + 1);
		write_rect_bounds(dialogPanel.area, panelLeft, panelTop, panelLeft + width, panelTop + height);
		this.queue(Host2DKind.Rect, dialogBorder);
		this.queue(Host2DKind.Rect, dialogPanel);
		const left = panelLeft + PADDING, top = panelTop + PADDING + font.lineHeight + GAP;
		setLabelText(dialogTitle, asksKey ? `PRESS A KEY FOR ${button.name}` : `CHANGE ${button.name} TO`);
		dialogTitle.font = font;
		dialogTitle.x = left; dialogTitle.y = panelTop + PADDING;
		this.queue(Host2DKind.Glyphs, dialogTitle);
		if (!asksKey) for (let index = 0; index < CHOICES.length; index += 1) {
			const { x, y } = CHOICE_PLACES[index];
			this.queueButton(this.choices[index], PAD_BUTTONS[CHOICES[index]], FACE, left + x, top + y, font, false);
		}
		cancel.layout(left + CHOICES_WIDTH - cancel.width(font), top + choicesHeight + GAP, font, choice === CANCEL);
		this.queueTextButton(cancel);
		if (choice === CANCEL) return;
		this.queueRing(this.choiceRing, button, FACE, left + CHOICE_PLACES[choice].x, top + CHOICE_PLACES[choice].y, COLOR_SELECTED);
		setLabelText(choiceName, PAD_BUTTONS[CHOICES[choice]].name);
		choiceName.font = font;
		choiceName.x = left; choiceName.y = cancel.label.y;
		this.queue(Host2DKind.Glyphs, choiceName);
	}

	private queue(kind: Host2DKind, ref: Host2DRef): void {
		const at = this.frame.commandCount++;
		this.commandKinds[at] = kind; this.commandRefs[at] = ref;
	}
	private queueRing(image: HostImageRenderSubmission, button: PadButton, shape: Shape, x: number, y: number, color: number): void {
		image.imgid = shape.ring;
		image.colorize = color;
		turnImage(image, button, shape);
		placeImage(image, x - (shape.width >> 1) - RING, y - (shape.height >> 1) - RING);
		this.queue(Host2DKind.Img, image);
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
