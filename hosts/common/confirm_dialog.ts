import { create_rect_bounds, point_in_rect, write_rect_bounds, type RectBounds } from 'bmsx-common/rect';
import { Host2DKind, type Host2DRef } from 'bmsx-machine/render/host_overlay/commands';
import type { BFont } from 'bmsx-machine/render/shared/bitmap_font';
import { LAYER_2D_IDE } from 'bmsx-machine/render/shared/layers';
import { RectRenderKind, type RectRenderSubmission } from 'bmsx-machine/render/shared/submissions';
import { InputControllerGamepadButtonBit as Button } from 'bmsx-machine/machine/devices/input/contracts';
import type { HostUiInput } from './input/ui';
import { createLabel, HostMarkedButton, setLabelText, textWidth } from './marked_button';

export const enum ConfirmChoice { None = -1, Accept, Cancel }

const PADDING = 8, GAP = 6;
const CANCEL_TEXT = 'CANCEL';

/** A question over the menu, answered by one of two buttons. */
export class HostConfirmDialog {
	public static readonly COMMANDS = 3 + 2 * HostMarkedButton.COMMANDS;
	private hoveredChoice = ConfirmChoice.None;
	private acceptText = '';
	private readonly border: RectRenderSubmission = { kind: RectRenderKind.Fill, area: { ...create_rect_bounds(), z: 923 }, color: 0xff5bc6ff, layer: LAYER_2D_IDE };
	private readonly panel: RectRenderSubmission = { kind: RectRenderKind.Fill, area: { ...create_rect_bounds(), z: 924 }, color: 0xff070b10, layer: LAYER_2D_IDE };
	private readonly question = createLabel(925, 0xffefefef);
	private readonly accept = new HostMarkedButton(925);
	private readonly cancel = new HostMarkedButton(925);

	public ask(question: string, acceptText: string): void {
		setLabelText(this.question, question);
		this.acceptText = acceptText;
		this.hoveredChoice = ConfirmChoice.None;
	}
	/** While the dialog asks, what is under it gets no input. */
	public tickInput(ui: HostUiInput): ConfirmChoice {
		const target = this.hoveredChoice = ui.pointerValid ? this.selectAt(ui.pointerPosition.x, ui.pointerPosition.y) : ConfirmChoice.None;
		if (ui.activatePointer(target)) return target;
		return ui.buttonJustPressed(Button.B) ? ConfirmChoice.Cancel : ui.buttonJustPressed(Button.A) ? ConfirmChoice.Accept : ConfirmChoice.None;
	}
	private selectAt(x: number, y: number): ConfirmChoice {
		if (point_in_rect(x, y, this.accept.area)) return ConfirmChoice.Accept;
		return point_in_rect(x, y, this.cancel.area) ? ConfirmChoice.Cancel : ConfirmChoice.None;
	}
	public update(bounds: Readonly<RectBounds>, font: BFont, ui: HostUiInput): void {
		const accept = ui.buttonMark(Button.A), cancel = ui.buttonMark(Button.B);
		const { question, acceptText } = this;
		const questionWidth = textWidth(font, question.items as string);
		const acceptWidth = HostMarkedButton.width(font, accept, textWidth(font, acceptText)), cancelWidth = HostMarkedButton.width(font, cancel, textWidth(font, CANCEL_TEXT));
		const buttonsWidth = acceptWidth + GAP + cancelWidth;
		const width = Math.max(questionWidth, buttonsWidth) + 2 * PADDING;
		const height = font.lineHeight + GAP + HostMarkedButton.HEIGHT + 2 * PADDING;
		const left = (bounds.left + bounds.right - width) >> 1, top = (bounds.top + bounds.bottom - height) >> 1;
		write_rect_bounds(this.border.area, left - 1, top - 1, left + width + 1, top + height + 1);
		write_rect_bounds(this.panel.area, left, top, left + width, top + height);
		question.font = font;
		question.x = left + ((width - questionWidth) >> 1); question.y = top + PADDING;
		const buttonLeft = left + ((width - buttonsWidth) >> 1), buttonTop = top + height - PADDING - HostMarkedButton.HEIGHT;
		this.accept.layoutText(buttonLeft, buttonTop, font, accept, acceptText, this.hoveredChoice === ConfirmChoice.Accept);
		this.cancel.layoutText(buttonLeft + acceptWidth + GAP, buttonTop, font, cancel, CANCEL_TEXT, this.hoveredChoice === ConfirmChoice.Cancel);
	}
	public queue(kinds: Host2DKind[], refs: Host2DRef[], at: number): void {
		kinds[at] = Host2DKind.Rect; refs[at] = this.border;
		kinds[at + 1] = Host2DKind.Rect; refs[at + 1] = this.panel;
		kinds[at + 2] = Host2DKind.Glyphs; refs[at + 2] = this.question;
		this.accept.queue(kinds, refs, at + 3);
		this.cancel.queue(kinds, refs, at + 3 + HostMarkedButton.COMMANDS);
	}
}
