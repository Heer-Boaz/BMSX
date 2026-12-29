import { create_rect_bounds, write_rect_bounds, type RectBounds } from 'bmsx-common/rect';
import { Host2DKind, type Host2DRef } from 'bmsx-machine/render/host_overlay/commands';
import type { BFont } from 'bmsx-machine/render/shared/bitmap_font';
import { LAYER_2D_IDE } from 'bmsx-machine/render/shared/layers';
import { RectRenderKind, type GlyphRenderSubmission, type HostImageRenderSubmission, type RectRenderSubmission } from 'bmsx-machine/render/shared/submissions';
import type { ButtonMark } from './input/ui';

const PADDING = 3, PAD_BUTTON_SIZE = 11, KEY_PADDING = 2;
const COLOR_BUTTON = 0xff46525e;
const COLOR_HOVERED = 0xff5bc6ff;
const COLOR_TEXT = 0xffefefef;
const COLOR_HOVERED_TEXT = 0xff070b10;

function createRect(z: number): RectRenderSubmission {
	return { kind: RectRenderKind.Fill, area: { ...create_rect_bounds(), z }, color: COLOR_BUTTON, layer: LAYER_2D_IDE };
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
	private showsKey = false;

	/** Takes the layers z to z + 2. */
	public constructor(z: number) {
		this.rect = createRect(z);
		this.key = createRect(z + 1);
		this.padButton = { imgid: 'pad_button', pos: { x: 0, y: 0, z: z + 1 }, scale: { x: 1, y: 1 },
			flip: { flip_h: false, flip_v: false }, colorize: COLOR_TEXT, ambient_affected: false, ambient_factor: 1, layer: LAYER_2D_IDE };
		this.label = createLabel(z + 2, COLOR_TEXT);
		this.text = createLabel(z + 2, COLOR_TEXT);
	}
	public get area(): Readonly<RectBounds> { return this.rect.area; }
	public static width(font: BFont, mark: ButtonMark, text: string): number {
		return markWidth(font, mark) + textWidth(font, text) + 3 * PADDING;
	}
	public layout(left: number, top: number, width: number, font: BFont, mark: ButtonMark, text: string, hovered: boolean): void {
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
		setLabelText(this.text, text);
		this.text.font = font;
		this.text.color = hovered ? COLOR_HOVERED_TEXT : COLOR_TEXT;
		this.text.x = markLeft + markSize + PADDING; this.text.y = textTop;
	}
	public queue(kinds: Host2DKind[], refs: Host2DRef[], at: number): void {
		kinds[at] = Host2DKind.Rect; refs[at] = this.rect;
		kinds[at + 1] = this.showsKey ? Host2DKind.Rect : Host2DKind.Img; refs[at + 1] = this.showsKey ? this.key : this.padButton;
		kinds[at + 2] = Host2DKind.Glyphs; refs[at + 2] = this.label;
		kinds[at + 3] = Host2DKind.Glyphs; refs[at + 3] = this.text;
	}
}
