import type { HostUiInput } from './input/ui';
import type { HostMenuCanvas } from './menu_canvas';

/** One line of the menu. Up and down go from row to row; what left, right and A do is the row's own. */
export abstract class HostMenuRow {
	public abstract readonly height: number;
	public column = 0;
	public get columns(): number { return 1; }

	/** The player comes from the row next to it, where they were in a column. */
	public enter(column: number): void { this.column = Math.min(column, this.columns - 1); }
	public move(step: number): void { this.column = (this.column + step + this.columns) % this.columns; }
	public press(): void {}
	/** The mouse is over something that it can press. */
	public point(column: number): void { this.column = column; }
	/** Pressed and let go in the same place. */
	public click(column: number): void {
		this.column = column;
		this.press();
	}
	public pointerPressed(_column: number, _x: number): void {}
	/** While it stays down, wherever it goes. */
	public pointerMoved(_x: number): void {}
	/** Every frame while the player is on this row, before anything else they do there. `held`: A, or the pointer on what it pressed, is down. */
	public tick(_ui: HostUiInput, _nowMs: number, _held: boolean): void {}
	/** Undoes what the row is halfway through. False leaves the row. */
	public back(): boolean { return false; }
	/** The rest of the menu is back around a row that stood alone. */
	public soloEnded(): void {}
	/** Draws in this width, and marks what the pointer can press. */
	public abstract draw(canvas: HostMenuCanvas, left: number, top: number, width: number, focused: boolean): void;
}
