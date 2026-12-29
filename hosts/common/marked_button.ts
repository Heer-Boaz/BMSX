import { create_rect_bounds, write_rect_bounds, type RectBounds } from 'bmsx-common/rect';
import { Host2DKind, type Host2DRef } from 'bmsx-machine/render/host_overlay/commands';
import type { BFont } from 'bmsx-machine/render/shared/bitmap_font';
import { LAYER_2D_IDE } from 'bmsx-machine/render/shared/layers';
import { RectRenderKind, type GlyphRenderSubmission, type HostImageRenderSubmission, type RectRenderSubmission } from 'bmsx-machine/render/shared/submissions';
import type { ButtonMark } from './input/ui';

/** The icons are square. */
export const ICON_SIZE = 7;
const PADDING = 3, PAD_BUTTON_SIZE = 11, KEY_PADDING = 2;
const COLOR_BUTTON = 0xff46525e;
const COLOR_HOVERED = 0xff5bc6ff;
const COLOR_TEXT = 0xffefefef;
const COLOR_HOVERED_TEXT = 0xff070b10;

function createRect(z: number): RectRenderSubmission {
	return { kind: RectRenderKind.Fill, area: { ...create_rect_bounds(), z }, color: COLOR_BUTTON, layer: LAYER_2D_IDE };
}
export function createIcon(z: number, imgid: HostImageRenderSubmission['imgid']): HostImageRenderSubmission {
	return { imgid, pos: { x: 0, y: 0, z }, scale: { x: 1, y: 1 }, flip: { flip_h: false, flip_v: false },
		colorize: COLOR_TEXT, ambient_affected: false, ambient_factor: 1, layer: LAYER_2D_IDE };
}
export function createLabel(z: number, color: number): GlyphRenderSubmission {
	return { x: 0, y: 0, z, items: '', item_start: 0, item_end: 0, font: null, color, has_background_color: false, background_color: 0xff000000, layer: LAYER_2D_IDE };
}
export function setLabelText(label: GlyphRenderSubmission, text: string): void {
	label.items = text; label.item_end = text.length;
}
/** The last column of a glyph is the space to the next one. */
export function textWidth(font: BFont, text: string): number { return font.measure(text) - 1; }

function markWidth(font: BFont, mark: ButtonMark): number {
	return mark.key ? textWidth(font, mark.label) + 2 * KEY_PADDING : PAD_BUTTON_SIZE;
}

/** A mouse button that shows the pad button or the key that does the same. */
export class HostMarkedButton {
	public static readonly HEIGHT = 15;
	public static readonly COMMANDS = 4;
	private readonly rect: RectRenderSubmission;
	private readonly key: RectRenderSubmission;
	private readonly padButton: HostImageRenderSubmission;
	private readonly label: GlyphRenderSubmission;
	private readonly text: GlyphRenderSubmission;
	private readonly icon: HostImageRenderSubmission;
	private showsKey = false;
	private showsIcon = false;

	/** Takes the layers z to z + 2. */
	public constructor(z: number) {
		this.rect = createRect(z);
		this.key = createRect(z + 1);
		this.padButton = createIcon(z + 1, 'pad_button');
		this.label = createLabel(z + 2, COLOR_TEXT);
		this.text = createLabel(z + 2, COLOR_TEXT);
		this.icon = createIcon(z + 2, 'play');
	}
	public get area(): Readonly<RectBounds> { return this.rect.area; }
	/** For the width of the text, or ICON_SIZE. */
	public static width(font: BFont, mark: ButtonMark, contentWidth: number): number {
		return markWidth(font, mark) + contentWidth + 3 * PADDING;
	}
	public layoutText(left: number, top: number, font: BFont, mark: ButtonMark, text: string, hovered: boolean): void {
		const contentLeft = this.layoutMark(left, top, HostMarkedButton.width(font, mark, textWidth(font, text)), font, mark, hovered);
		this.showsIcon = false;
		setLabelText(this.text, text);
		this.text.font = font;
		this.text.color = hovered ? COLOR_HOVERED_TEXT : COLOR_TEXT;
		this.text.x = contentLeft; this.text.y = this.label.y;
	}
	public layoutIcon(left: number, top: number, font: BFont, mark: ButtonMark, imgid: HostImageRenderSubmission['imgid'], hovered: boolean): void {
		const contentLeft = this.layoutMark(left, top, HostMarkedButton.width(font, mark, ICON_SIZE), font, mark, hovered);
		this.showsIcon = true;
		this.icon.imgid = imgid;
		this.icon.colorize = hovered ? COLOR_HOVERED_TEXT : COLOR_TEXT;
		this.icon.pos.x = contentLeft; this.icon.pos.y = top + (HostMarkedButton.HEIGHT - ICON_SIZE) / 2;
	}
	/** Returns where the text or the icon starts. */
	private layoutMark(left: number, top: number, width: number, font: BFont, mark: ButtonMark, hovered: boolean): number {
		const { rect, label } = this;
		const markLeft = left + PADDING, markSize = markWidth(font, mark);
		const textTop = top + ((HostMarkedButton.HEIGHT - font.lineHeight + 1) >> 1);
		write_rect_bounds(rect.area, left, top, left + width, top + HostMarkedButton.HEIGHT);
		rect.color = hovered ? COLOR_HOVERED : COLOR_BUTTON;
		this.showsKey = mark.key;
		if (mark.key) {
			write_rect_bounds(this.key.area, markLeft, textTop - KEY_PADDING, markLeft + markSize, textTop + font.lineHeight + KEY_PADDING - 1);
			this.key.color = mark.color;
		} else {
			this.padButton.pos.x = markLeft; this.padButton.pos.y = top + (HostMarkedButton.HEIGHT - PAD_BUTTON_SIZE) / 2;
			this.padButton.colorize = mark.color;
		}
		setLabelText(label, mark.label);
		label.font = font;
		label.color = mark.labelColor;
		label.x = markLeft + ((markSize - textWidth(font, mark.label)) >> 1); label.y = textTop;
		return markLeft + markSize + PADDING;
	}
	public queue(kinds: Host2DKind[], refs: Host2DRef[], at: number): void {
		kinds[at] = Host2DKind.Rect; refs[at] = this.rect;
		kinds[at + 1] = this.showsKey ? Host2DKind.Rect : Host2DKind.Img; refs[at + 1] = this.showsKey ? this.key : this.padButton;
		kinds[at + 2] = Host2DKind.Glyphs; refs[at + 2] = this.label;
		kinds[at + 3] = this.showsIcon ? Host2DKind.Img : Host2DKind.Glyphs; refs[at + 3] = this.showsIcon ? this.icon : this.text;
	}
}
