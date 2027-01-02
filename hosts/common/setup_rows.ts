import type { HostMenuChoice, HostOverlayMenu } from './host_overlay_menu';
import type { Input, PlayerDevice } from './input/manager';
import { MenuColor, type HostMenuCanvas } from './menu_canvas';
import { HostMenuRow } from './menu_row';
import type { HostMenuPage, HostPauseMenu } from './pause_menu';

/** Where the values of a row start, after its icon and its name. */
const VALUES_LEFT = 80;

function drawName(canvas: HostMenuCanvas, icon: string, label: string, left: number, top: number, width: number, height: number, focused: boolean): void {
	if (focused) canvas.tile(left, top, width, height, MenuColor.Row);
	canvas.iconIn(icon, left, top, 26, height, focused ? MenuColor.Gold : MenuColor.Ink);
	canvas.text(label, left + 28, top + ((height - 8) >> 1), focused ? MenuColor.Ink : MenuColor.Label);
}
function drawValue(canvas: HostMenuCanvas, label: string, left: number, top: number, width: number, on: boolean, focused: boolean): void {
	canvas.tile(left, top + 1, width, 18, !on ? MenuColor.Tile : focused ? MenuColor.Gold : MenuColor.Silver);
	canvas.textIn(label, left, top + 6, width, on ? MenuColor.Dark : MenuColor.Dim);
}
/** Leads to a page of its own. */
function drawDoor(canvas: HostMenuCanvas, label: string, left: number, top: number, width: number, focused: boolean): void {
	canvas.tile(left, top + 1, width, 18, focused ? MenuColor.Hot : MenuColor.Tile);
	canvas.text(label, left + 6, top + 6, MenuColor.Ink);
	canvas.textRight('→', left + width - 5, top + 6, MenuColor.Ink);
	if (focused) canvas.ring(left, top + 1, width, 18);
}

/** One of some values: left and right go along them. */
export class HostChoiceRow extends HostMenuRow {
	public readonly height = 20;
	public constructor(
		private readonly menu: HostPauseMenu,
		private readonly icon: string,
		private readonly label: string,
		private readonly choice: HostMenuChoice,
		/** It changes the picture of the game, which then shows alone. */
		private readonly solo: boolean,
	) { super(); }

	public override move(step: number): void {
		const next = this.choice.getIndex() + step;
		if (next >= 0 && next < this.choice.values.length) this.choose(next);
	}
	public override press(): void {
		if (this.choice.values.length === 2) this.choose(1 - this.choice.getIndex());
	}
	public override point(): void {}
	public override click(column: number): void { this.choose(column); }
	private choose(index: number): void {
		this.menu.choose(this.choice, index);
		if (this.solo) this.menu.solo = true;
	}

	public draw(canvas: HostMenuCanvas, left: number, top: number, width: number, focused: boolean): void {
		const { values } = this.choice, step = Math.trunc((width - VALUES_LEFT) / values.length), index = this.choice.getIndex();
		drawName(canvas, this.icon, this.label, left, top, width, 20, focused);
		for (let value = 0; value < values.length; value += 1) {
			const valueLeft = left + VALUES_LEFT + value * step;
			drawValue(canvas, values[value], valueLeft, top, step - 2, value === index, focused);
			canvas.hit(value, valueLeft, top - 1, step, 22);
		}
	}
}

/** A bar for every step of the volume. */
export class HostSoundRow extends HostMenuRow {
	private static readonly BAR_WIDTH = 26;
	private static readonly BAR_STEP = 28;
	public readonly height = 23;
	private barsLeft = 0;
	public constructor(private readonly menu: HostPauseMenu, private readonly choice: HostMenuChoice) { super(); }

	public override move(step: number): void {
		const next = this.choice.getIndex() + step;
		if (next >= 0 && next < this.choice.values.length) this.menu.choose(this.choice, next);
	}
	public override click(): void {}
	public override pointerPressed(_column: number, x: number): void { this.pointerMoved(x); }
	public override pointerMoved(x: number): void {
		const index = Math.min(this.choice.values.length - 1, Math.max(0, Math.ceil((x - this.barsLeft) / HostSoundRow.BAR_STEP)));
		if (index !== this.choice.getIndex()) this.menu.choose(this.choice, index);
	}

	public draw(canvas: HostMenuCanvas, left: number, top: number, width: number, focused: boolean): void {
		const { values } = this.choice, index = this.choice.getIndex();
		drawName(canvas, 'menu_volume', 'SOUND', left, top, width, 23, focused);
		this.barsLeft = left + VALUES_LEFT;
		for (let bar = 1; bar < values.length; bar += 1) {
			const height = 4 + bar * 4;
			canvas.tile(this.barsLeft + (bar - 1) * HostSoundRow.BAR_STEP, top + 21 - height, HostSoundRow.BAR_WIDTH, height,
				bar > index ? MenuColor.Tile : focused ? MenuColor.Gold : MenuColor.Silver);
		}
		canvas.textRight(values[index], left + width - 5, top + 8, MenuColor.Ink);
		canvas.hit(0, left, top - 1, width, 25);
	}
}

/** What the buttons of the gamepad and the keys do in the game. The touch controls have a choice of their own before that. */
export class HostButtonsRow extends HostMenuRow {
	public readonly height = 20;
	/** The gamepad that was used last. */
	private gamepad: PlayerDevice | null = null;
	/** What leads to a page: the gamepad when there is one, and the keyboard where that plays. */
	private readonly doors: PlayerDevice[] = [];
	private readonly values: readonly string[];

	public constructor(
		private readonly overlay: HostOverlayMenu,
		private readonly menu: HostPauseMenu,
		private readonly input: Input,
		private readonly touch: HostMenuChoice | null,
	) {
		super();
		this.values = touch === null ? [] : touch.values;
		this.findDoors();
	}

	public override get columns(): number { return this.values.length + this.doors.length; }
	public override press(): void {
		const door = this.column - this.values.length;
		if (door < 0) this.menu.choose(this.touch!, this.column);
		else this.overlay.editButtons(this.doors[door]);
	}

	private findDoors(): void {
		const { playerDevices } = this.input;
		if (this.gamepad !== null && !playerDevices.includes(this.gamepad)) this.gamepad = null;
		for (const device of playerDevices) if (device.gamepad !== null && (this.gamepad === null || device.gamepad.buttons !== 0)) this.gamepad = device;
		this.doors.length = 0;
		if (this.gamepad !== null) this.doors.push(this.gamepad);
		if (this.touch === null) this.doors.push(this.input.keyboardDevice);
		this.column = Math.min(this.column, this.columns - 1);
	}

	public draw(canvas: HostMenuCanvas, left: number, top: number, width: number, focused: boolean): void {
		this.findDoors();
		const { values, doors, touch, columns } = this, step = Math.trunc((width - VALUES_LEFT) / columns);
		drawName(canvas, doors[0].icon, 'BUTTONS', left, top, width, 20, focused);
		for (let column = 0; column < columns; column += 1) {
			const cellLeft = left + VALUES_LEFT + column * step, here = focused && this.column === column;
			if (column < values.length) {
				drawValue(canvas, values[column], cellLeft, top, step - 2, touch!.getIndex() === column, here);
				if (here) canvas.ring(cellLeft, top + 1, step - 2, 18);
			} else drawDoor(canvas, touch !== null ? 'EDIT' : doors[column].gamepad === null ? 'KEYBOARD' : 'GAMEPAD', cellLeft, top, step - 2, here);
			canvas.hit(column, cellLeft, top - 1, step, 22);
		}
	}
}

/** The way to everything about the picture. */
export class HostPictureRow extends HostMenuRow {
	public readonly height = 20;
	public constructor(private readonly menu: HostPauseMenu, private readonly page: HostMenuPage) { super(); }

	public override press(): void { this.menu.openPage(this.page); }

	public draw(canvas: HostMenuCanvas, left: number, top: number, width: number, focused: boolean): void {
		canvas.tile(left, top, width, 20, focused ? MenuColor.Hot : MenuColor.Tile);
		canvas.iconIn('menu_display', left, top, 26, 20, focused ? MenuColor.Gold : MenuColor.Ink);
		canvas.text('PICTURE', left + 28, top + 6, MenuColor.Ink);
		canvas.textRight('CRT  OVERSCAN', left + width - 18, top + 6, MenuColor.Dim);
		canvas.textRight('→', left + width - 5, top + 6, MenuColor.Ink);
		if (focused) canvas.ring(left, top, width, 20);
		canvas.hit(0, left - 2, top - 1, width + 4, 22);
	}
}

const CRT_OFF = 0, CRT_ON = 1, CRT_EFFECTS = 2;

/** The filter off or on, and next to ON the page with its effects. Going to or from that page changes nothing. */
export class HostCrtRow extends HostMenuRow {
	public readonly height = 20;
	private atDoor = false;
	public constructor(private readonly menu: HostPauseMenu, private readonly filter: HostMenuChoice, private readonly effects: HostMenuPage) { super(); }

	public override enter(): void { this.atDoor = false; }
	public override move(step: number): void {
		const index = this.filter.getIndex();
		if (this.atDoor) this.atDoor = step > 0;
		else if (step > 0 && index === CRT_ON) this.openDoor();
		else if (index + step === CRT_OFF || index + step === CRT_ON) this.choose(index + step);
	}
	public override press(): void {
		// The filter itself comes first there, and was just set here.
		if (this.atDoor) this.menu.openPage(this.effects, 1);
		else this.choose(1 - this.filter.getIndex());
	}
	public override point(): void {}
	public override click(column: number): void {
		if (column === CRT_EFFECTS) {
			this.openDoor();
			this.press();
		} else {
			this.atDoor = false;
			this.choose(column);
		}
	}
	private openDoor(): void {
		this.atDoor = true;
		this.menu.solo = false;
	}
	private choose(index: number): void {
		this.menu.choose(this.filter, index);
		this.menu.solo = true;
	}

	public draw(canvas: HostMenuCanvas, left: number, top: number, width: number, focused: boolean): void {
		// Alone, the row stands beside the button that brings the others back.
		const { solo } = this.menu, valueLeft = left + (solo ? 52 : VALUES_LEFT), step = solo ? 32 : 36, doorLeft = valueLeft + 2 * step;
		drawName(canvas, 'menu_crt', 'CRT', left, top, width, 20, focused);
		for (let value = CRT_OFF; value <= CRT_ON; value += 1) {
			drawValue(canvas, this.filter.values[value], valueLeft + value * step, top, step - 2, this.filter.getIndex() === value, focused && !this.atDoor);
			canvas.hit(value, valueLeft + value * step, top - 1, step, 22);
		}
		drawDoor(canvas, 'EFFECTS', doorLeft, top, left + width - 2 - doorLeft, focused && this.atDoor);
		canvas.hit(CRT_EFFECTS, doorLeft, top - 1, left + width - doorLeft, 22);
	}
}

export type HostMenuSwitch = HostMenuChoice & { readonly icon: string; readonly label: string };

/** Tiles that A turns on and off. */
export class HostEffectsRow extends HostMenuRow {
	private static readonly GAP = 4;
	public readonly height = 33;
	public constructor(
		private readonly menu: HostPauseMenu,
		private readonly switches: readonly HostMenuSwitch[],
		/** While it is off the others do nothing, but can still be set. */
		private readonly master: HostMenuSwitch,
	) { super(); }

	public override get columns(): number { return this.switches.length; }
	public override press(): void {
		const pressed = this.switches[this.column];
		this.menu.choose(pressed, 1 - pressed.getIndex());
	}

	public draw(canvas: HostMenuCanvas, left: number, top: number, width: number, focused: boolean): void {
		const { switches, master } = this, tileWidth = Math.floor((width - 3 * HostEffectsRow.GAP) / 4);
		for (let index = 0; index < switches.length; index += 1) {
			const { icon, label } = switches[index], tileLeft = left + index * (tileWidth + HostEffectsRow.GAP), on = switches[index].getIndex() !== 0;
			const idle = switches[index] !== master && master.getIndex() === 0;
			const color = on && !idle ? MenuColor.Dark : MenuColor.Dim;
			canvas.tile(tileLeft, top, tileWidth, 30, !on ? MenuColor.Empty : idle ? MenuColor.Idle : MenuColor.Silver);
			canvas.iconIn(icon, tileLeft, top + 1, tileWidth, 18, color);
			canvas.textIn(label, tileLeft, top + 20, tileWidth, color);
			if (focused && this.column === index) canvas.ring(tileLeft, top, tileWidth, 30);
			canvas.hit(index, tileLeft - 2, top - 1, tileWidth + 4, 33);
		}
	}
}

/** What the host itself can show over the game. */
export class HostMetersRow extends HostMenuRow {
	public readonly height = 20;
	public constructor(private readonly menu: HostPauseMenu, private readonly meters: readonly HostMenuSwitch[]) { super(); }

	public override get columns(): number { return this.meters.length; }
	public override press(): void {
		const pressed = this.meters[this.column];
		this.menu.choose(pressed, 1 - pressed.getIndex());
	}

	public draw(canvas: HostMenuCanvas, left: number, top: number, width: number, focused: boolean): void {
		const { meters } = this, step = Math.trunc((width - VALUES_LEFT) / meters.length);
		canvas.iconIn('menu_fps', left, top, 26, 20, MenuColor.Dim);
		canvas.text('SHOW', left + 28, top + 6, MenuColor.Dim);
		for (let index = 0; index < meters.length; index += 1) {
			const tileLeft = left + VALUES_LEFT + index * step, on = meters[index].getIndex() !== 0;
			canvas.tile(tileLeft, top + 1, step - 2, 18, on ? MenuColor.Silver : MenuColor.Empty);
			canvas.textIn(meters[index].label, tileLeft, top + 6, step - 2, on ? MenuColor.Dark : MenuColor.Dim);
			if (focused && this.column === index) canvas.ring(tileLeft, top + 1, step - 2, 18);
			canvas.hit(index, tileLeft, top - 1, step, 22);
		}
	}
}
