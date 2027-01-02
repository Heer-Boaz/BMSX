import type { HostBitmap, HostBitmapRenderSubmission } from 'bmsx-machine/render/host_overlay/bitmap';
import { hostSystemAtlasImage } from 'bmsx-machine/render/host_overlay/atlas';
import { Host2DKind, type Host2DRef } from 'bmsx-machine/render/host_overlay/commands';
import type { HostOverlayFrame } from 'bmsx-machine/render/host_overlay/overlay_queue';
import type { BFont } from 'bmsx-machine/render/shared/bitmap_font';
import type { GlyphRenderSubmission, HostImageRenderSubmission } from 'bmsx-machine/render/shared/submissions';
import { createIcon, createLabel } from './marked_button';

export const enum MenuColor {
	Ink = 0xfff4f6ff,
	Label = 0xffdfe5fb,
	Dim = 0xffa3aede,
	Off = 0xff6672b4,
	/** Where the player is. */
	Gold = 0xffffc23c,
	GoldEdge = 0xffe07a18,
	/** A value that is on. */
	Silver = 0xffc8d2f4,
	SilverEdge = 0xff7f8cc8,
	Dark = 0xff0a0d2c,
	Tile = 0xff3148b8,
	Hot = 0xff5a78f0,
	Row = 0xff2a3ea8,
	Empty = 0xff1c2a80,
	/** A value that is on, but does nothing now. */
	Idle = 0xff5a68b0,
	Track = 0xff101650,
}

const COLOR_SHADOW = 0xff06082a, COLOR_WHITE = 0xffffffff;
const COLOR_LIT_EDGE = 0x6bffffff, COLOR_DARK_EDGE = 0x80000014;
const COLOR_WINDOW_EDGE = 0xff9db4ff, COLOR_BAR_EDGE = 0xff5b74dc;
const RING_COLORS = [0xffffd873, 0xfffff0b8] as const, COLOR_RING_SHADOW = 0xff8a3a10;
const RING_PERIOD_MS = 1600;
const FILL = 'menu_fill', TILE = 'menu_tile', TILE_IMAGE_HEIGHT = 32, STRIP_WIDTH = 32;
const WINDOW_ALPHA = 0xe2, WINDOW_RIGHT = [0.72, 0.62, 0.8] as const;

/** Columns that a row can have, and with it the distance between the targets of two rows. */
const ROW_TARGETS = 16;
const HIT_FIELDS = 5;

/**
 * What the menu looks like, drawn anew for every picture: the materials, and where the pointer can press them.
 * All of it comes from the host's atlas, flat colours too, so that a renderer draws it in one go.
 */
export class HostMenuCanvas {
	/** The row that is drawn: what it marks for the pointer belongs to it. */
	public row = 0;
	private font!: BFont;
	public timeMs = 0;
	private readonly images: HostImageRenderSubmission[] = [];
	private readonly labels: GlyphRenderSubmission[] = [];
	private readonly pictures: HostBitmapRenderSubmission[] = [];
	private imageCount = 0;
	private labelCount = 0;
	private pictureCount = 0;
	/** Of each target: its number, left, top, right and bottom. */
	private readonly hits: number[] = [];
	private hitCount = 0;
	private readonly commandKinds: Host2DKind[] = [];
	private readonly commandRefs: Host2DRef[] = [];
	public readonly frame: HostOverlayFrame = { logicalWidth: 0, logicalHeight: 0, commandKinds: this.commandKinds, commandRefs: this.commandRefs, commandCount: 0 };

	public static target(row: number, column: number): number { return row * ROW_TARGETS + column; }
	public static rowOf(target: number): number { return Math.floor(target / ROW_TARGETS); }
	public static columnOf(target: number): number { return target % ROW_TARGETS; }

	public begin(width: number, height: number, font: BFont, timeMs: number): void {
		this.frame.logicalWidth = width;
		this.frame.logicalHeight = height;
		this.frame.commandCount = this.imageCount = this.labelCount = this.pictureCount = this.hitCount = 0;
		this.font = font;
		this.timeMs = timeMs;
	}

	/** Of what lies over each other, the last one marked is pressed. */
	public hit(column: number, left: number, top: number, width: number, height: number): void {
		const { hits } = this, at = this.hitCount;
		hits[at] = HostMenuCanvas.target(this.row, column);
		hits[at + 1] = left; hits[at + 2] = top; hits[at + 3] = left + width; hits[at + 4] = top + height;
		this.hitCount = at + HIT_FIELDS;
	}
	public targetAt(x: number, y: number): number {
		const { hits } = this;
		for (let at = this.hitCount - HIT_FIELDS; at >= 0; at -= HIT_FIELDS) {
			if (x >= hits[at + 1] && x < hits[at + 3] && y >= hits[at + 2] && y < hits[at + 4]) return hits[at];
		}
		return -1;
	}

	public fill(left: number, top: number, width: number, height: number, color: number): void {
		this.image(FILL, left, top, width, height, color);
	}
	public icon(imgid: string, left: number, top: number, color: number): void {
		if (color !== MenuColor.Dark) this.image(imgid, left + 1, top + 1, 1, 1, COLOR_SHADOW);
		this.image(imgid, left, top, 1, 1, color);
	}
	/** In the middle of a space. */
	public iconIn(imgid: string, left: number, top: number, width: number, height: number, color: number): void {
		const image = hostSystemAtlasImage(imgid);
		this.icon(imgid, left + ((width - image.width) >> 1), top + ((height - image.height) >> 1), color);
	}
	public text(text: string, left: number, top: number, color: number): void {
		if (color !== MenuColor.Dark) this.label(text, left + 1, top + 1, COLOR_SHADOW);
		this.label(text, left, top, color);
	}
	/** In the middle of a width. */
	public textIn(text: string, left: number, top: number, width: number, color: number): void {
		this.text(text, left + ((width - this.font.measure(text)) >> 1), top, color);
	}
	public textRight(text: string, right: number, top: number, color: number): void {
		this.text(text, right - this.font.measure(text), top, color);
	}
	public textWidth(text: string): number { return this.font.measure(text); }

	/** A raised plate of one colour, lit from above. */
	public tile(left: number, top: number, width: number, height: number, color: number): void {
		this.image(TILE, left, top, width, height / TILE_IMAGE_HEIGHT, color);
		this.fill(left, top, width, 1, COLOR_LIT_EDGE);
		this.fill(left, top + 1, 1, height - 1, COLOR_LIT_EDGE);
		this.fill(left + 1, top + height - 1, width - 1, 1, COLOR_DARK_EDGE);
		this.fill(left + width - 1, top + 1, 1, height - 2, COLOR_DARK_EDGE);
	}
	/** Around what the player is on. */
	public ring(left: number, top: number, width: number, height: number): void {
		const color = RING_COLORS[this.timeMs % RING_PERIOD_MS < RING_PERIOD_MS / 2 ? 1 : 0];
		this.fill(left - 2, top - 2, width + 4, 1, color);
		this.fill(left - 2, top - 1, 1, height + 3, color);
		this.fill(left - 1, top - 1, width + 2, 1, MenuColor.Gold);
		this.fill(left - 1, top, 1, height + 1, MenuColor.Gold);
		this.fill(left, top + height, width + 1, 1, MenuColor.GoldEdge);
		this.fill(left + width, top, 1, height, MenuColor.GoldEdge);
		this.fill(left - 1, top + height + 1, width + 3, 1, COLOR_RING_SHADOW);
		this.fill(left + width + 1, top - 1, 1, height + 2, COLOR_RING_SHADOW);
	}
	/** From here to the bottom of the screen; the game shows through it. */
	public window(top: number): void {
		const { logicalWidth: width } = this.frame;
		for (let left = 0; left < width; left += STRIP_WIDTH) {
			const at = left / width;
			let color = WINDOW_ALPHA;
			for (const end of WINDOW_RIGHT) color = color * 256 + Math.round(255 * (1 + (end - 1) * at));
			this.image('menu_window', left, top, 1, 1, color);
		}
		this.fill(0, top, width, 1, COLOR_WINDOW_EDGE);
	}
	public bar(top: number): void {
		const { logicalWidth: width } = this.frame;
		for (let left = 0; left < width; left += STRIP_WIDTH) this.image('menu_bar', left, top, 1, 1, COLOR_WHITE);
		this.fill(0, top, width, 1, COLOR_BAR_EDGE);
	}
	/** The part of the bitmap between two heights, as a fraction of its own. */
	public picture(bitmap: HostBitmap, left: number, top: number, width: number, height: number, v0: number, v1: number): void {
		const at = this.pictureCount++;
		const picture = this.pictures[at] ??= { bitmap, originX: 0, originY: 0, axisXX: 0, axisXY: 0, axisYX: 0, axisYY: 0, u0: 0, v0: 0, u1: 1, v1: 1, color: COLOR_WHITE };
		picture.bitmap = bitmap;
		picture.originX = left; picture.originY = top;
		picture.axisXX = width; picture.axisYY = height;
		picture.v0 = v0; picture.v1 = v1;
		this.queue(Host2DKind.Bitmap, picture);
	}

	private image(imgid: string, left: number, top: number, scaleX: number, scaleY: number, color: number): void {
		const at = this.imageCount++;
		const image = this.images[at] ??= createIcon(0, imgid);
		image.imgid = imgid;
		image.pos.x = left; image.pos.y = top;
		image.scale.x = scaleX; image.scale.y = scaleY;
		image.colorize = color;
		this.queue(Host2DKind.Img, image);
	}
	private label(text: string, left: number, top: number, color: number): void {
		const at = this.labelCount++;
		const label = this.labels[at] ??= createLabel(0, color);
		label.items = text; label.item_end = text.length;
		label.font = this.font;
		label.x = left; label.y = top;
		label.color = color;
		this.queue(Host2DKind.Glyphs, label);
	}
	private queue(kind: Host2DKind, ref: Host2DRef): void {
		const at = this.frame.commandCount++;
		this.commandKinds[at] = kind; this.commandRefs[at] = ref;
	}
}
