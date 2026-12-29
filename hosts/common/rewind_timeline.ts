import { clamp } from 'bmsx-common/clamp';
import { create_rect_bounds, point_in_rect, write_rect_bounds } from 'bmsx-common/rect';
import { hostSystemAtlasImage } from 'bmsx-machine/render/host_overlay/atlas';
import { Host2DKind, type Host2DRef, type Host2DCommandList } from 'bmsx-machine/render/host_overlay/commands';
import type { BFont } from 'bmsx-machine/render/shared/bitmap_font';
import { LAYER_2D_IDE } from 'bmsx-machine/render/shared/layers';
import { RectRenderKind, type GlyphRenderSubmission, type HostImageRenderSubmission, type RectRenderSubmission } from 'bmsx-machine/render/shared/submissions';

const enum TimelineRect { Panel, Track, Fill, Cursor, Buttons }
export const enum TimelineAction { None = -1, Seek, Resume, Cancel }

const BUTTON_ICONS = ['timeline_continue', 'timeline_now'] as const;
const BUTTON_WIDTH = 23, BUTTON_HEIGHT = 13, BUTTON_GAP = 5;

const COLOR_PANEL = 0xe8070b10;
const COLOR_TRACK = 0xff46525e;
const COLOR_ACCENT = 0xff5bc6ff;
const COLOR_TEXT = 0xffefefef;
const COLOR_BUTTON = 0xff46525e;
const COLOR_ICON_HOVERED = 0xff070b10;

/** Published owner state in machine cycles; this view never runs or restores the machine. */
export type TimelineState = {
	earliestCycles: number; latestCycles: number; positionCycles: number; cpuHz: number;
	seeking: boolean; hoveredAction: TimelineAction;
};

/** The timeline and its two mouse buttons: play on from here, and back to now. */
export class HostRewindTimeline {
	public static readonly HEIGHT = 32;
	private readonly seekHitRect = create_rect_bounds();
	private readonly rects: RectRenderSubmission[];
	private readonly icons: HostImageRenderSubmission[];
	private readonly position: GlyphRenderSubmission = { x: 0, y: 0, z: 924, items: '', item_start: 0, item_end: 0, font: null,
		color: COLOR_TEXT, has_background_color: false, background_color: 0xff000000, layer: LAYER_2D_IDE };
	public readonly frame: Host2DCommandList;
	public readonly state: TimelineState = { earliestCycles: 0, latestCycles: 0, positionCycles: 0, cpuHz: 1,
		seeking: false, hoveredAction: TimelineAction.None };
	private offsetTenths = -1;

	public constructor() {
		this.rects = [COLOR_PANEL, COLOR_TRACK, COLOR_ACCENT, COLOR_TEXT, COLOR_BUTTON, COLOR_BUTTON].map((color, index) => ({
			kind: RectRenderKind.Fill, area: { left: 0, top: 0, right: 0, bottom: 0, z: 920 + Math.min(index, 3) }, color, layer: LAYER_2D_IDE }));
		this.icons = BUTTON_ICONS.map(imgid => ({ imgid, pos: { x: 0, y: 0, z: 924 }, scale: { x: 1, y: 1 },
			flip: { flip_h: false, flip_v: false }, colorize: COLOR_TEXT, ambient_affected: false, ambient_factor: 1, layer: LAYER_2D_IDE }));
		const commandKinds = [...this.rects.map(() => Host2DKind.Rect), ...this.icons.map(() => Host2DKind.Img), Host2DKind.Glyphs];
		const commandRefs: Host2DRef[] = [...this.rects, ...this.icons, this.position];
		this.frame = { commandKinds, commandRefs, commandCount: commandKinds.length };
	}
	public selectAt(x: number, y: number): TimelineAction {
		if (point_in_rect(x, y, this.seekHitRect)) return TimelineAction.Seek;
		for (let index = 0; index < BUTTON_ICONS.length; index += 1) {
			if (point_in_rect(x, y, this.rects[TimelineRect.Buttons + index].area)) return TimelineAction.Resume + index;
		}
		return TimelineAction.None;
	}
	public cyclesAt(x: number): number {
		const track = this.rects[TimelineRect.Track].area;
		const offset = clamp(x, track.left, track.right) - track.left;
		return this.state.earliestCycles + Math.trunc((this.state.latestCycles - this.state.earliestCycles) * offset / (track.right - track.left));
	}
	public update(left: number, top: number, right: number, font: BFont): void {
		const { state, rects, position } = this;
		const range = state.latestCycles - state.earliestCycles;
		const offsetTenths = Math.trunc((state.latestCycles - state.positionCycles) * 10 / state.cpuHz);
		if (offsetTenths !== this.offsetTenths) {
			this.offsetTenths = offsetTenths;
			position.items = offsetTenths === 0 ? 'NOW' : '-' + (offsetTenths / 10).toFixed(1) + 'S';
			position.item_end = position.items.length;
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
		let buttonLeft = trackRight - BUTTON_ICONS.length * (BUTTON_WIDTH + BUTTON_GAP) + BUTTON_GAP;
		for (let index = 0; index < BUTTON_ICONS.length; index += 1) {
			const button = rects[TimelineRect.Buttons + index], icon = this.icons[index];
			const image = hostSystemAtlasImage(icon.imgid), hovered = state.hoveredAction === TimelineAction.Resume + index;
			write_rect_bounds(button.area, buttonLeft, buttonTop, buttonLeft + BUTTON_WIDTH, buttonTop + BUTTON_HEIGHT);
			button.color = hovered ? COLOR_ACCENT : COLOR_BUTTON;
			icon.pos.x = buttonLeft + (BUTTON_WIDTH - image.width) / 2;
			icon.pos.y = buttonTop + (BUTTON_HEIGHT - image.height) / 2;
			icon.colorize = hovered ? COLOR_ICON_HOVERED : COLOR_TEXT;
			buttonLeft += BUTTON_WIDTH + BUTTON_GAP;
		}
		position.font = font;
		position.x = trackLeft;
		position.y = buttonTop + ((BUTTON_HEIGHT - font.lineHeight) >> 1);
	}
}
