import { valueNil, ValueTag } from '../../machine/ts/machine/cpu/value';
import { observedWord, observedKind, type ObservedValueKind } from '../../toolchain/ts/firmware/observed_value';
import { ValueSlots } from '../../machine/ts/machine/cpu/value_slots';
import { STORED_ENTRIES_PREVIEW_LIMIT, type SuspendedGuestSession, type SuspendedGuestValue } from './suspended_guest';

type ValuePart = { tag: ObservedValueKind; scalar: number | string; entries: number };
export type SuspendedValueFormat = 'entries' | 'preview' | 'summary' | 'watch';

/** Retains display inputs, never guest references. Mutable tables are reread before reusing text. */
export class SuspendedValuePresentation {
	/** Actual observed inputs changed, independently of display clipping or cache invalidation. */
	public observationChanged = false;
	private readonly parts: ValuePart[] = [];
	private entry: ValueSlots | undefined;
	private cursor = 0;
	private rootEntries = 0;
	private changed = false;
	private valid = false;
	private text = '';
	private readonly captureStoredEntry = (key: SuspendedGuestValue, value: SuspendedGuestValue): void => {
		this.setEntryCount(this.capture(key), 0);
		this.capturePreview(value);
		this.rootEntries++;
	};

	public constructor(private readonly guest: SuspendedGuestSession, private readonly format: SuspendedValueFormat = 'entries',
		private readonly referenceType = 'Table') {}

	/** Heap restoration ends all borrowed observations, even when semantic inputs remain equal. */
	public invalidate(): void { this.valid = false; }

	public update(value: SuspendedGuestValue): string {
		this.cursor = 0;
		this.changed = !this.valid;
		this.observationChanged = false;
		if (this.format === 'summary') this.setEntryCount(this.capture(value), 0);
		else if ((this.format === 'entries' || this.format === 'watch') && (observedKind(value) === ValueTag.Record || observedKind(value) === ValueTag.Array)) {
			const root = this.capture(value); let count = 0;
			// An explicit watch observes every direct field, even when its text preview is clipped.
			count = this.guest.records.visitFields(observedWord(value), (_name, entry) => { this.capturePreview(entry); }, 0,
				this.format === 'entries' && observedKind(value) === ValueTag.Array ? STORED_ENTRIES_PREVIEW_LIMIT : Number.MAX_SAFE_INTEGER, true);
			this.setEntryCount(root, count);
		} else if ((this.format === 'entries' || this.format === 'watch') && observedKind(value) === ValueTag.Table) {
			const root = this.capture(value);
			this.rootEntries = 0;
			this.guest.visitTableEntries(value, this.captureStoredEntry);
			this.setEntryCount(root, this.rootEntries);
		} else this.capturePreview(value);
		if (this.parts.length !== this.cursor) { this.parts.length = this.cursor; this.changed = true; this.observationChanged = true; }
		if (this.changed) this.text = this.format === 'summary'
			? observedKind(value) === ValueTag.Table ? `${this.referenceType} #${observedWord(value)}` : this.guest.formatValue(value)
			: this.format === 'entries' ? this.guest.formatStoredEntries(value) : this.guest.previewValue(value, 1, STORED_ENTRIES_PREVIEW_LIMIT);
		this.valid = true;
		return this.text;
	}

	private capture(value: SuspendedGuestValue): number {
		const index = this.cursor++, tag = observedKind(value), scalar = this.guest.observedIdentityScalar(value, tag);
		const part = this.parts[index];
		if (part === undefined) {
			this.parts.push({ tag, scalar, entries: 0 });
			this.changed = true; this.observationChanged = true;
		}
		else if (part.tag !== tag || !Object.is(part.scalar, scalar)) {
			part.tag = tag; part.scalar = scalar;
			this.changed = true; this.observationChanged = true;
		}
		return index;
	}

	private setEntryCount(index: number, count: number): void {
		const part = this.parts[index];
		if (part.entries !== count) { part.entries = count; this.changed = true; this.observationChanged = true; }
	}

	/** Matches previewValue(1, 8): its immediate stored entries, terminal nested tables and ellipsis. */
	private capturePreview(value: SuspendedGuestValue): void {
		const index = this.capture(value);
		if (observedKind(value) === ValueTag.Record || observedKind(value) === ValueTag.Array) {
			const count = this.guest.records.visitFields(observedWord(value), (_name, entry) => this.setEntryCount(this.capture(entry), 0), 0, STORED_ENTRIES_PREVIEW_LIMIT, true);
			this.setEntryCount(index, count); return;
		}
		if (observedKind(value) !== ValueTag.Table) { this.setEntryCount(index, 0); return; }
		const table = observedWord(value), entry = this.entry ??= new ValueSlots(2);
		let count = 0;
		this.guest.tables.next(table, valueNil(), entry, 0);
		try {
			while (entry.getTag(0) !== ValueTag.Nil && count < STORED_ENTRIES_PREVIEW_LIMIT) {
				this.setEntryCount(this.capture(entry.get(0)), 0);
				this.setEntryCount(this.capture(entry.get(1)), 0);
				count++;
				this.guest.tables.next(table, entry.get(0), entry, 0);
			}
			this.setEntryCount(index, entry.getTag(0) !== ValueTag.Nil ? count + 1 : count);
		} finally { entry.clear(2); }
	}
}
