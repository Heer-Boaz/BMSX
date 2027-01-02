import { create_rect_bounds, write_rect_bounds } from 'bmsx-common/rect';
import { Host2DKind, type Host2DRef } from 'bmsx-machine/render/host_overlay/commands';
import type { BFont } from 'bmsx-machine/render/shared/bitmap_font';
import { LAYER_2D_IDE } from 'bmsx-machine/render/shared/layers';
import { RectRenderKind, type GlyphRenderSubmission, type HostImageRenderSubmission, type RectRenderSubmission } from 'bmsx-machine/render/shared/submissions';
import type { ButtonMark } from './input/ui';

const PAD_BUTTON_SIZE = 11, KEY_PADDING = 2;
const COLOR_BUTTON = 0xff46525e;
const COLOR_TEXT = 0xffefefef;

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

/** The button of a gamepad or keyboard, as it looks there. */
export class HostButtonMark {
	public static readonly COMMANDS = 2;
	private readonly key: RectRenderSubmission;
	private readonly padButton: HostImageRenderSubmission;
	private readonly label: GlyphRenderSubmission;
	private showsKey = false;

	/** Takes the layers z and z + 1. */
	public constructor(z: number) {
		this.key = createRect(z);
		this.padButton = createIcon(z, 'pad_button');
		this.label = createLabel(z + 1, COLOR_TEXT);
	}
	public static width(font: BFont, mark: ButtonMark): number {
		return mark.key ? textWidth(font, mark.label) + 2 * KEY_PADDING : PAD_BUTTON_SIZE;
	}
	/** In the middle of the height. */
	public layout(left: number, top: number, height: number, font: BFont, mark: ButtonMark): void {
		const { label } = this;
		const width = HostButtonMark.width(font, mark), textTop = top + ((height - font.lineHeight + 1) >> 1);
		this.showsKey = mark.key;
		if (mark.key) {
			write_rect_bounds(this.key.area, left, textTop - KEY_PADDING, left + width, textTop + font.lineHeight + KEY_PADDING - 1);
			this.key.color = mark.color;
		} else {
			this.padButton.pos.x = left; this.padButton.pos.y = top + ((height - PAD_BUTTON_SIZE) >> 1);
			this.padButton.colorize = mark.color;
		}
		setLabelText(label, mark.label);
		label.font = font;
		label.color = mark.labelColor;
		label.x = left + ((width - textWidth(font, mark.label)) >> 1); label.y = textTop;
	}
	public queue(kinds: Host2DKind[], refs: Host2DRef[], at: number): void {
		kinds[at] = this.showsKey ? Host2DKind.Rect : Host2DKind.Img; refs[at] = this.showsKey ? this.key : this.padButton;
		kinds[at + 1] = Host2DKind.Glyphs; refs[at + 1] = this.label;
	}
}
