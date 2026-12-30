import { point_in_rect, write_rect_bounds, type RectBounds } from 'bmsx-common/rect';
import { InputControllerGamepadButtonBit as Button } from 'bmsx-machine/machine/devices/input/contracts';
import type { HostBitmapRenderSubmission } from 'bmsx-machine/render/host_overlay/bitmap';
import { Host2DKind, type Host2DCommandList, type Host2DRef } from 'bmsx-machine/render/host_overlay/commands';
import type { BFont } from 'bmsx-machine/render/shared/bitmap_font';
import { ConfirmChoice, HostConfirmDialog } from './confirm_dialog';
import { HOST_QUICK_LOAD_KEY_CODE, HOST_QUICK_SAVE_KEY_CODE } from './input/shortcuts';
import type { HostUiInput } from './input/ui';
import { createLabel, HostMarkedButton, setLabelText, textWidth } from './marked_button';
import { HostSaves } from './saves';
import { createRect } from './text_button';

const COLOR_PANEL = 0xe8070b10, COLOR_SLOT = 0xff141c28, COLOR_TITLE = 0xff5bc6ff, COLOR_SELECTED = 0xff5bc6ff, COLOR_EMPTY = 0xff6c6c6c, COLOR_WHITE = 0xffffffff;
const PADDING = 6, GAP = 5, RING = 2, SLOT_GAP = 4, COLUMNS = 3, ROWS = HostSaves.SLOTS / COLUMNS;
const SLOT_WIDTH = HostSaves.PICTURE_WIDTH + 2 * RING, SLOT_HEIGHT = HostSaves.PICTURE_HEIGHT + 2 * RING;
const AREA_WIDTH = COLUMNS * SLOT_WIDTH + (COLUMNS - 1) * SLOT_GAP, AREA_HEIGHT = ROWS * SLOT_HEIGHT + (ROWS - 1) * SLOT_GAP;

/** What the pointer can be on, after the slots. */
const ACCEPT = HostSaves.SLOTS, BACK = HostSaves.SLOTS + 1;

export const enum HostSavesPurpose { Save, Load }
export const enum HostSavesAction { Stay, Back, Loaded }

const TEXTS = {
	[HostSavesPurpose.Save]: { title: 'SAVE', question: 'REPLACE THIS SAVE?', accept: 'REPLACE', quickKey: `QUICK ${HOST_QUICK_SAVE_KEY_CODE}` },
	[HostSavesPurpose.Load]: { title: 'LOAD', question: 'LOAD THIS SAVE?', accept: 'LOAD', quickKey: `QUICK ${HOST_QUICK_LOAD_KEY_CODE}` },
} as const;

/** The pictures of the saves, to choose where to save or what to load. */
export class HostSavesView {
	private purpose = HostSavesPurpose.Save;
	private selected = HostSaves.QUICK + 1;
	private hovered = -1;
	private asks = false;
	private readonly dialog = new HostConfirmDialog();
	private readonly panel = createRect(920, COLOR_PANEL);
	private readonly title = createLabel(921, COLOR_TITLE);
	private readonly slots = Array.from({ length: HostSaves.SLOTS }, () => createRect(921, COLOR_SLOT));
	private readonly empty = Array.from({ length: HostSaves.SLOTS }, () => {
		const label = createLabel(923, COLOR_EMPTY);
		setLabelText(label, 'EMPTY');
		return { inside: createRect(922, COLOR_SLOT), label };
	});
	private readonly quickTag = createRect(923, COLOR_PANEL);
	private readonly quickLabel = createLabel(924, COLOR_WHITE);
	private readonly pictures = new Array<HostBitmapRenderSubmission | undefined>(HostSaves.SLOTS);
	private readonly accept = new HostMarkedButton(921);
	private readonly back = new HostMarkedButton(921);
	private readonly commandKinds: Host2DKind[] = [];
	private readonly commandRefs: Host2DRef[] = [];
	public readonly frame: Host2DCommandList & { commandCount: number } = { commandKinds: this.commandKinds, commandRefs: this.commandRefs, commandCount: 0 };

	public constructor(private readonly saves: HostSaves) {}

	public open(purpose: HostSavesPurpose): void {
		this.purpose = purpose;
		this.asks = false;
		const { pictures } = this.saves;
		if (purpose === HostSavesPurpose.Load && pictures[this.selected] === null) this.selected = Math.max(0, pictures.findIndex(picture => picture !== null));
		setLabelText(this.title, TEXTS[purpose].title);
	}

	public tickInput(ui: HostUiInput): HostSavesAction {
		if (this.asks) {
			const choice = this.dialog.tickInput(ui);
			if (choice !== ConfirmChoice.None) this.asks = false;
			return choice === ConfirmChoice.Accept ? this.carryOut() : HostSavesAction.Stay;
		}
		const target = this.hovered = ui.pointerValid ? this.targetAt(ui.pointerPosition.x, ui.pointerPosition.y) : -1;
		const clicked = ui.activatePointer(target);
		if (ui.pointerChanged && target >= 0 && target < HostSaves.SLOTS) this.selected = target;
		if (ui.buttonJustPressed(Button.B) || clicked && target === BACK) return HostSavesAction.Back;
		if (ui.buttonJustPressed(Button.A) || clicked) return this.choose();
		if (ui.buttonRepeatEdge(Button.Left)) this.selected += this.selected % COLUMNS === 0 ? COLUMNS - 1 : -1;
		if (ui.buttonRepeatEdge(Button.Right)) this.selected += this.selected % COLUMNS === COLUMNS - 1 ? 1 - COLUMNS : 1;
		if (ui.buttonRepeatEdge(Button.Up) || ui.buttonRepeatEdge(Button.Down)) this.selected = (this.selected + COLUMNS) % HostSaves.SLOTS;
		return HostSavesAction.Stay;
	}

	/** Whatever is lost by it is asked about first. */
	private choose(): HostSavesAction {
		if (!this.saves.ready) return HostSavesAction.Stay;
		if (this.saves.pictures[this.selected] !== null) {
			this.asks = true;
			this.dialog.ask(TEXTS[this.purpose].question, TEXTS[this.purpose].accept);
		} else if (this.purpose === HostSavesPurpose.Save) void this.saves.save(this.selected);
		return HostSavesAction.Stay;
	}

	private carryOut(): HostSavesAction {
		if (this.purpose === HostSavesPurpose.Save) {
			void this.saves.save(this.selected);
			return HostSavesAction.Stay;
		}
		void this.saves.load(this.selected);
		return HostSavesAction.Loaded;
	}

	private targetAt(x: number, y: number): number {
		if (point_in_rect(x, y, this.back.area)) return BACK;
		if (this.canChoose && point_in_rect(x, y, this.accept.area)) return ACCEPT;
		return this.slots.findIndex(({ area }) => point_in_rect(x, y, area));
	}
	/** An empty slot has nothing to load. */
	private get canChoose(): boolean { return this.purpose === HostSavesPurpose.Save || this.saves.pictures[this.selected] !== null; }

	public update(bounds: Readonly<RectBounds>, font: BFont, ui: HostUiInput): void {
		const { panel, title, hovered } = this;
		const width = AREA_WIDTH + 2 * PADDING, height = font.lineHeight + AREA_HEIGHT + HostMarkedButton.HEIGHT + 2 * GAP + 2 * PADDING;
		const panelLeft = (bounds.left + bounds.right - width) >> 1, panelTop = (bounds.top + bounds.bottom - height) >> 1;
		write_rect_bounds(panel.area, panelLeft, panelTop, panelLeft + width, panelTop + height);
		const left = panelLeft + PADDING, slotsTop = panelTop + PADDING + font.lineHeight + GAP;
		title.font = font;
		title.x = left; title.y = panelTop + PADDING;
		this.frame.commandCount = 0;
		this.queue(Host2DKind.Rect, panel);
		this.queue(Host2DKind.Glyphs, title);
		for (let slot = 0; slot < HostSaves.SLOTS; slot += 1) {
			this.queueSlot(slot, left + slot % COLUMNS * (SLOT_WIDTH + SLOT_GAP), slotsTop + (slot / COLUMNS | 0) * (SLOT_HEIGHT + SLOT_GAP), font);
		}
		const rowTop = slotsTop + AREA_HEIGHT + GAP, backMark = ui.buttonMark(Button.B), acceptMark = ui.buttonMark(Button.A);
		this.queueQuickTag(left + RING, slotsTop + RING, font, acceptMark.key ? TEXTS[this.purpose].quickKey : 'QUICK');
		const backLeft = left + AREA_WIDTH - HostMarkedButton.width(font, backMark, textWidth(font, 'BACK'));
		this.back.layoutText(backLeft, rowTop, font, backMark, 'BACK', hovered === BACK);
		this.queueButton(this.back);
		if (this.canChoose) {
			const text = TEXTS[this.purpose].title;
			this.accept.layoutText(backLeft - GAP - HostMarkedButton.width(font, acceptMark, textWidth(font, text)), rowTop, font, acceptMark, text, hovered === ACCEPT);
			this.queueButton(this.accept);
		}
		if (this.asks) {
			this.dialog.update(bounds, font, ui);
			this.dialog.queue(this.commandKinds, this.commandRefs, this.frame.commandCount);
			this.frame.commandCount += HostConfirmDialog.COMMANDS;
		}
	}

	private queueSlot(slot: number, left: number, top: number, font: BFont): void {
		const rect = this.slots[slot], bitmap = this.saves.pictures[slot];
		write_rect_bounds(rect.area, left, top, left + SLOT_WIDTH, top + SLOT_HEIGHT);
		rect.color = slot === this.selected ? COLOR_SELECTED : COLOR_SLOT;
		this.queue(Host2DKind.Rect, rect);
		if (bitmap !== null) {
			const picture = this.pictures[slot] ??= { bitmap, originX: 0, originY: 0, axisXX: HostSaves.PICTURE_WIDTH, axisXY: 0, axisYX: 0, axisYY: HostSaves.PICTURE_HEIGHT,
				u0: 0, v0: 0, u1: 1, v1: 1, color: COLOR_WHITE };
			picture.originX = left + RING; picture.originY = top + RING;
			this.queue(Host2DKind.Bitmap, picture);
			return;
		}
		const { inside, label } = this.empty[slot];
		write_rect_bounds(inside.area, left + RING, top + RING, left + SLOT_WIDTH - RING, top + SLOT_HEIGHT - RING);
		this.queue(Host2DKind.Rect, inside);
		label.font = font;
		label.x = left + ((SLOT_WIDTH - textWidth(font, label.items as string)) >> 1); label.y = top + ((SLOT_HEIGHT - font.lineHeight + 1) >> 1);
		this.queue(Host2DKind.Glyphs, label);
	}

	private queueQuickTag(left: number, top: number, font: BFont, text: string): void {
		const { quickTag: tag, quickLabel: label } = this;
		write_rect_bounds(tag.area, left, top, left + textWidth(font, text) + 4, top + font.lineHeight + 2);
		setLabelText(label, text);
		label.font = font;
		label.x = left + 2; label.y = top + 2;
		this.queue(Host2DKind.Rect, tag);
		this.queue(Host2DKind.Glyphs, label);
	}

	private queue(kind: Host2DKind, ref: Host2DRef): void {
		const at = this.frame.commandCount++;
		this.commandKinds[at] = kind; this.commandRefs[at] = ref;
	}
	private queueButton(button: HostMarkedButton): void {
		button.queue(this.commandKinds, this.commandRefs, this.frame.commandCount);
		this.frame.commandCount += HostMarkedButton.COMMANDS;
	}
}
