import { clamp } from 'bmsx-common/clamp';
import { InputControllerGamepadButtonBit as Button } from 'bmsx-machine/machine/devices/input/contracts';
import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import { HostPauseReason, type HostExecutionControl } from './execution_control';
import { HostOverlayOutcome, type HostOverlayMenu } from './host_overlay_menu';
import type { HostUiInput } from './input/ui';
import { MenuColor, type HostMenuCanvas } from './menu_canvas';
import { HostMenuRow } from './menu_row';
import type { HostPauseMenu } from './pause_menu';
import type { HostRewind } from './rewind';

const TRACK = 0, PLAY = 1;
const PLAY_WIDTH = 46;

/** The last minute of the game. Going back in it shows the game alone, with this row under it. */
export class HostRewindRow extends HostMenuRow {
	public readonly height = 26;
	private trackLeft = 0;
	private trackWidth = 1;
	/** The track as it was where the pointer took it. */
	private draggedLeft = 0;
	private draggedWidth = 1;
	private tenths = 0;
	private position = 'NOW';

	public constructor(
		private readonly overlay: HostOverlayMenu,
		private readonly menu: HostPauseMenu,
		private readonly runtime: Runtime,
		private readonly rewind: HostRewind,
		private readonly execution: HostExecutionControl,
	) { super(); }

	public override move(step: number): void {
		if (!this.rewind.available || !this.menu.solo && step > 0) return;
		this.menu.solo = true;
		this.rewind.seekTo(this.rewind.positionCycles + step * this.runtime.timing.cpuHz);
	}
	/** Plays from the moment that shows. */
	public override press(): void {
		if (!this.rewind.available) return;
		if (!this.menu.solo) {
			this.menu.solo = true;
			return;
		}
		this.execution.setPauseReason(HostPauseReason.Requested, false);
		this.overlay.dismiss(HostOverlayOutcome.Accept);
	}
	public override point(): void {}
	public override click(column: number): void {
		if (column === PLAY) this.press();
	}
	public override pointerPressed(column: number, x: number): void {
		if (column !== TRACK || !this.rewind.available) return;
		this.menu.solo = true;
		this.draggedLeft = this.trackLeft;
		this.draggedWidth = this.trackWidth;
		this.pointerMoved(x);
	}
	public override pointerMoved(x: number): void {
		if (!this.menu.solo) return;
		const { earliestCycles, latestCycles } = this.runtime.history;
		const fraction = clamp((x - this.draggedLeft) / this.draggedWidth, 0, 1);
		this.rewind.seekTo(earliestCycles + Math.trunc((latestCycles - earliestCycles) * fraction));
	}
	/** X plays the recording, and the shoulder buttons go a picture back or on. */
	public override tick(ui: HostUiInput): void {
		if (!this.menu.solo) return;
		const { rewind } = this;
		if (ui.buttonJustPressed(Button.X)) {
			if (!rewind.playing) this.execution.setPauseReason(HostPauseReason.Requested, false);
			rewind.togglePlayback();
			return;
		}
		const back = ui.buttonRepeatEdge(Button.LeftBumper), on = ui.buttonRepeatEdge(Button.RightBumper);
		if (back === on || rewind.seeking || rewind.playing) return;
		const direction = back ? -1 : 1;
		if (rewind.frameStepCycles(direction) !== rewind.positionCycles) rewind.stepFrame(direction);
	}
	public override soloEnded(): void { this.rewind.returnToPresent(); }

	public draw(canvas: HostMenuCanvas, left: number, top: number, width: number, focused: boolean): void {
		const { solo } = this.menu, { available, positionCycles } = this.rewind, { earliestCycles, latestCycles } = this.runtime.history;
		canvas.icon('menu_rewind', left + 2, top + 5, !available ? MenuColor.Off : focused ? MenuColor.Gold : MenuColor.Ink);
		const trackLeft = this.trackLeft = left + (solo ? 26 : 68);
		const trackWidth = this.trackWidth = left + width - trackLeft - (solo ? PLAY_WIDTH + 6 : 30);
		canvas.fill(trackLeft, top + 11, trackWidth, 4, MenuColor.Track);
		if (available) {
			const range = latestCycles - earliestCycles, gold = focused || solo;
			const played = range === 0 ? trackWidth : Math.round(trackWidth * (positionCycles - earliestCycles) / range);
			canvas.fill(trackLeft, top + 11, played, 4, gold ? MenuColor.Gold : MenuColor.Silver);
			canvas.fill(trackLeft, top + 14, played, 1, gold ? MenuColor.GoldEdge : MenuColor.SilverEdge);
			canvas.tile(trackLeft + played - 3, top + 5, 7, 16, MenuColor.Ink);
		}
		canvas.hit(TRACK, trackLeft - 8, top - 2, trackWidth + 16, 30);
		if (!solo) {
			canvas.text('REWIND', left + 24, top + 10, !available ? MenuColor.Off : focused ? MenuColor.Ink : MenuColor.Label);
			canvas.textRight('NOW', left + width - 2, top + 10, available ? MenuColor.Dim : MenuColor.Off);
			if (focused) canvas.ring(left, top + 1, width, 24);
			return;
		}
		const tenths = Math.trunc((latestCycles - positionCycles) * 10 / this.runtime.timing.cpuHz);
		if (tenths !== this.tenths) {
			this.tenths = tenths;
			this.position = tenths === 0 ? 'NOW' : `-${tenths / 10} S`;
		}
		canvas.text(this.position, trackLeft, top - 6, MenuColor.Ink);
		const playLeft = left + width - PLAY_WIDTH;
		canvas.tile(playLeft, top + 2, PLAY_WIDTH, 22, MenuColor.Gold);
		canvas.textIn('PLAY', playLeft, top + 9, PLAY_WIDTH, MenuColor.Dark);
		canvas.hit(PLAY, playLeft - 2, top - 2, PLAY_WIDTH + 4, 30);
	}
}
