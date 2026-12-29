import { point_in_rect, write_rect_bounds, type RectBounds } from 'bmsx-common/rect';
import { InputControllerGamepadAxis, InputControllerGamepadButtonBit as Button } from 'bmsx-machine/machine/devices/input/contracts';
import { Host2DKind, type Host2DCommandList, type Host2DRef } from 'bmsx-machine/render/host_overlay/commands';
import type { BFont } from 'bmsx-machine/render/shared/bitmap_font';
import type { GlyphRenderSubmission, HostImageRenderSubmission } from 'bmsx-machine/render/shared/submissions';
import type { HostMenuValueOption } from './host_overlay_menu';
import type { GamepadSource } from './input/gamepad';
import { Input, type PlayerDevice } from './input/manager';
import type { HostUiInput } from './input/ui';
import { createIcon, createLabel, setLabelText, textWidth } from './marked_button';
import { createRect, TextButton } from './text_button';

const COLOR_PANEL = 0xe8070b10, COLOR_COLUMN = 0xff141c28, COLOR_TITLE = 0xff5bc6ff, COLOR_DEVICE = 0xffefefef, COLOR_HELD = 0xff5bc6ff;
const COLOR_DIM = 0xff6c6c6c, COLOR_ARROW = 0xffefefef;
const PADDING = 6, GAP = 5, COLUMN_WIDTH = 57, COLUMN_STEP = 61, AREA_WIDTH = (Input.PLAYERS_MAX - 1) * COLUMN_STEP + COLUMN_WIDTH;
const DEVICE_WIDTH = 25, DEVICE_HEIGHT = 13, ROW_HEIGHT = 16, ARROW_MARGIN = 4;
const LEFT = 1 << Button.Left, RIGHT = 1 << Button.Right;

/** What can be selected: the devices as a whole, then the buttons of each player by number, and the row below. */
const DEVICES = 0, TOUCH = Input.PLAYERS_MAX + 1, BACK = TOUCH + 1;
/** The pointer takes hold of one device. */
const FIRST_DEVICE = BACK + 1;

export const enum HostControlsAction { Stay, Back, Buttons }

function gamepadButtons({ buttons, axes }: GamepadSource): number {
	const x = axes[InputControllerGamepadAxis.LeftX];
	return buttons | (x <= -0.5 ? LEFT : 0) | (x >= 0.5 ? RIGHT : 0);
}

/** A column for every player, with the devices that play for them. Left and right on a device move that device. */
export class HostControlsView {
	private selected = DEVICES;
	/** The player of the device that was used last, whose buttons are the nearest ones below. */
	private lastPlayer = 1;
	/** The buttons that are down on each device. One that is held when the page opens or the device joins does nothing. */
	private readonly held = new Map<PlayerDevice, number>();
	private readonly panel = createRect(920, COLOR_PANEL);
	private readonly title = createLabel(921, COLOR_TITLE);
	private readonly columns = Array.from({ length: Input.PLAYERS_MAX }, () => createRect(921, COLOR_COLUMN));
	private readonly players = Array.from({ length: Input.PLAYERS_MAX }, (_, index) => {
		const label = createLabel(922, COLOR_TITLE);
		setLabelText(label, `PLAYER ${index + 1}`);
		return label;
	});
	private readonly buttons = Array.from({ length: Input.PLAYERS_MAX }, () => new TextButton(922, 'BUTTONS'));
	private readonly devices: { icon: HostImageRenderSubmission; left: GlyphRenderSubmission; right: GlyphRenderSubmission }[] = [];
	private readonly touch = new TextButton(921, '');
	private readonly back = new TextButton(921, 'BACK');
	private devicesTop = 0;
	private readonly commandKinds: Host2DKind[] = [];
	private readonly commandRefs: Host2DRef[] = [];
	public readonly frame: Host2DCommandList & { commandCount: number } = { commandKinds: this.commandKinds, commandRefs: this.commandRefs, commandCount: 0 };

	public constructor(private readonly input: Input, private readonly touchOption: HostMenuValueOption | null) {
		setLabelText(this.title, 'CONTROLS');
	}

	/** The player whose buttons HostControlsAction.Buttons opens. */
	public get selectedPlayer(): number { return this.selected; }

	/** From the menu, or back from the buttons of a player. */
	public open(selectedPlayer = DEVICES): void {
		this.selected = selectedPlayer;
		this.held.clear();
	}

	public tickInput(ui: HostUiInput): HostControlsAction {
		this.tickDevices(ui);
		const target = ui.pointerValid ? this.targetAt(ui.pointerPosition.x, ui.pointerPosition.y) : -1;
		const clicked = ui.activatePointer(target);
		if (target >= 0 && ui.pointerChanged) this.selected = target < FIRST_DEVICE ? target : DEVICES;
		this.input.playerDevices.forEach((device, index) => {
			if (ui.pointerCapturedBy(FIRST_DEVICE + index)) this.move(device, this.playerAt(ui.pointerPosition.x));
		});
		if (this.selected >= 1 && this.selected <= Input.PLAYERS_MAX && !this.hasGamepad(this.selected)) this.selected = DEVICES;
		if (ui.buttonJustPressed(Button.B)) return HostControlsAction.Back;
		if (ui.buttonRepeatEdge(Button.Up)) this.selectUp();
		if (ui.buttonRepeatEdge(Button.Down)) this.selectDown();
		if (this.selected !== DEVICES) {
			if (ui.buttonRepeatEdge(Button.Left)) this.selectBeside(-1);
			if (ui.buttonRepeatEdge(Button.Right)) this.selectBeside(1);
		}
		if (clicked) this.selected = target < FIRST_DEVICE ? target : DEVICES;
		else if (!ui.buttonJustPressed(Button.A)) return HostControlsAction.Stay;
		if (this.selected === DEVICES) return HostControlsAction.Stay;
		if (this.selected === BACK) return HostControlsAction.Back;
		if (this.selected !== TOUCH) return HostControlsAction.Buttons;
		const { touchOption } = this;
		touchOption!.setIndex((touchOption!.getIndex() + 1) % touchOption!.values.length);
		return HostControlsAction.Stay;
	}

	/** The devices of all players work the page together, but each one only moves itself. */
	private tickDevices(ui: HostUiInput): void {
		for (const device of this.input.playerDevices) {
			const now = device.gamepad === null ? ui.keyboardButtonsWord : gamepadButtons(device.gamepad);
			const pressed = now & ~(this.held.get(device) ?? now);
			this.held.set(device, now);
			if (pressed === 0) continue;
			if (this.selected === DEVICES) {
				if ((pressed & LEFT) !== 0) this.move(device, device.playerIndex - 1);
				if ((pressed & RIGHT) !== 0) this.move(device, device.playerIndex + 1);
			}
			this.lastPlayer = device.playerIndex;
		}
	}

	private move(device: PlayerDevice, player: number): void {
		if (player >= 1 && player <= Input.PLAYERS_MAX && player !== device.playerIndex) this.input.movePlayerDevice(device, player);
	}

	private hasGamepad(player: number): boolean { return this.input.getPlayerInput(player).inputHandlers.gamepad.connected; }

	/** The player with a gamepad who is nearest to this one, or DEVICES. */
	private nearestPlayer(from: number): number {
		for (let distance = 0; distance < Input.PLAYERS_MAX; distance += 1) {
			if (from - distance >= 1 && this.hasGamepad(from - distance)) return from - distance;
			if (from + distance <= Input.PLAYERS_MAX && this.hasGamepad(from + distance)) return from + distance;
		}
		return DEVICES;
	}
	private selectUp(): void {
		this.selected = this.selected >= TOUCH ? this.nearestPlayer(Input.PLAYERS_MAX) : DEVICES;
	}
	private selectDown(): void {
		const player = this.selected === DEVICES ? this.nearestPlayer(this.lastPlayer) : DEVICES;
		if (player !== DEVICES) this.selected = player;
		else if (this.selected < TOUCH) this.selected = BACK;
	}
	private selectBeside(step: number): void {
		if (this.selected >= TOUCH) {
			this.selected = step < 0 && this.touchOption !== null ? TOUCH : BACK;
			return;
		}
		for (let player = this.selected + step; player >= 1 && player <= Input.PLAYERS_MAX; player += step) {
			if (!this.hasGamepad(player)) continue;
			this.selected = player;
			return;
		}
	}

	private playerAt(x: number): number {
		return Math.min(Input.PLAYERS_MAX, Math.max(1, Math.floor((x - this.columns[0].area.left) / COLUMN_STEP) + 1));
	}
	private targetAt(x: number, y: number): number {
		if (point_in_rect(x, y, this.back.rect.area)) return BACK;
		if (this.touchOption !== null && point_in_rect(x, y, this.touch.rect.area)) return TOUCH;
		if (!point_in_rect(x, y, this.panel.area)) return -1;
		const player = this.playerAt(x);
		if (this.hasGamepad(player) && point_in_rect(x, y, this.buttons[player - 1].rect.area)) return player;
		const row = Math.floor((y - this.devicesTop) / ROW_HEIGHT);
		return row >= 0 && row < this.input.playerDevices.length ? FIRST_DEVICE + row : -1;
	}

	public update(bounds: Readonly<RectBounds>, font: BFont): void {
		const { title, panel, touch, back, selected, touchOption } = this;
		const { playerDevices } = this.input;
		const columnHeight = GAP + font.lineHeight + playerDevices.length * ROW_HEIGHT + TextButton.HEIGHT + 2 * GAP;
		const width = AREA_WIDTH + 2 * PADDING, height = font.lineHeight + columnHeight + TextButton.HEIGHT + 2 * GAP + 2 * PADDING;
		const panelLeft = (bounds.left + bounds.right - width) >> 1, panelTop = (bounds.top + bounds.bottom - height) >> 1;
		write_rect_bounds(panel.area, panelLeft, panelTop, panelLeft + width, panelTop + height);
		const left = panelLeft + PADDING, columnsTop = panelTop + PADDING + font.lineHeight + GAP, columnsBottom = columnsTop + columnHeight;
		this.devicesTop = columnsTop + GAP + font.lineHeight;
		title.font = font;
		title.x = left; title.y = panelTop + PADDING;

		this.frame.commandCount = 0;
		this.queue(Host2DKind.Rect, panel);
		this.queue(Host2DKind.Glyphs, title);
		for (let index = 0; index < Input.PLAYERS_MAX; index += 1) {
			const columnLeft = left + index * COLUMN_STEP, column = this.columns[index], player = this.players[index], buttons = this.buttons[index];
			write_rect_bounds(column.area, columnLeft, columnsTop, columnLeft + COLUMN_WIDTH, columnsBottom);
			player.font = font;
			player.color = playerDevices.some(({ playerIndex }) => playerIndex === index + 1) ? COLOR_TITLE : COLOR_DIM;
			player.x = columnLeft + ((COLUMN_WIDTH - textWidth(font, player.items as string)) >> 1); player.y = columnsTop + GAP;
			this.queue(Host2DKind.Rect, column);
			this.queue(Host2DKind.Glyphs, player);
			if (!this.hasGamepad(index + 1)) continue;
			buttons.layout(columnLeft + ((COLUMN_WIDTH - buttons.width(font)) >> 1), columnsBottom - GAP - TextButton.HEIGHT, font, selected === index + 1);
			this.queueTextButton(buttons);
		}
		playerDevices.forEach((device, index) => this.queueDevice(device, index, left, font));
		const rowTop = columnsBottom + GAP;
		if (touchOption !== null) {
			setLabelText(touch.label, `${touchOption.label}: ${touchOption.values[touchOption.getIndex()].label}`);
			touch.layout(left, rowTop, font, selected === TOUCH);
			this.queueTextButton(touch);
		}
		back.layout(left + AREA_WIDTH - back.width(font), rowTop, font, selected === BACK);
		this.queueTextButton(back);
	}

	/** The arrows show where the device can go. */
	private queueDevice(device: PlayerDevice, index: number, left: number, font: BFont): void {
		const { icon, left: leftArrow, right: rightArrow } = this.devices[index] ??= {
			icon: createIcon(922, 'device_gamepad'), left: createLabel(922, COLOR_ARROW), right: createLabel(922, COLOR_ARROW) };
		const columnLeft = left + (device.playerIndex - 1) * COLUMN_STEP, top = this.devicesTop + index * ROW_HEIGHT + ((ROW_HEIGHT - DEVICE_HEIGHT + 1) >> 1);
		icon.imgid = device.icon;
		icon.colorize = (this.held.get(device) ?? 0) !== 0 ? COLOR_HELD : COLOR_DEVICE;
		icon.pos.x = columnLeft + ((COLUMN_WIDTH - DEVICE_WIDTH) >> 1); icon.pos.y = top;
		this.queue(Host2DKind.Img, icon);
		if (this.selected !== DEVICES) return;
		setLabelText(leftArrow, '←'); setLabelText(rightArrow, '→');
		leftArrow.font = rightArrow.font = font;
		leftArrow.y = rightArrow.y = top + ((DEVICE_HEIGHT - font.lineHeight + 1) >> 1);
		leftArrow.x = columnLeft + ARROW_MARGIN; rightArrow.x = columnLeft + COLUMN_WIDTH - ARROW_MARGIN - textWidth(font, '→');
		if (device.playerIndex > 1) this.queue(Host2DKind.Glyphs, leftArrow);
		if (device.playerIndex < Input.PLAYERS_MAX) this.queue(Host2DKind.Glyphs, rightArrow);
	}

	private queue(kind: Host2DKind, ref: Host2DRef): void {
		const at = this.frame.commandCount++;
		this.commandKinds[at] = kind; this.commandRefs[at] = ref;
	}
	private queueTextButton(button: TextButton): void {
		this.queue(Host2DKind.Rect, button.rect);
		this.queue(Host2DKind.Glyphs, button.label);
	}
}
