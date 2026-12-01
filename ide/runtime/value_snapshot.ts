import type { StringPool } from '../../machine/ts/machine/cpu/string_pool';
import type { TableRecords } from '../../toolchain/ts/firmware/stock_tables';
import { f32BitsToNumber } from '../../machine/ts/common/float32';
import { formatInteger, formatFloat } from '../../machine/ts/common/number_format';
import { ValueTag } from '../../machine/ts/machine/cpu/value';
import { observedKind, observedWord, observedInteger } from '../../toolchain/ts/firmware/observed_value';
import { ValueSlots } from '../../machine/ts/machine/cpu/value_slots';
import type { ManagedRecords } from '../../toolchain/ts/firmware/stock_managed';
import { isUnsignedObservation, type ObservedValue } from '../../toolchain/ts/firmware/observed_value';

/** Detached data, not UI text or live inspection handles. Also lossless across JSON transport. */
export type ValueSnapshot =
	| { readonly kind: 'nil' }
	| { readonly kind: 'boolean'; readonly value: boolean }
	| { readonly kind: 'integer'; readonly value: number }
	| { readonly kind: 'u32'; readonly value: number }
	| { readonly kind: 'float'; readonly bits: number }
	| { readonly kind: 'string'; readonly value: string; readonly omitted: boolean }
	| { readonly kind: 'table'; readonly id: number; readonly entries: readonly ValueSnapshotEntry[]; readonly omitted: boolean }
	| { readonly kind: 'record'; readonly id: number; readonly typeName: string; readonly fields: readonly ValueSnapshotField[]; readonly omitted: boolean }
	| { readonly kind: 'array'; readonly id: number; readonly typeName: string; readonly length: number; readonly fields: readonly ValueSnapshotField[]; readonly omitted: boolean }
	| { readonly kind: 'reference' | 'function' | 'thread'; readonly id: number }
export type ValueSnapshotEntry = { readonly key: ValueSnapshot; readonly value: ValueSnapshot };
export type ValueSnapshotField = { readonly name: string; readonly value: ValueSnapshot };
export const VALUE_SNAPSHOT_DEPTH = 3;
export const VALUE_SNAPSHOT_ENTRIES = 64;
export const VALUE_SNAPSHOT_CHARACTERS = 4096;
export const VALUE_SNAPSHOT_SLOTS = 1024;
const NO_ENTRIES: readonly ValueSnapshotEntry[] = [];
const NIL: ValueSnapshot = { kind: 'nil' };
const FALSE: ValueSnapshot = { kind: 'boolean', value: false };
const TRUE: ValueSnapshot = { kind: 'boolean', value: true };

/** Bounded stored-value snapshots. Never invokes Lua or retains guest objects/string IDs. */
export class GuestValueSnapshot {
	private readonly visited = new Map<number, Extract<ValueSnapshot, { kind: 'table' | 'record' | 'array' }>>();
	public get objects(): ReadonlyMap<number, Extract<ValueSnapshot, { kind: 'table' | 'record' | 'array' }>> { return this.visited; }
	private readonly scratch = Array.from({ length: VALUE_SNAPSHOT_DEPTH }, () => new ValueSlots(2));
	private readonly textUnits: number[] = [];
	private remainingEntries = 0;
	private remainingCharacters = 0;
	private remainingSlots = 0;
	public constructor(private readonly pool: StringPool, private readonly tableRecords: TableRecords, private readonly records: ManagedRecords) {}
	public begin(): void {
		this.visited.clear();
		this.remainingEntries = VALUE_SNAPSHOT_ENTRIES;
		this.remainingCharacters = VALUE_SNAPSHOT_CHARACTERS;
		this.remainingSlots = VALUE_SNAPSHOT_SLOTS;
	}
	public read(values: ValueSlots, index: number, depth = 0): ValueSnapshot {
		return this.readValue(values.get(index), depth);
	}
	public readValue(value: ObservedValue, depth = 0): ValueSnapshot {
		if (isUnsignedObservation(value)) return { kind: 'u32', value: value.word };
		const tag = observedKind(value);
		switch (tag) {
			case ValueTag.Nil: return NIL;
			case ValueTag.False: return FALSE;
			case ValueTag.True: return TRUE;
			case ValueTag.Integer: return { kind: 'integer', value: observedInteger(value) };
			// Raw binary32 words survive JSON, including NaN payload/sign and -0.
			// Decode only for presentation, not on the observed guest's path.
			case ValueTag.Float: return { kind: 'float', bits: observedWord(value) };
			case ValueTag.String: {
				const text = this.pool.toString(observedWord(value));
				const length = Math.min(text.length, this.remainingCharacters);
				this.remainingCharacters -= length;
				// A substring can retain the entire guest string's backing storage,
				// even after restoring the pool. Own only the budgeted UTF-16 units.
				const units = this.textUnits;
				units.length = length;
				for (let offset = 0; offset < length; offset++) units[offset] = text.charCodeAt(offset);
				return { kind: 'string', value: String.fromCharCode(...units), omitted: length < text.length };
			}
			case ValueTag.Closure: case ValueTag.CodeFunction: return { kind: 'function', id: observedWord(value) };
			case ValueTag.Thread: return { kind: 'thread', id: observedWord(value) };
			case ValueTag.Record: return this.readManaged(observedWord(value), depth, false);
			case ValueTag.Array: return this.readManaged(observedWord(value), depth, true);
			case ValueTag.Table: break;
			default: throw new Error('Internal table metadata is not a language value.');
		}
		const id = observedWord(value);
		if (this.visited.has(id)) return { kind: 'reference', id };
		if (depth === VALUE_SNAPSHOT_DEPTH) return { kind: 'table', id, entries: NO_ENTRIES, omitted: true };
		const entries: ValueSnapshotEntry[] = [], scratch = this.scratch[depth];
		const snapshot = { kind: 'table' as const, id, entries, omitted: false };
		this.visited.set(id, snapshot);
		let slot = 0, omitted = false;
		const count = this.tableRecords.storedSlotCount(id);
		while (slot < count && this.remainingSlots > 0) {
			this.remainingSlots--;
			if (!this.tableRecords.loadStoredEntry(id, slot++, scratch, 0)) continue;
			if (this.remainingEntries === 0) { omitted = true; break; }
			this.remainingEntries--;
			// Table keys are identities, not a second traversal of the object graph.
			entries.push({ key: this.read(scratch, 0, VALUE_SNAPSHOT_DEPTH), value: this.read(scratch, 1, depth + 1) });
		}
		scratch.clear(2);
		snapshot.omitted = omitted || slot < count;
		return snapshot;
	}
	private readManaged(id: number, depth: number, array: boolean): ValueSnapshot {
		if (this.visited.has(id)) return { kind: 'reference', id };
		const fields: ValueSnapshotField[] = [];
		const common = { id, typeName: this.records.typeName(id), fields, omitted: depth === VALUE_SNAPSHOT_DEPTH };
		const snapshot = array ? { ...common, kind: 'array' as const, length: this.records.length(id) } : { ...common, kind: 'record' as const };
		if (snapshot.omitted) return snapshot;
		this.visited.set(id, snapshot);
		const limit = Math.min(this.remainingEntries, this.remainingSlots);
		const count = this.records.visitFields(id, (name, value) => {
			if (this.remainingEntries === 0 || this.remainingSlots === 0) { snapshot.omitted = true; return; }
			--this.remainingEntries; --this.remainingSlots;
			fields.push({ name, value: this.readValue(value, depth + 1) });
		}, 0, limit, true);
		snapshot.omitted ||= count > fields.length;
		return snapshot;
	}
}

/** Format only when a consumer requests text, never on the emitting guest's path. */
export function formatValueSnapshot(value: ValueSnapshot): string {
	switch (value.kind) {
		case 'nil': return 'nil';
		case 'boolean': return String(value.value);
		case 'integer': case 'u32': return formatInteger(value.value);
		case 'float': return formatFloat(f32BitsToNumber(value.bits));
		case 'string': return JSON.stringify(value.value);
		case 'record': return `${value.typeName} #${value.id}`;
		case 'array': return `${value.typeName} (length ${value.length}) #${value.id}`;
		default: return `${value.kind} #${value.id}`;
	}
}
