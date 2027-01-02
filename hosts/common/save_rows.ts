import type { HostBitmap } from 'bmsx-machine/render/host_overlay/bitmap';
import type { HostOverlayMenu } from './host_overlay_menu';
import { HOST_QUICK_SAVE_KEY_CODE } from './input/shortcuts';
import type { HostUiInput } from './input/ui';
import { MenuColor, type HostMenuCanvas } from './menu_canvas';
import { HostMenuRow } from './menu_row';
import { HostSaves } from './saves';

const QUICK_SAVE = 0, LOAD = 1, UNDO = 2;
const QUICK_WIDTH = 114, PICTURE_WIDTH = 54, PICTURE_LEFT = [0, 118, 176] as const, QUICK_HEIGHT = 30;
const SLOT_WIDTH = 36, SLOT_HEIGHT = 27;
/** The part of a picture that fits in a wide tile. */
const PICTURE_V0 = 0.13, PICTURE_V1 = 0.87;

/** One press saves this moment, and one goes back to it; after a load, one undoes that. */
export class HostQuickSaveRow extends HostMenuRow {
	public readonly height = 31;
	public constructor(
		private readonly overlay: HostOverlayMenu,
		private readonly saves: HostSaves,
		private readonly ui: HostUiInput,
		private readonly touch: boolean,
	) { super(); }

	public override get columns(): number { return this.saves.undoPicture === null ? 2 : 3; }
	public override press(): void {
		if (this.column === QUICK_SAVE) this.overlay.save(HostSaves.QUICK);
		else if (this.column === UNDO) this.overlay.undoLoad();
		else if (this.saves.pictures[HostSaves.QUICK] !== null) this.overlay.load(HostSaves.QUICK);
	}

	public draw(canvas: HostMenuCanvas, left: number, top: number, _width: number, focused: boolean): void {
		const here = focused && this.column === QUICK_SAVE;
		canvas.tile(left, top, QUICK_WIDTH, QUICK_HEIGHT, here ? MenuColor.Hot : MenuColor.Tile);
		canvas.iconIn('menu_save', left + 5, top, 24, QUICK_HEIGHT, MenuColor.Gold);
		canvas.text('QUICK SAVE', left + 38, top + (this.touch ? 12 : 7), MenuColor.Ink);
		if (!this.touch) canvas.text(this.ui.keyboardUsedLast ? HOST_QUICK_SAVE_KEY_CODE : 'SELECT+RB', left + 38, top + 18, MenuColor.Dim);
		if (here) canvas.ring(left, top, QUICK_WIDTH, QUICK_HEIGHT);
		canvas.hit(QUICK_SAVE, left - 2, top - 2, QUICK_WIDTH + 4, QUICK_HEIGHT + 4);
		this.drawPicture(canvas, LOAD, 'LOAD', this.saves.pictures[HostSaves.QUICK], left, top, focused);
		if (this.saves.undoPicture !== null) this.drawPicture(canvas, UNDO, 'UNDO', this.saves.undoPicture, left, top, focused);
	}
	private drawPicture(canvas: HostMenuCanvas, column: number, label: string, picture: HostBitmap | null, rowLeft: number, top: number, focused: boolean): void {
		const left = rowLeft + PICTURE_LEFT[column], here = focused && this.column === column;
		if (picture === null) {
			canvas.tile(left, top, PICTURE_WIDTH, QUICK_HEIGHT, MenuColor.Empty);
			canvas.textIn(label, left, top + 12, PICTURE_WIDTH, MenuColor.Off);
		} else {
			canvas.picture(picture, left, top, PICTURE_WIDTH, QUICK_HEIGHT, PICTURE_V0, PICTURE_V1);
			canvas.fill(left, top + 20, PICTURE_WIDTH, 10, MenuColor.Dark);
			canvas.textIn(label, left, top + 21, PICTURE_WIDTH, here ? MenuColor.Gold : MenuColor.Ink);
		}
		if (here) canvas.ring(left, top, PICTURE_WIDTH, QUICK_HEIGHT);
		canvas.hit(column, left - 2, top - 2, PICTURE_WIDTH + 4, QUICK_HEIGHT + 4);
	}
}

/** The saves to keep: the first place puts this moment in an empty slot, a picture goes back to it. */
export class HostKeptSavesRow extends HostMenuRow {
	public readonly height = 29;
	/** Every slot is taken: the player chooses the one that goes. */
	private replaces = false;
	public constructor(private readonly overlay: HostOverlayMenu, private readonly saves: HostSaves) { super(); }

	public override get columns(): number { return HostSaves.SLOTS; }
	public override enter(column: number): void {
		super.enter(column);
		this.replaces = false;
	}
	public override press(): void {
		// The first slot is the quick save's, which leaves that column to KEEP.
		if (this.column !== HostSaves.QUICK) {
			if (this.replaces) this.keep(this.column);
			else if (this.saves.pictures[this.column] !== null) this.overlay.load(this.column);
			return;
		}
		const empty = this.saves.pictures.indexOf(null, HostSaves.QUICK + 1);
		if (empty >= 0) this.keep(empty);
		else {
			this.replaces = !this.replaces;
			if (this.replaces) this.overlay.showNotice('CHOOSE ONE TO REPLACE');
		}
	}
	private keep(slot: number): void {
		this.replaces = false;
		this.overlay.save(slot);
	}
	public override back(): boolean {
		const { replaces } = this;
		this.replaces = false;
		return replaces;
	}

	public draw(canvas: HostMenuCanvas, left: number, top: number, width: number, focused: boolean): void {
		for (let column = 0; column < HostSaves.SLOTS; column += 1) {
			const slotLeft = left + Math.round(column * (width - SLOT_WIDTH) / (HostSaves.SLOTS - 1)), here = focused && this.column === column;
			const picture = this.saves.pictures[column];
			if (column === HostSaves.QUICK) {
				canvas.tile(slotLeft, top, SLOT_WIDTH, SLOT_HEIGHT, here ? MenuColor.Hot : MenuColor.Tile);
				canvas.textIn('+', slotLeft, top + 4, SLOT_WIDTH, MenuColor.Gold);
				canvas.textIn('KEEP', slotLeft, top + 15, SLOT_WIDTH, MenuColor.Ink);
			} else if (picture === null) canvas.tile(slotLeft, top, SLOT_WIDTH, SLOT_HEIGHT, MenuColor.Empty);
			else {
				canvas.picture(picture, slotLeft, top, SLOT_WIDTH, SLOT_HEIGHT, 0, 1);
				if (this.replaces) {
					canvas.fill(slotLeft + 6, top + 5, 24, 17, MenuColor.Dark);
					canvas.iconIn('menu_save', slotLeft, top, SLOT_WIDTH, SLOT_HEIGHT, MenuColor.Gold);
				}
			}
			if (here) canvas.ring(slotLeft, top, SLOT_WIDTH, SLOT_HEIGHT);
			canvas.hit(column, slotLeft - 1, top - 1, SLOT_WIDTH + 3, SLOT_HEIGHT + 3);
		}
	}
}
