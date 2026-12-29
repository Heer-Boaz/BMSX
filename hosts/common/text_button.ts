import { create_rect_bounds, write_rect_bounds } from 'bmsx-common/rect';
import type { BFont } from 'bmsx-machine/render/shared/bitmap_font';
import { LAYER_2D_IDE } from 'bmsx-machine/render/shared/layers';
import { RectRenderKind, type GlyphRenderSubmission, type RectRenderSubmission } from 'bmsx-machine/render/shared/submissions';
import { createLabel, setLabelText, textWidth } from './marked_button';

const COLOR_BUTTON = 0xff46525e, COLOR_SELECTED = 0xff5bc6ff, COLOR_TEXT = 0xffefefef, COLOR_SELECTED_TEXT = 0xff070b10;

export function createRect(z: number, color: number): RectRenderSubmission {
	return { kind: RectRenderKind.Fill, area: { ...create_rect_bounds(), z }, color, layer: LAYER_2D_IDE };
}

/** A button on a page that is worked by selection. */
export class TextButton {
	public static readonly HEIGHT = 15;
	private static readonly PADDING = 6;
	public readonly rect: RectRenderSubmission;
	public readonly label: GlyphRenderSubmission;

	/** Takes the layers z and z + 1. */
	public constructor(z: number, text: string) {
		this.rect = createRect(z, COLOR_BUTTON);
		this.label = createLabel(z + 1, COLOR_TEXT);
		setLabelText(this.label, text);
	}
	public width(font: BFont): number { return textWidth(font, this.label.items as string) + 2 * TextButton.PADDING; }
	public layout(left: number, top: number, font: BFont, selected: boolean): void {
		const { rect, label } = this;
		write_rect_bounds(rect.area, left, top, left + this.width(font), top + TextButton.HEIGHT);
		rect.color = selected ? COLOR_SELECTED : COLOR_BUTTON;
		label.font = font;
		label.color = selected ? COLOR_SELECTED_TEXT : COLOR_TEXT;
		label.x = left + TextButton.PADDING; label.y = top + ((TextButton.HEIGHT - font.lineHeight + 1) >> 1);
	}
}
