import type { HostOverlayMenu } from './host_overlay_menu';
import { MenuColor, type HostMenuCanvas } from './menu_canvas';
import { HostMenuRow } from './menu_row';

const WIDTH = 170;

/** Says how the on-screen keyboard opens without the menu. */
export class HostKeyboardRow extends HostMenuRow {
	public readonly height = 22;
	public constructor(private readonly overlay: HostOverlayMenu) { super(); }

	public override press(): void { this.overlay.openKeyboard(); }

	public draw(canvas: HostMenuCanvas, left: number, top: number, width: number, focused: boolean): void {
		const tileLeft = left + ((width - WIDTH) >> 1);
		canvas.tile(tileLeft, top, WIDTH, 22, focused ? MenuColor.Hot : MenuColor.Tile);
		canvas.text('OPEN KEYBOARD', tileLeft + 10, top + 8, MenuColor.Ink);
		canvas.textRight('SELECT+X', tileLeft + WIDTH - 10, top + 8, MenuColor.Dim);
		if (focused) canvas.ring(tileLeft, top, WIDTH, 22);
		canvas.hit(0, tileLeft - 2, top - 4, WIDTH + 4, 30);
	}
}
