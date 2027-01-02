import { HostMenuInput, type HostOverlayMenu } from './host_overlay_menu';
import type { HostUiInput } from './input/ui';
import { MenuColor, type HostMenuCanvas } from './menu_canvas';
import { HostMenuRow } from './menu_row';

const WIDTH = 113, STEP = WIDTH + 4, HOLD_MS = 800;
type PowerAction = { readonly icon: string; readonly label: string; readonly action: HostMenuInput.RebootSystem | HostMenuInput.ExitGame };

/** What ends the game asks no question, but takes a moment: a press by mistake does nothing. */
export class HostPowerRow extends HostMenuRow {
	public readonly height = 22;
	private readonly actions: PowerAction[] = [{ icon: 'menu_reboot', label: 'HOLD TO REBOOT', action: HostMenuInput.RebootSystem }];
	/** Since when it is held, or -1. */
	private heldSinceMs = -1;
	/** Pressed after the last tick, so that the time starts at the next. */
	private pressed = false;
	private nowMs = 0;

	public constructor(private readonly overlay: HostOverlayMenu, canExit: boolean) {
		super();
		if (canExit) this.actions.push({ icon: 'menu_exit', label: 'HOLD TO EXIT', action: HostMenuInput.ExitGame });
	}
	public override get columns(): number { return this.actions.length; }

	public override enter(column: number): void {
		super.enter(column);
		this.letGo();
	}
	public override move(step: number): void {
		super.move(step);
		this.letGo();
	}
	public override point(column: number): void { if (column !== this.column) this.enter(column); }
	private letGo(): void {
		this.pressed = false;
		this.heldSinceMs = -1;
	}
	public override press(): void { this.pressed = true; }
	public override click(): void {}
	public override pointerPressed(column: number): void {
		this.column = column;
		this.press();
	}
	public override tick(_ui: HostUiInput, nowMs: number, held: boolean): void {
		this.nowMs = nowMs;
		if (!held) this.letGo();
		else if (this.pressed) {
			this.pressed = false;
			this.heldSinceMs = nowMs;
		} else if (this.heldSinceMs >= 0 && nowMs - this.heldSinceMs >= HOLD_MS) this.overlay.finish(this.actions[this.column].action);
	}

	public draw(canvas: HostMenuCanvas, left: number, top: number, width: number, focused: boolean): void {
		const { actions } = this, firstLeft = left + width - actions.length * STEP + STEP - WIDTH;
		for (let index = 0; index < actions.length; index += 1) {
			const { icon, label } = actions[index], tileLeft = firstLeft + index * STEP, here = index === this.column;
			const held = here && this.heldSinceMs >= 0 ? (this.nowMs - this.heldSinceMs) / HOLD_MS : 0;
			canvas.tile(tileLeft, top, WIDTH, 22, here && (focused || held > 0) ? MenuColor.Hot : MenuColor.Tile);
			if (held > 0) canvas.tile(tileLeft, top, Math.max(2, Math.round(WIDTH * held)), 22, MenuColor.Gold);
			canvas.iconIn(icon, tileLeft + 3, top, 20, 22, held > 0.2 ? MenuColor.Dark : MenuColor.Ink);
			canvas.text(label, tileLeft + 26, top + 8, held > 0.6 ? MenuColor.Dark : MenuColor.Ink);
			if (here && focused) canvas.ring(tileLeft, top, WIDTH, 22);
			canvas.hit(index, tileLeft - 2, top - 4, WIDTH + 4, 30);
		}
	}
}
