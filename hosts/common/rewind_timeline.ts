import { clamp } from 'bmsx-common/clamp';
import { create_rect_bounds, point_in_rect, write_rect_bounds } from 'bmsx-common/rect';
import { Host2DKind, type Host2DRef, type Host2DCommandList } from 'bmsx-machine/render/host_overlay/commands';
import type { BFont } from 'bmsx-machine/render/shared/bitmap_font';
import { LAYER_2D_IDE } from 'bmsx-machine/render/shared/layers';
import { RectRenderKind, type RectRenderSubmission } from 'bmsx-machine/render/shared/submissions';
import type { ButtonMark } from './input/ui';
import { createLabel, HostMarkedButton, setLabelText } from './marked_button';

const enum TimelineRect { Panel, Track, Fill, Cursor }
export const enum TimelineAction { None = -1, Seek, Playback, Resume, Cancel }

const COLOR_PANEL = 0xe8070b10;
const COLOR_TRACK = 0xff46525e;
const COLOR_ACCENT = 0xff5bc6ff;
const COLOR_TEXT = 0xffefefef;
const BUTTON_GAP = 5;

/** Published owner state in machine cycles; this view never runs or restores the machine. */
export type TimelineState = {
	earliestCycles: number; latestCycles: number; positionCycles: number; cpuHz: number;
	seeking: boolean; playing: boolean; hoveredAction: TimelineAction;
};

/** The timeline and its buttons: play or pause, continue from here, and back to now. */
export class HostRewindTimeline {
	public static readonly HEIGHT = 34;
	private readonly seekHitRect = create_rect_bounds();
	private readonly rects: RectRenderSubmission[];
	private readonly position = createLabel(923, COLOR_TEXT);
	private readonly buttons = [new HostMarkedButton(921), new HostMarkedButton(921), new HostMarkedButton(921)];
	private readonly commandKinds: Host2DKind[];
	private readonly commandRefs: Host2DRef[];
	public readonly frame: Host2DCommandList;
	public readonly state: TimelineState = { earliestCycles: 0, latestCycles: 0, positionCycles: 0, cpuHz: 1,
		seeking: false, playing: false, hoveredAction: TimelineAction.None };
	private offsetTenths = -1;

	public constructor() {
		this.rects = [COLOR_PANEL, COLOR_TRACK, COLOR_ACCENT, COLOR_TEXT].map((color, index) => ({
			kind: RectRenderKind.Fill, area: { left: 0, top: 0, right: 0, bottom: 0, z: 920 + index }, color, layer: LAYER_2D_IDE }));
		this.commandKinds = [...this.rects.map(() => Host2DKind.Rect), Host2DKind.Glyphs];
		this.commandRefs = [...this.rects, this.position];
		this.frame = { commandKinds: this.commandKinds, commandRefs: this.commandRefs,
			commandCount: this.commandKinds.length + this.buttons.length * HostMarkedButton.COMMANDS };
	}
	public selectAt(x: number, y: number): TimelineAction {
		if (point_in_rect(x, y, this.seekHitRect)) return TimelineAction.Seek;
		for (let index = 0; index < this.buttons.length; index += 1) {
			if (point_in_rect(x, y, this.buttons[index].area)) return TimelineAction.Playback + index;
		}
		return TimelineAction.None;
	}
	public cyclesAt(x: number): number {
		const track = this.rects[TimelineRect.Track].area;
		const offset = clamp(x, track.left, track.right) - track.left;
		return this.state.earliestCycles + Math.trunc((this.state.latestCycles - this.state.earliestCycles) * offset / (track.right - track.left));
	}
	public update(left: number, top: number, right: number, font: BFont, playback: ButtonMark, resume: ButtonMark, cancel: ButtonMark): void {
		const { state, rects, position } = this;
		const range = state.latestCycles - state.earliestCycles;
		const offsetTenths = Math.trunc((state.latestCycles - state.positionCycles) * 10 / state.cpuHz);
		if (offsetTenths !== this.offsetTenths) {
			this.offsetTenths = offsetTenths;
			setLabelText(position, offsetTenths === 0 ? 'NOW' : '-' + (offsetTenths / 10).toFixed(1) + 'S');
		}
		const trackLeft = left + 6, trackRight = right - 6, trackTop = top + 7;
		write_rect_bounds(rects[TimelineRect.Panel].area, left, top, right, top + HostRewindTimeline.HEIGHT);
		write_rect_bounds(rects[TimelineRect.Track].area, trackLeft, trackTop, trackRight, trackTop + 3);
		write_rect_bounds(this.seekHitRect, trackLeft - 3, trackTop - 3, trackRight + 3, trackTop + 6);
		const cursor = range === 0 ? trackRight : trackLeft + Math.trunc((state.positionCycles - state.earliestCycles) * (trackRight - trackLeft) / range);
		write_rect_bounds(rects[TimelineRect.Fill].area, trackLeft, trackTop, cursor, trackTop + 3);
		write_rect_bounds(rects[TimelineRect.Cursor].area, cursor - 1, trackTop - 3, cursor + 2, trackTop + 6);
		rects[TimelineRect.Cursor].color = state.seeking ? COLOR_ACCENT : COLOR_TEXT;
		const buttonTop = trackTop + 8;
		position.font = font;
		position.x = trackLeft;
		position.y = buttonTop + ((HostMarkedButton.HEIGHT - font.lineHeight + 1) >> 1);
		let buttonLeft = this.layoutButton(TimelineAction.Cancel, trackRight, buttonTop, font, cancel, 'BACK TO NOW', 'BACK TO NOW');
		buttonLeft = this.layoutButton(TimelineAction.Resume, buttonLeft - BUTTON_GAP, buttonTop, font, resume, 'CONTINUE HERE', 'CONTINUE HERE');
		// PLAY and PAUSE take the same room, so that the button does not move under the pointer.
		this.layoutButton(TimelineAction.Playback, buttonLeft - BUTTON_GAP, buttonTop, font, playback, state.playing ? 'PAUSE' : 'PLAY', 'PAUSE');
	}
	private layoutButton(action: TimelineAction, right: number, top: number, font: BFont, mark: ButtonMark, text: string, widestText: string): number {
		const index = action - TimelineAction.Playback, button = this.buttons[index];
		const width = HostMarkedButton.width(font, mark, widestText), left = right - width;
		button.layout(left, top, width, font, mark, text, this.state.hoveredAction === action);
		button.queue(this.commandKinds, this.commandRefs, this.rects.length + 1 + index * HostMarkedButton.COMMANDS);
		return left;
	}
}
