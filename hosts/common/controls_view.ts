import { point_in_rect, write_rect_bounds, type RectBounds } from 'bmsx-common/rect';
import { InputControllerGamepadAxis, InputControllerGamepadButtonBit as Button } from 'bmsx-machine/machine/devices/input/contracts';
import { Host2DKind, type Host2DCommandList, type Host2DRef } from 'bmsx-machine/render/host_overlay/commands';
import type { BFont } from 'bmsx-machine/render/shared/bitmap_font';
import type { GlyphRenderSubmission, HostImageRenderSubmission } from 'bmsx-machine/render/shared/submissions';
import type { HostMenuValueOption } from './host_overlay_menu';
import type { GamepadSource } from './input/gamepad';
import { Input, type PlayerDevice } from './input/manager';
import type { HostUiInput } from './input/ui';
import { createIcon, createLabel, HostMarkedButton, setLabelText, textWidth } from './marked_button';
import { createRect } from './text_button';

const COLOR_PANEL = 0xe8070b10, COLOR_COLUMN = 0xff141c28, COLOR_TITLE = 0xff5bc6ff, COLOR_DEVICE = 0xffefefef, COLOR_HELD = 0xff5bc6ff;
const COLOR_DIM = 0xff6c6c6c, COLOR_ARROW = 0xffefefef;
const PADDING = 6, GAP = 5, COLUMN_WIDTH = 57, COLUMN_STEP = 61, AREA_WIDTH = (Input.PLAYERS_MAX - 1) * COLUMN_STEP + COLUMN_WIDTH;
const DEVICE_WIDTH = 25, DEVICE_HEIGHT = 13, ROW_HEIGHT = 16, ARROW_MARGIN = 4;
const LEFT = 1 << Button.Left, RIGHT = 1 << Button.Right;

/** What the pointer can be on: a button of the row below, or one of the devices. */
const BUTTONS = 0, TOUCH = 1, BACK = 2, FIRST_DEVICE = 3;

export const enum HostControlsAction { Stay, Back, Buttons, Touch }

function gamepadButtons({ buttons, axes }: GamepadSource): number {
	const x = axes[InputControllerGamepadAxis.LeftX];
	return buttons | (x <= -0.5 ? LEFT : 0) | (x >= 0.5 ? RIGHT : 0);
}

function createArrow(text: string): GlyphRenderSubmission {
	const label = createLabel(922, COLOR_ARROW);
	setLabelText(label, text);
	return label;
}

/** A column for every player, with the devices that play for them. Every device works for itself: left and right move it, A opens its buttons. */
export class HostControlsView {
	private hovered = -1;
	/** The pointer took the device to another player, so its release is no click. */
	private dragged = false;
	/** The player of the device that was used last. */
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
	private readonly devices: { icon: HostImageRenderSubmission; left: GlyphRenderSubmission; right: GlyphRenderSubmission }[] = [];
	private readonly buttons = new HostMarkedButton(921);
	private readonly touch = new HostMarkedButton(921);
	private readonly back = new HostMarkedButton(921);
	private devicesTop = 0;
	private readonly commandKinds: Host2DKind[] = [];
	private readonly commandRefs: Host2DRef[] = [];
	public readonly frame: Host2DCommandList & { commandCount: number } = { commandKinds: this.commandKinds, commandRefs: this.commandRefs, commandCount: 0 };

	public constructor(private readonly input: Input, private readonly touchOption: HostMenuValueOption | null) {
		setLabelText(this.title, 'CONTROLS');
	}

	/** The player whose buttons HostControlsAction.Buttons opens. */
	public get buttonsPlayer(): number { return this.lastPlayer; }

	public open(): void {
		this.held.clear();
	}

	public tickInput(ui: HostUiInput): HostControlsAction {
		const { playerDevices } = this.input;
		this.tickDevices(ui);
		const target = this.hovered = ui.pointerValid ? this.targetAt(ui.pointerPosition.x, ui.pointerPosition.y) : -1;
		if (ui.pointerJustPressed) this.dragged = false;
		const clicked = ui.activatePointer(target) && !this.dragged;
		playerDevices.forEach((device, index) => {
			if (ui.pointerCapturedBy(FIRST_DEVICE + index) && this.move(device, this.playerAt(ui.pointerPosition.x))) this.dragged = true;
		});
		if (clicked && target >= FIRST_DEVICE) this.lastPlayer = playerDevices[target - FIRST_DEVICE].playerIndex;
		if (ui.buttonJustPressed(Button.B) || clicked && target === BACK) return HostControlsAction.Back;
		if (this.touchOption !== null && (ui.buttonJustPressed(Button.X) || clicked && target === TOUCH)) return HostControlsAction.Touch;
		const asksButtons = ui.buttonJustPressed(Button.A) || clicked && (target === BUTTONS || target >= FIRST_DEVICE);
		return asksButtons && this.hasGamepad(this.lastPlayer) ? HostControlsAction.Buttons : HostControlsAction.Stay;
	}

	private tickDevices(ui: HostUiInput): void {
		for (const device of this.input.playerDevices) {
			const now = device.gamepad === null ? ui.keyboardButtonsWord : gamepadButtons(device.gamepad);
			const before = this.held.get(device), pressed = now & ~(before ?? now);
			this.held.set(device, now);
			if ((pressed & LEFT) !== 0) this.move(device, device.playerIndex - 1);
			if ((pressed & RIGHT) !== 0) this.move(device, device.playerIndex + 1);
			if ((before === undefined ? now : pressed) !== 0) this.lastPlayer = device.playerIndex;
		}
	}

	private move(device: PlayerDevice, player: number): boolean {
		if (player < 1 || player > Input.PLAYERS_MAX || player === device.playerIndex) return false;
		this.input.movePlayerDevice(device, player);
		return true;
	}

	private hasGamepad(player: number): boolean { return this.input.getPlayerInput(player).inputHandlers.gamepad.connected; }

	private playerAt(x: number): number {
		return Math.min(Input.PLAYERS_MAX, Math.max(1, Math.floor((x - this.columns[0].area.left) / COLUMN_STEP) + 1));
	}
	private targetAt(x: number, y: number): number {
		if (point_in_rect(x, y, this.back.area)) return BACK;
		if (this.touchOption !== null && point_in_rect(x, y, this.touch.area)) return TOUCH;
		if (this.hasGamepad(this.lastPlayer) && point_in_rect(x, y, this.buttons.area)) return BUTTONS;
		if (!point_in_rect(x, y, this.panel.area)) return -1;
		const row = Math.floor((y - this.devicesTop) / ROW_HEIGHT);
		return row >= 0 && this.input.playerDevices[row]?.playerIndex === this.playerAt(x) ? FIRST_DEVICE + row : -1;
	}

	public update(bounds: Readonly<RectBounds>, font: BFont, ui: HostUiInput): void {
		const { title, panel, hovered, touchOption } = this;
		const { playerDevices } = this.input;
		const columnHeight = GAP + font.lineHeight + playerDevices.length * ROW_HEIGHT + GAP;
		const width = AREA_WIDTH + 2 * PADDING, height = font.lineHeight + columnHeight + HostMarkedButton.HEIGHT + 2 * GAP + 2 * PADDING;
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
			const columnLeft = left + index * COLUMN_STEP, column = this.columns[index], player = this.players[index];
			write_rect_bounds(column.area, columnLeft, columnsTop, columnLeft + COLUMN_WIDTH, columnsBottom);
			player.font = font;
			player.color = playerDevices.some(({ playerIndex }) => playerIndex === index + 1) ? COLOR_TITLE : COLOR_DIM;
			player.x = columnLeft + ((COLUMN_WIDTH - textWidth(font, player.items as string)) >> 1); player.y = columnsTop + GAP;
			this.queue(Host2DKind.Rect, column);
			this.queue(Host2DKind.Glyphs, player);
		}
		playerDevices.forEach((device, index) => this.queueDevice(device, index, left, font));
		const rowTop = columnsBottom + GAP, backMark = ui.buttonMark(Button.B), buttonsMark = ui.buttonMark(Button.A);
		const backLeft = left + AREA_WIDTH - HostMarkedButton.width(font, backMark, textWidth(font, 'BACK'));
		this.back.layoutText(backLeft, rowTop, font, backMark, 'BACK', hovered === BACK);
		this.queueButton(this.back);
		if (this.hasGamepad(this.lastPlayer)) {
			const buttonsLeft = backLeft - GAP - HostMarkedButton.width(font, buttonsMark, textWidth(font, 'BUTTONS'));
			this.buttons.layoutText(buttonsLeft, rowTop, font, buttonsMark, 'BUTTONS', hovered === BUTTONS);
			this.queueButton(this.buttons);
		}
		if (touchOption !== null) {
			this.touch.layoutText(left, rowTop, font, ui.buttonMark(Button.X), `${touchOption.label}: ${touchOption.values[touchOption.getIndex()].label}`, hovered === TOUCH);
			this.queueButton(this.touch);
		}
	}

	/** The arrows show where the device can go. */
	private queueDevice(device: PlayerDevice, index: number, left: number, font: BFont): void {
		const { icon, left: leftArrow, right: rightArrow } = this.devices[index] ??= {
			icon: createIcon(922, 'device_gamepad'), left: createArrow('←'), right: createArrow('→') };
		const columnLeft = left + (device.playerIndex - 1) * COLUMN_STEP, top = this.devicesTop + index * ROW_HEIGHT + ((ROW_HEIGHT - DEVICE_HEIGHT + 1) >> 1);
		icon.imgid = device.icon;
		icon.colorize = (this.held.get(device) ?? 0) !== 0 || this.hovered === FIRST_DEVICE + index ? COLOR_HELD : COLOR_DEVICE;
		icon.pos.x = columnLeft + ((COLUMN_WIDTH - DEVICE_WIDTH) >> 1); icon.pos.y = top;
		this.queue(Host2DKind.Img, icon);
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
	private queueButton(button: HostMarkedButton): void {
		button.queue(this.commandKinds, this.commandRefs, this.frame.commandCount);
		this.frame.commandCount += HostMarkedButton.COMMANDS;
	}
}
