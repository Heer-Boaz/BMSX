import { InputControllerGamepadAxis, InputControllerGamepadButtonBit as Button } from 'bmsx-machine/machine/devices/input/contracts';
import type { HostMenuFrontendOptions, HostMenuOnline } from './host_overlay_menu';
import type { GamepadSource } from './input/gamepad';
import { Input, PadOwner, type PlayerDevice } from './input/manager';
import type { HostUiInput } from './input/ui';
import { MenuColor, type HostMenuCanvas } from './menu_canvas';
import { HostMenuRow } from './menu_row';

const SEATS = Input.PLAYERS_MAX, SEAT_WIDTH = 54, SEAT_HEIGHT = 40, SEAT_STEP = 58;
const SEAT_LABELS = ['P1', 'P2', 'P3', 'P4'] as const;
/** The devices of a seat share this part of it. */
const DEVICES_TOP = 12, DEVICES_HEIGHT = 26;
/** What the pointer can take: after the seats, every device. */
const FIRST_DEVICE = SEATS;
const LEFT = 1 << Button.Left, RIGHT = 1 << Button.Right;

function gamepadButtons({ buttons, axes }: GamepadSource): number {
	const x = axes[InputControllerGamepadAxis.LeftX];
	return buttons | (x <= -0.5 ? LEFT : 0) | (x >= 0.5 ? RIGHT : 0);
}

/** The players of the machine, with the devices that play for them. Left and right of a device move that device. */
export class HostSeatsRow extends HostMenuRow {
	public readonly height = 42;
	/** The one that was used last, and that the pointer moves. */
	private device: PlayerDevice;
	/** The buttons that are down on each device. One that was held before the player came here does nothing. */
	private readonly held = new Map<PlayerDevice, number>();
	private left = 0;

	public constructor(private readonly input: Input) {
		super();
		this.device = input.playerDevices.at(-1);
	}

	public override enter(): void { this.held.clear(); }
	public override move(): void {}
	public override point(): void {}
	public override click(): void {}
	public override pointerPressed(column: number, x: number): void {
		if (column >= FIRST_DEVICE) this.device = this.input.playerDevices[column - FIRST_DEVICE];
		else this.pointerMoved(x);
	}
	public override pointerMoved(x: number): void {
		this.seat(this.device, Math.min(SEATS - 1, Math.max(0, Math.floor((x - this.left) / SEAT_STEP))));
	}
	public override tick(ui: HostUiInput): void {
		for (const device of this.input.playerDevices) {
			const now = device.gamepad === null ? ui.keyboardButtonsWord : gamepadButtons(device.gamepad);
			const before = this.held.get(device), pressed = now & ~(before ?? now);
			this.held.set(device, now);
			if ((before === undefined ? now : pressed) !== 0) this.device = device;
			if ((pressed & LEFT) !== 0) this.seat(device, this.nearest(device, -1));
			if ((pressed & RIGHT) !== 0) this.seat(device, this.nearest(device, 1));
		}
	}

	private seatOf(device: PlayerDevice): number { return this.input.padOfPlayer(device.playerIndex); }
	/** The nearest seat on one side of the device that takes it, or -1. */
	private nearest(device: PlayerDevice, step: number): number {
		for (let seat = this.seatOf(device) + step; seat >= 0 && seat < SEATS; seat += step) {
			if (this.input.seating.ownerOfPad(seat) === PadOwner.Here) return seat;
		}
		return -1;
	}
	/** A player at another host keeps their seat. */
	private seat(device: PlayerDevice, seat: number): void {
		const { seating } = this.input;
		if (seat < 0 || seat === this.seatOf(device) || seating.ownerOfPad(seat) !== PadOwner.Here) return;
		this.input.movePlayerDevice(device, seating.seatOfPad(seat) + 1);
	}

	public draw(canvas: HostMenuCanvas, left: number, top: number, _width: number, focused: boolean): void {
		const { playerDevices, seating } = this.input;
		// It may have been unplugged.
		if (!playerDevices.includes(this.device)) this.device = playerDevices.at(-1);
		this.left = left;
		for (let seat = 0; seat < SEATS; seat += 1) {
			const seatLeft = left + seat * SEAT_STEP, here = focused && this.seatOf(this.device) === seat;
			const elsewhere = seating.ownerOfPad(seat) === PadOwner.Elsewhere;
			let count = 0;
			for (const device of playerDevices) if (this.seatOf(device) === seat) count += 1;
			canvas.tile(seatLeft, top, SEAT_WIDTH, SEAT_HEIGHT, here ? MenuColor.Hot : MenuColor.Tile);
			canvas.textIn(SEAT_LABELS[seat], seatLeft, top + 4, SEAT_WIDTH, count > 0 || elsewhere ? MenuColor.Ink : MenuColor.Off);
			canvas.hit(seat, seatLeft - 2, top - 2, SEAT_WIDTH + 4, SEAT_HEIGHT + 4);
			if (elsewhere) canvas.textIn('ONLINE', seatLeft, top + 20, SEAT_WIDTH, MenuColor.Gold);
			else if (count > 0) this.drawDevices(canvas, seat, count, seatLeft, top + DEVICES_TOP);
			if (!here) continue;
			canvas.ring(seatLeft, top, SEAT_WIDTH, SEAT_HEIGHT);
			if (this.nearest(this.device, -1) >= 0) canvas.text('←', seatLeft + 2, top + 4, MenuColor.Ink);
			if (this.nearest(this.device, 1) >= 0) canvas.text('→', seatLeft + SEAT_WIDTH - 7, top + 4, MenuColor.Ink);
		}
	}
	/** One above the other, and in two columns when there are more. */
	private drawDevices(canvas: HostMenuCanvas, seat: number, count: number, left: number, top: number): void {
		const { playerDevices } = this.input, columns = count > 2 ? 2 : 1, rows = Math.ceil(count / columns);
		const width = SEAT_WIDTH / columns, height = Math.floor(DEVICES_HEIGHT / rows);
		let at = 0;
		for (let index = 0; index < playerDevices.length; index += 1) {
			const device = playerDevices[index];
			if (this.seatOf(device) !== seat) continue;
			const x = left + at % columns * width, y = top + Math.floor(at / columns) * height;
			canvas.iconIn(device.icon, x, y, width, height, device === this.device ? MenuColor.Gold : MenuColor.Ink);
			canvas.hit(FIRST_DEVICE + index, x, y, width, height);
			at += 1;
		}
	}
}

/** Playing with someone elsewhere: how things stand, and what A does about it. */
export class HostOnlineRow extends HostMenuRow {
	public readonly height = 34;
	public constructor(private readonly options: HostMenuFrontendOptions) { super(); }

	private get state(): HostMenuOnline { return this.options.online!; }
	public override press(): void { this.state.run(); }

	public draw(canvas: HostMenuCanvas, left: number, top: number, width: number, focused: boolean): void {
		const { icon, label, line } = this.state;
		canvas.tile(left, top, width, 32, focused ? MenuColor.Hot : MenuColor.Tile);
		if (focused) canvas.ring(left, top, width, 32);
		canvas.iconIn(icon, left + 12, top, 24, 32, MenuColor.Ink);
		canvas.text(label, left + 48, top + (line === null ? 12 : 7), MenuColor.Ink);
		if (line !== null) canvas.text(line, left + 48, top + 18, MenuColor.Gold);
		canvas.hit(0, left - 2, top - 2, width + 4, 36);
	}
}
