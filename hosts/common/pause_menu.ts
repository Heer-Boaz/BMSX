import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import { InputControllerGamepadButtonBit as Button } from 'bmsx-machine/machine/devices/input/contracts';
import type { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import type { HostExecutionControl } from './execution_control';
import { HostOverlayOutcome, type HostMenuChoice, type HostMenuFrontendOptions, type HostOverlayMenu } from './host_overlay_menu';
import type { Input } from './input/manager';
import type { HostUiInput } from './input/ui';
import { HostKeyboardRow } from './keyboard_row';
import { HostMenuCanvas, MenuColor } from './menu_canvas';
import type { HostMenuRow } from './menu_row';
import { HostOnlineRow, HostSeatsRow } from './player_rows';
import { HostPowerRow } from './power_row';
import type { HostRewind } from './rewind';
import { HostRewindRow } from './rewind_row';
import { HostKeptSavesRow, HostQuickSaveRow } from './save_rows';
import type { HostSaves } from './saves';
import { HostButtonsRow, HostChoiceRow, HostCrtRow, HostEffectsRow, HostMetersRow, HostPictureRow, HostSoundRow, type HostMenuSwitch } from './setup_rows';

/** What the widest picture, of 256 pixels, has inside the edge that a television hides. */
const CONTENT_WIDTH = 230, SAFE_FRACTION = 0.05;
const BAR_HEIGHT = 33;
const PAGE_TITLE_HEIGHT = 24, CANCEL_SIZE = 24, SOLO_CONTENT_LEFT = 30;

/** The targets of the pointer that belong to no row. */
const BAR_ROW = 8, BACK_ROW = 9;
/** The column of BACK_ROW for the game above rows that take the place of the bar. */
const GAME = 1;
const ON_BAR = -1;

/** A place on the bar at the bottom, with the rows that stand above it while the player is there. */
type MenuPlace = {
	readonly icon: string;
	readonly label: string;
	/** Of the label: what is left of the bar is divided among the places. */
	readonly width: number;
	readonly rows: readonly HostMenuRow[];
	/** What A does here at once, rather than going to the rows. */
	readonly run: (() => void) | null;
	/** Up, too, goes to the first row. */
	readonly firstRowFirst: boolean;
};

/** Rows that take the place of the bar. */
export type HostMenuPage = {
	readonly title: string;
	readonly rows: readonly HostMenuRow[];
	readonly rowGap: number;
	/** Where B leads; null is the bar. */
	readonly parent: HostMenuPage | null;
	/** The row that opened it. */
	parentRow: number;
};

const SWITCH_VALUES = ['OFF', 'ON'] as const;
type CrtFlag = 'crt_postprocessing_enabled' | 'enable_noise' | 'enable_colorbleed' | 'enable_scanlines' | 'enable_blur' | 'enable_glow' | 'enable_fringing' | 'enable_aperture';
/** The filter itself, and its effects. */
const CRT_SWITCHES: readonly { readonly icon: string; readonly label: string; readonly setting: string; readonly flag: CrtFlag }[] = [
	{ icon: 'menu_crt', label: 'CRT', setting: 'crt', flag: 'crt_postprocessing_enabled' },
	{ icon: 'menu_noise', label: 'NOISE', setting: 'crt-noise', flag: 'enable_noise' },
	{ icon: 'menu_bleed', label: 'BLEED', setting: 'crt-color-bleed', flag: 'enable_colorbleed' },
	{ icon: 'menu_scanlines', label: 'SCANLINE', setting: 'crt-scanlines', flag: 'enable_scanlines' },
	{ icon: 'menu_blur', label: 'BLUR', setting: 'crt-blur', flag: 'enable_blur' },
	{ icon: 'menu_glow', label: 'GLOW', setting: 'crt-glow', flag: 'enable_glow' },
	{ icon: 'menu_fringing', label: 'FRINGING', setting: 'crt-fringing', flag: 'enable_fringing' },
	{ icon: 'menu_aperture', label: 'APERTURE', setting: 'crt-aperture', flag: 'enable_aperture' },
];
const EFFECTS_PER_ROW = 4;

/**
 * The menu over the stopped game: a bar of places along the bottom, and above it the rows of the place where the player is.
 * B goes one step back: from a row to the bar, and along the bar to PLAY.
 */
export class HostPauseMenu {
	private readonly places: MenuPlace[] = [];
	private readonly rewindRow: HostRewindRow;
	private readonly onlineRow: HostOnlineRow;
	private place!: MenuPlace;
	/** Null while the bar shows. */
	private page: HostMenuPage | null = null;
	private row = ON_BAR;
	private alone = false;
	/** Who presses what they see needs no ring to know where they are. */
	private showsFocus = false;

	public constructor(
		presenter: VideoPresenter,
		runtime: Runtime,
		input: Input,
		rewind: HostRewind,
		execution: HostExecutionControl,
		overlay: HostOverlayMenu,
		private readonly ui: HostUiInput,
		private readonly options: HostMenuFrontendOptions,
		saves: HostSaves | null,
		meters: readonly HostMenuSwitch[],
	) {
		const { sound, screen, overscan, online, canExit } = options, touch = options.touch !== null;
		this.rewindRow = new HostRewindRow(overlay, this, runtime, rewind, execution);
		this.onlineRow = new HostOnlineRow(options);
		const crt: HostMenuSwitch[] = CRT_SWITCHES.map(({ icon, label, setting, flag }) => ({
			icon, label, setting, values: SWITCH_VALUES,
			getIndex: () => presenter[flag] ? 1 : 0,
			setIndex: index => { presenter[flag] = index !== 0; },
		}));
		const pictureRows: HostMenuRow[] = [];
		const picture: HostMenuPage = { title: 'PICTURE', rows: pictureRows, rowGap: 2, parent: null, parentRow: 0 };
		const effects: HostMenuPage = { title: 'CRT EFFECTS', rowGap: 0, parent: picture, parentRow: 0, rows: [
			new HostEffectsRow(this, crt.slice(0, EFFECTS_PER_ROW), crt[0]), new HostEffectsRow(this, crt.slice(EFFECTS_PER_ROW), crt[0])] };
		pictureRows.push(new HostCrtRow(this, crt[0], effects));
		if (overscan !== null) pictureRows.push(new HostChoiceRow(this, 'menu_overscan', 'OVERSCAN', overscan, true));
		pictureRows.push(new HostMetersRow(this, meters));

		const setupRows: HostMenuRow[] = [new HostButtonsRow(overlay, this, input, options.touch)];
		if (screen !== null) setupRows.push(new HostChoiceRow(this, 'menu_screen', 'SCREEN', screen, false));
		if (sound !== null) setupRows.push(new HostSoundRow(this, sound));
		setupRows.push(new HostPictureRow(this, picture));

		this.addPlace('menu_continue', 'PLAY', 24, [this.rewindRow], () => overlay.dismiss(HostOverlayOutcome.Cancel));
		if (saves !== null) this.addPlace('menu_save', 'SAVES', 30, [new HostQuickSaveRow(overlay, saves, ui, touch), new HostKeptSavesRow(overlay, saves)], null, true);
		// The touch controls have a button of their own for it.
		if (!touch) this.addPlace('device_keyboard', 'KEYBOARD', 48, [new HostKeyboardRow(overlay)], () => overlay.openKeyboard());
		this.addPlace('menu_players', 'PLAYERS', 42, online === null ? [new HostSeatsRow(input)] : [new HostSeatsRow(input), this.onlineRow]);
		this.addPlace('menu_setup', 'SETUP', 30, setupRows);
		this.addPlace('menu_power', 'POWER', 30, [new HostPowerRow(overlay, canExit)]);
		this.reset();
		for (const choice of [...crt, sound, screen, overscan, options.touch]) if (choice !== null) this.restore(choice);
	}

	private addPlace(icon: string, label: string, width: number, rows: readonly HostMenuRow[], run: (() => void) | null = null, firstRowFirst = false): void {
		this.places.push({ icon, label, width, rows, run, firstRowFirst });
	}

	private restore(choice: HostMenuChoice): void {
		const saved = choice.setting === undefined ? null : this.options.settings?.load(choice.setting);
		if (typeof saved === 'number') choice.setIndex(saved);
	}
	/** Sets it, and remembers it for the next game. */
	public choose(choice: HostMenuChoice, index: number): void {
		choice.setIndex(index);
		if (choice.setting !== undefined) this.options.settings?.save(choice.setting, index);
	}

	/** Only the row where the player is shows, so that they can see what it does to the game. */
	public get solo(): boolean { return this.alone; }
	public set solo(solo: boolean) {
		if (solo === this.alone) return;
		this.alone = solo;
		if (!solo) this.rows[this.row].soloEnded();
	}
	/** The recording shows, rather than the stopped game. */
	public get rewinding(): boolean { return this.alone && this.rows[this.row] === this.rewindRow; }
	public get showsPlay(): boolean { return this.page === null && !this.alone && this.place === this.places[0]; }
	public get showsOnline(): boolean { return this.page === null && this.rows[this.row] === this.onlineRow; }

	/** Where the menu starts: PLAY, so that the button that opened it also leads back. */
	public reset(): void {
		this.alone = false;
		this.page = null;
		this.place = this.places[0];
		this.row = ON_BAR;
		this.showsFocus = this.options.touch === null;
	}
	public openRewind(): void {
		this.reset();
		this.goTo(0, 0);
		this.alone = true;
	}
	public openOnline(): void {
		this.reset();
		this.place = this.places.find(place => place.rows.includes(this.onlineRow))!;
		this.goTo(this.place.rows.indexOf(this.onlineRow), 0);
	}
	public openPage(page: HostMenuPage, column = 0): void {
		this.solo = false;
		page.parentRow = this.row;
		this.page = page;
		this.goTo(0, column);
	}

	private get rows(): readonly HostMenuRow[] { return this.page === null ? this.place.rows : this.page.rows; }
	private goTo(row: number, column: number): void {
		this.row = row;
		this.rows[row].enter(column);
	}

	public tickInput(canvas: HostMenuCanvas, nowMs: number): void {
		const { ui } = this;
		const target = ui.pointerValid ? canvas.targetAt(ui.pointerPosition.x, ui.pointerPosition.y) : -1;
		const clicked = ui.activatePointer(target), captured = ui.pointerCapture;
		if (this.row !== ON_BAR) {
			const held = ui.buttonPressed(Button.A) || captured === target && HostMenuCanvas.rowOf(target) === this.row;
			this.rows[this.row].tick(ui, nowMs, held);
		}
		if (ui.pointerChanged) this.tickPointer(target, captured, clicked);
		if (ui.pressedButtonsWord !== 0) this.showsFocus = true;
		if (ui.buttonJustPressed(Button.B)) this.back();
		else if (ui.buttonJustPressed(Button.A)) this.pressA();
		else if (ui.buttonRepeatEdge(Button.Left)) this.moveAlong(-1);
		else if (ui.buttonRepeatEdge(Button.Right)) this.moveAlong(1);
		else if (ui.buttonRepeatEdge(Button.Up)) this.moveUp();
		else if (ui.buttonRepeatEdge(Button.Down)) this.moveDown();
	}

	/** Whether the menu shows something to press here. */
	public covers(canvas: HostMenuCanvas, x: number, y: number): boolean {
		const target = canvas.targetAt(x, y);
		return target >= 0 && target !== HostMenuCanvas.target(BACK_ROW, GAME);
	}

	private tickPointer(target: number, captured: number, clicked: boolean): void {
		const { ui } = this, row = HostMenuCanvas.rowOf(target), column = HostMenuCanvas.columnOf(target);
		const onRow = target >= 0 && row < BAR_ROW;
		if (ui.pointerJustPressed) {
			this.showsFocus = false;
			if (!onRow) return;
			if (this.row !== row) this.goTo(row, column);
			this.rows[row].pointerPressed(column, ui.pointerPosition.x);
		} else if (captured >= 0) {
			if (HostMenuCanvas.rowOf(captured) === this.row) this.rows[this.row].pointerMoved(ui.pointerPosition.x);
		} else if (clicked) {
			if (row === BACK_ROW) this.back();
			else if (row === BAR_ROW) {
				this.place = this.places[column];
				this.row = ON_BAR;
				this.place.run?.();
			} else this.rows[row].click(column);
		} else if (onRow && !ui.pointerJustReleased) {
			// A mouse shows where it is, as the buttons do.
			this.showsFocus = true;
			if (this.row !== row) this.goTo(row, column);
			this.rows[row].point(column);
		}
	}

	private pressA(): void {
		if (this.row !== ON_BAR) this.rows[this.row].press();
		else if (this.place.run !== null) this.place.run();
		else this.goTo(0, 0);
	}
	private back(): void {
		const { page } = this;
		if (this.alone) this.solo = false;
		else if (page !== null) {
			this.page = page.parent;
			this.row = page.parentRow;
		} else if (this.row === ON_BAR) this.place = this.places[0];
		else if (!this.rows[this.row].back()) this.row = ON_BAR;
	}
	private moveAlong(step: number): void {
		if (this.row !== ON_BAR) this.rows[this.row].move(step);
		else this.place = this.places[(this.places.indexOf(this.place) + step + this.places.length) % this.places.length];
	}
	private moveUp(): void {
		if (this.row === ON_BAR) this.goTo(this.place.firstRowFirst ? 0 : this.rows.length - 1, 0);
		else this.moveTo(this.row - 1);
	}
	private moveDown(): void {
		if (this.row !== ON_BAR) this.moveTo(this.row + 1);
	}
	private moveTo(row: number): void {
		// Up and down do not throw away the moment that the player went back to.
		if (this.rewinding) return;
		this.solo = false;
		if (row >= 0 && row < this.rows.length) this.goTo(row, this.rows[this.row].column);
		else if (row >= 0 && this.page === null) this.row = ON_BAR;
	}

	public draw(canvas: HostMenuCanvas): void {
		const { logicalWidth: width, logicalHeight: height } = canvas.frame;
		const left = (width - CONTENT_WIDTH) >> 1, top = Math.round(height * SAFE_FRACTION), bottom = height - top;
		if (this.alone) this.drawSolo(canvas, left, bottom);
		else if (this.page !== null) this.drawPage(canvas, this.page, left, bottom);
		else this.drawBar(canvas, left, bottom);
	}

	/** In the corner that the menu leaves free. */
	public drawLogo(canvas: HostMenuCanvas): void {
		const { logicalWidth: width, logicalHeight: height } = canvas.frame;
		canvas.icon('menu_logo', (width - CONTENT_WIDTH) >> 1, Math.round(height * SAFE_FRACTION), MenuColor.Ink);
	}

	private drawSolo(canvas: HostMenuCanvas, left: number, bottom: number): void {
		const { row } = this, { height } = this.rows[row], top = bottom - height - 2, cancelTop = top + ((height - CANCEL_SIZE) >> 1);
		// The moment that shows is written over the rail.
		const windowTop = top - (this.rewinding ? 11 : 5);
		canvas.window(windowTop);
		canvas.row = BACK_ROW;
		canvas.hit(GAME, 0, 0, canvas.frame.logicalWidth, windowTop);
		canvas.tile(left, cancelTop, CANCEL_SIZE, CANCEL_SIZE, MenuColor.Tile);
		canvas.iconIn('menu_cancel', left, cancelTop, CANCEL_SIZE, CANCEL_SIZE, MenuColor.Ink);
		canvas.hit(0, left - 6, cancelTop - 6, CANCEL_SIZE + 10, CANCEL_SIZE + 16);
		this.drawRow(canvas, row, left + SOLO_CONTENT_LEFT, top, CONTENT_WIDTH - SOLO_CONTENT_LEFT);
	}

	private drawPage(canvas: HostMenuCanvas, page: HostMenuPage, left: number, bottom: number): void {
		let top = bottom - PAGE_TITLE_HEIGHT;
		for (const row of page.rows) top -= row.height + page.rowGap;
		canvas.window(top);
		canvas.row = BACK_ROW;
		canvas.hit(GAME, 0, 0, canvas.frame.logicalWidth, top);
		canvas.tile(left, top + 4, 20, 16, MenuColor.Tile);
		canvas.iconIn('menu_cancel', left, top + 4, 20, 16, MenuColor.Ink);
		canvas.hit(0, left - 8, top - 4, 40, 26);
		canvas.text(page.title, left + 28, top + 9, MenuColor.Ink);
		top += PAGE_TITLE_HEIGHT;
		for (let row = 0; row < page.rows.length; row += 1) {
			this.drawRow(canvas, row, left, top, CONTENT_WIDTH);
			top += page.rows[row].height + page.rowGap;
		}
	}

	private drawBar(canvas: HostMenuCanvas, left: number, bottom: number): void {
		const { places, rows } = this, barTop = bottom - BAR_HEIGHT;
		let top = barTop - 8;
		for (const row of rows) top -= row.height + 2;
		canvas.window(top);
		canvas.bar(barTop);
		top += 6;
		for (let row = 0; row < rows.length; row += 1) {
			this.drawRow(canvas, row, left, top, CONTENT_WIDTH);
			top += rows[row].height + 2;
		}
		canvas.row = BAR_ROW;
		let labels = 0;
		for (const place of places) labels += place.width;
		const gap = (CONTENT_WIDTH - labels) / places.length;
		let placeLeft = left;
		for (let index = 0; index < places.length; index += 1) {
			const { icon, label, width: labelWidth } = places[index], width = labelWidth + gap, x = Math.round(placeLeft), here = places[index] === this.place;
			const color = here ? MenuColor.Gold : MenuColor.Ink, tileWidth = Math.round(placeLeft + width) - x;
			if (here) canvas.tile(x + 1, barTop + 1, tileWidth - 2, 31, MenuColor.Tile);
			canvas.iconIn(icon, x, barTop + 2, tileWidth, 19, color);
			canvas.textIn(label, x, barTop + 22, tileWidth, color);
			if (here && this.row === ON_BAR && this.showsFocus) canvas.ring(x + 2, barTop + 2, tileWidth - 4, 29);
			canvas.hit(index, x, barTop - 2, tileWidth, canvas.frame.logicalHeight - barTop + 2);
			placeLeft += width;
		}
	}

	private drawRow(canvas: HostMenuCanvas, row: number, left: number, top: number, width: number): void {
		canvas.row = row;
		this.rows[row].draw(canvas, left, top, width, this.showsFocus && row === this.row);
	}
}
