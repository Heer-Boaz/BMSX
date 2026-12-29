import { create_rect_bounds, point_in_rect, write_rect_bounds, type RectBounds } from 'bmsx-common/rect';
import { INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT, InputControllerGamepadButtonBit as Button } from 'bmsx-machine/machine/devices/input/contracts';
import { Host2DKind, type Host2DCommandList, type Host2DRef } from 'bmsx-machine/render/host_overlay/commands';
import type { BFont } from 'bmsx-machine/render/shared/bitmap_font';
import { LAYER_2D_IDE } from 'bmsx-machine/render/shared/layers';
import { RectRenderKind, type GlyphRenderSubmission, type HostImageRenderSubmission, type RectRenderSubmission } from 'bmsx-machine/render/shared/submissions';
import type { GamepadPortRemap } from './input/gamepad_port_remap';
import type { ButtonMark } from './input/ui';
import { createIcon, createLabel, HostMarkedButton, ICON_SIZE, setLabelText, textWidth } from './marked_button';

const BUTTON_COUNT = INPUT_CONTROLLER_GAMEPAD_BUTTON_BIT_COUNT;
/** What the pointer is on: a button of the gamepad by its bit, or one of the two below it. */
export const enum GamepadViewTarget { None = -1, Reset = BUTTON_COUNT, Back }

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
const COLOR_SELECTED = 0xff5bc6ff, COLOR_HELD = 0xffffb030;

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
const PADDING = 6, GAP = 5, BLINK_FRAMES = 40;
const RESET_TEXT = 'RESET', BACK_TEXT = 'BACK', WAITING_TEXT = 'PRESS A BUTTON';

function placeImage(image: HostImageRenderSubmission, x: number, y: number): void {
	image.pos.x = x; image.pos.y = y;
}

/** The gamepad of one player, with on each button what it does in the game. */
export class HostGamepadView {
	/** The button that changes places, by where it is on the gamepad. */
	public selected = Button.A;
	public waiting = false;
	public hovered: number = GamepadViewTarget.None;
	private left = 0;
	private top = 0;
	private readonly panel: RectRenderSubmission = { kind: RectRenderKind.Fill, area: { ...create_rect_bounds(), z: 920 }, color: COLOR_PANEL, layer: LAYER_2D_IDE };
	private readonly hub: RectRenderSubmission = { kind: RectRenderKind.Fill, area: { ...create_rect_bounds(), z: 922 }, color: COLOR_HUB, layer: LAYER_2D_IDE };
	private readonly title = createLabel(921, COLOR_TITLE);
	private readonly name = createLabel(921, COLOR_TEXT);
	private readonly halves = [createIcon(921, 'pad_half'), createIcon(921, 'pad_half')];
	private readonly shapes: HostImageRenderSubmission[] = [];
	private readonly icons: HostImageRenderSubmission[] = [];
	private readonly labels: GlyphRenderSubmission[] = [];
	private readonly reset = new HostMarkedButton(921);
	private readonly back = new HostMarkedButton(921);
	private readonly commandKinds: Host2DKind[];
	private readonly commandRefs: Host2DRef[];
	private readonly firstLabel: number;
	private blinkFrames = 0;
	public readonly frame: Host2DCommandList & { commandCount: number };

	public constructor() {
		for (const half of this.halves) half.colorize = COLOR_WHITE;
		this.halves[1].flip.flip_h = true;
		for (let button = 0; button < BUTTON_COUNT; button += 1) {
			const { shape, flipH, flipV } = PAD_BUTTONS[button as Button];
			const image = createIcon(923, shape.imgid);
			image.flip.flip_h = flipH === true;
			image.flip.flip_v = flipV === true;
			this.shapes.push(image);
			this.icons.push(createIcon(924, 'pad_start'));
			this.labels.push(createLabel(924, COLOR_TEXT));
		}
		this.commandRefs = [this.panel, this.title, this.name, ...this.halves, this.hub, ...this.shapes];
		this.commandKinds = [Host2DKind.Rect, Host2DKind.Glyphs, Host2DKind.Glyphs, Host2DKind.Img, Host2DKind.Img, Host2DKind.Rect,
			...this.shapes.map(() => Host2DKind.Img)];
		this.firstLabel = this.commandRefs.length;
		this.frame = { commandKinds: this.commandKinds, commandRefs: this.commandRefs, commandCount: 0 };
	}

	public open(title: string): void {
		setLabelText(this.title, title);
		this.selected = Button.A;
	}

	/** To the nearest button that way; one straight ahead goes before one to the side. */
	public move(stepX: number, stepY: number): void {
		const from = PAD_BUTTONS[this.selected];
		let nearest = Infinity;
		for (let button = 0; button < BUTTON_COUNT; button += 1) {
			const { x, y } = PAD_BUTTONS[button as Button];
			const ahead = (x - from.x) * stepX + (y - from.y) * stepY;
			if (ahead <= 0) continue;
			const distance = ahead + 2 * Math.abs((x - from.x) * stepY + (y - from.y) * stepX);
			if (distance < nearest) {
				nearest = distance;
				this.selected = button;
			}
		}
	}

	/** The button to change places with comes next: the chosen one blinks until then. */
	public wait(waiting: boolean): void {
		this.waiting = waiting;
		this.blinkFrames = 0;
	}

	public targetAt(x: number, y: number): number {
		if (point_in_rect(x, y, this.reset.area)) return GamepadViewTarget.Reset;
		if (point_in_rect(x, y, this.back.area)) return GamepadViewTarget.Back;
		for (let button = 0; button < BUTTON_COUNT; button += 1) {
			const { shape } = PAD_BUTTONS[button as Button], { pos } = this.shapes[button];
			if (x >= pos.x && x < pos.x + shape.width && y >= pos.y && y < pos.y + shape.height) return button;
		}
		return GamepadViewTarget.None;
	}

	/** `held` are the buttons that are down on the gamepad. */
	public update(bounds: Readonly<RectBounds>, font: BFont, remap: GamepadPortRemap, held: number, reset: ButtonMark, back: ButtonMark): void {
		const { title, name, panel } = this;
		const width = PAD_WIDTH + 2 * PADDING;
		const height = font.lineHeight + PAD_HEIGHT + HostMarkedButton.HEIGHT + 2 * GAP + 2 * PADDING;
		const panelLeft = (bounds.left + bounds.right - width) >> 1, panelTop = (bounds.top + bounds.bottom - height) >> 1;
		write_rect_bounds(panel.area, panelLeft, panelTop, panelLeft + width, panelTop + height);
		this.left = panelLeft + PADDING;
		title.font = font;
		title.x = this.left; title.y = panelTop + PADDING;
		this.top = title.y + font.lineHeight + GAP;
		placeImage(this.halves[0], this.left, this.top + BODY_TOP);
		placeImage(this.halves[1], this.left + HALF_WIDTH, this.top + BODY_TOP);
		write_rect_bounds(this.hub.area, this.left + HUB.left, this.top + HUB.top, this.left + HUB.right, this.top + HUB.bottom);
		for (let button = 0; button < BUTTON_COUNT; button += 1) this.updateButton(button, font, remap.target(button), (held & (1 << button)) !== 0);

		const rowTop = panelTop + height - PADDING - HostMarkedButton.HEIGHT;
		setLabelText(name, this.waiting ? WAITING_TEXT : PAD_BUTTONS[remap.target(this.selected)].name);
		name.font = font;
		name.x = this.left; name.y = rowTop + ((HostMarkedButton.HEIGHT - font.lineHeight + 1) >> 1);
		const buttonsAt = this.firstLabel + BUTTON_COUNT;
		// While it waits, the keys of RESET and BACK are buttons like the others.
		this.frame.commandCount = this.waiting ? buttonsAt : buttonsAt + 2 * HostMarkedButton.COMMANDS;
		if (this.waiting) {
			this.blinkFrames += 1;
			return;
		}
		const backLeft = this.left + PAD_WIDTH - HostMarkedButton.width(font, back, textWidth(font, BACK_TEXT));
		const resetLeft = backLeft - GAP - HostMarkedButton.width(font, reset, textWidth(font, RESET_TEXT));
		this.reset.layoutText(resetLeft, rowTop, font, reset, RESET_TEXT, this.hovered === GamepadViewTarget.Reset);
		this.back.layoutText(backLeft, rowTop, font, back, BACK_TEXT, this.hovered === GamepadViewTarget.Back);
		this.reset.queue(this.commandKinds, this.commandRefs, buttonsAt);
		this.back.queue(this.commandKinds, this.commandRefs, buttonsAt + HostMarkedButton.COMMANDS);
	}

	/** The shape belongs to the place on the gamepad; its colour and what is on it come from what it does. */
	private updateButton(button: Button, font: BFont, target: Button, held: boolean): void {
		const place = PAD_BUTTONS[button], action = PAD_BUTTONS[target];
		const image = this.shapes[button], x = this.left + place.x, y = this.top + place.y;
		const selected = button === this.selected && this.blinkFrames % BLINK_FRAMES < BLINK_FRAMES * 5 / 8;
		placeImage(image, x - (place.shape.width >> 1), y - (place.shape.height >> 1));
		image.colorize = held ? COLOR_HELD : selected ? COLOR_SELECTED : action.color ?? COLOR_BUTTON;
		const color = held || selected ? COLOR_DARK : action.labelColor ?? COLOR_WHITE;
		const at = this.firstLabel + button;
		if (action.icon !== undefined) {
			const icon = this.icons[button];
			icon.imgid = action.icon;
			icon.colorize = color;
			placeImage(icon, x - (ICON_SIZE >> 1), y - (ICON_SIZE >> 1));
			this.commandKinds[at] = Host2DKind.Img; this.commandRefs[at] = icon;
		} else {
			const label = this.labels[button];
			setLabelText(label, action.label!);
			label.font = font;
			label.color = color;
			label.x = x - (textWidth(font, action.label!) >> 1); label.y = y - (font.lineHeight >> 1) + 1;
			this.commandKinds[at] = Host2DKind.Glyphs; this.commandRefs[at] = label;
		}
	}
}
