import type { RuntimeStackFrame } from './stack_trace';
import { WordCallRegister } from '../../toolchain/ts/lua/compiler/call_abi';
import { load as loadUpvalue } from '../../toolchain/ts/firmware/stock_upvalue';
import { stockTables } from '../../toolchain/ts/firmware/stock_tables';
import { readStockGlobalValue } from '../../toolchain/ts/firmware/stock_global_bank';
import { SYSTEM_GLOBAL_BANK_OFFSET } from '../../machine/ts/spec/blua32/execution_domain';
import { CLOSURE_BINDING_FLAGS, CLOSURE_PROTOTYPE_ADDRESS, captureAddress, executionDomain } from '../../toolchain/ts/firmware/stock_closure';
import { ScratchBuffer } from '../../machine/ts/common/scratchbuffer';
import type { CPU } from '../../machine/ts/machine/cpu/cpu';
import type { StringId } from '../../machine/ts/machine/cpu/string_pool';
import {
	TABLE_INDEX_CHAIN_LIMIT,
	TableLookupStatus, type TableRecords,
	type TableLookupResult,
} from '../../toolchain/ts/firmware/stock_tables';
import { ValueSlots } from '../../machine/ts/machine/cpu/value_slots';
import { type Value, asInteger, asStringId, isTruthy, valueFromTag, valueNil, valuePayload, valueIsTable, valueToString, valueTag, ValueTag } from '../../machine/ts/machine/cpu/value';
import type { Runtime } from '../../machine/ts/machine/runtime/runtime';
import type { ExecutionDomainId } from '../../machine/ts/spec/blua32/execution_domain';
import { StockStringIndex } from '../../toolchain/ts/firmware/stock_string_index';
import { observedRecordLifetime, retireObservedRecordLifetimes } from './record_lifetimes';
import { ManagedRecords } from '../../toolchain/ts/firmware/stock_managed';
import type { Blua32DebugValueLocation } from '../../machine/ts/spec/blua32/debug_value';
import { readDebugFrameValue } from './debug_values';

export type SuspendedGuestValue = Value;
/** Owned semantic identity within one physical heap; RAM String addresses can be reused. */
export type SuspendedValueIdentity =
	| { readonly tag: ValueTag.String; readonly scalar: string }
	| { readonly tag: Exclude<ValueTag, ValueTag.String>; readonly scalar: number };
type LinkedRuntimeFunctionLocation = { readonly domain: ExecutionDomainId; readonly address: number };
export type RuntimeFunctionLocationBuffer = { domain: ExecutionDomainId | null; address: number };
/** RAM functions have a shared address, not a ROM socket or linked symbols. */
export type RuntimeFunctionLocation = LinkedRuntimeFunctionLocation | { readonly domain: null; readonly address: number };
export const STORED_ENTRIES_PREVIEW_LIMIT = 8;
/** History restores retain snapshot identities, never borrowed guest objects or tool handles. */
export type GuestInvalidationReason = 'execution' | 'history-restored' | 'heap-replaced';

export type SuspendedGuestRead = {
	readonly kind: 'value';
	/** Borrowed for this read, not retained across execution or restore. */
	readonly value: SuspendedGuestValue;
} | {
	readonly kind: 'unavailable';
	readonly reason: 'not_a_table';
};

const NOT_A_TABLE: SuspendedGuestRead = { kind: 'unavailable', reason: 'not_a_table' };

export const enum SuspendedGuestValueKind {
	Nil,
	Boolean,
	Integer,
	Float,
	String,
	Table,
	Function,
	Thread,
	Record,
	Array,
}

type SuspendedGuestTableMemberVisitor = (
	name: string,
	value: SuspendedGuestValue,
) => void;

const METATABLE_LOOP_MESSAGE = 'Metatable __index loop detected while inspecting suspended guest state.';

export class SuspendedGuestSession {
	/** Borrowed Values are decoded only through this physical CPU's heap. */
	public readonly cpu: CPU;
	public readonly tables: TableRecords;
	public readonly records: ManagedRecords;
	public readonly stringIndex: StockStringIndex;
	private readonly lookupResult: TableLookupResult = {
		value: valueNil(), slot: -1, extraVisits: 0, status: TableLookupStatus.Resolved, receiver: 0,
	};
	private readonly entryScratch = new ScratchBuffer<ValueSlots>(() => new ValueSlots(2));
	private readonly previewParts = new ScratchBuffer<string[]>(() => []);
	private readonly previewVisited = new Set<number>();
	private readonly storedParts: string[] = [];
	private readonly formatStoredEntry = (key: Value, entry: Value): void => {
		this.storedParts.push(`${this.formatValue(key)}: ${this.previewValue(entry, 1, STORED_ENTRIES_PREVIEW_LIMIT)}`);
	};
	private readonly invalidationListeners = new Set<(reason: GuestInvalidationReason) => void>();
	private readonly historyReviewEndListeners = new Set<() => void>();

	public constructor(runtime: Runtime) {
		this.cpu = runtime.machine.cpu;
		this.tables = stockTables(this.cpu.memory);
		this.records = new ManagedRecords(this.cpu.memory);
		this.stringIndex = new StockStringIndex(this.cpu.memory);
	}

	public global(name: string): SuspendedGuestValue {
		return readStockGlobalValue(this.cpu.memory, this.stringIndex.find(name)!);
	}

	public systemGlobal(name: string): SuspendedGuestValue {
		return readStockGlobalValue(this.cpu.memory, this.stringIndex.find(name)!, SYSTEM_GLOBAL_BANK_OFFSET);
	}

	/** Decode semantic String data, without invoking value presentation. */
	public stringText(value: Value): string {
		return this.stringIndex.toString(asStringId(value));
	}

	/** UI borrowers end before execution and when restore replaces the inspected heap. */
	public onDidInvalidate(listener: (reason: GuestInvalidationReason) => void): () => void {
		this.invalidationListeners.add(listener);
		return () => this.invalidationListeners.delete(listener);
	}

	public invalidate(reason: GuestInvalidationReason = 'execution'): void {
		if (reason === 'heap-replaced') retireObservedRecordLifetimes(this.cpu);
		for (const listener of this.invalidationListeners) listener(reason);
	}

	/** The history owner ends review before takeover or discard; replay invalidation alone never does. */
	public onWillEndHistoryReview(listener: () => void): () => void {
		this.historyReviewEndListeners.add(listener);
		return () => this.historyReviewEndListeners.delete(listener);
	}

	public willEndHistoryReview(): void {
		for (const listener of this.historyReviewEndListeners) listener();
	}

	public identity(value: Value): SuspendedValueIdentity {
		const tag = valueTag(value);
		return tag === ValueTag.String
			? { tag, scalar: this.stringIndex.bytes(asStringId(value)) }
			: { tag, scalar: this.observedIdentityScalar(value, tag) };
	}
	public matchesIdentity(value: Value, identity: SuspendedValueIdentity): boolean {
		return valueTag(value) === identity.tag && this.observedIdentityScalar(value, identity.tag) === identity.scalar;
	}
	/** Strings retain their bytes; reference selection uses the physical address in its heap and history context. */
	public identityScalar(value: Value, tag: Exclude<ValueTag, ValueTag.String>): number;
	public identityScalar(value: Value, tag: ValueTag): number | string;
	public identityScalar(value: Value, tag: ValueTag): number | string {
		switch (tag) {
			case ValueTag.Nil: case ValueTag.False: case ValueTag.True: return 0;
			case ValueTag.Integer: return asInteger(value);
			case ValueTag.Float: return valuePayload(value);
			case ValueTag.String: return this.stringIndex.bytes(asStringId(value));
			case ValueTag.Table: case ValueTag.Closure: case ValueTag.CodeFunction: case ValueTag.Thread: case ValueTag.Record: case ValueTag.Array: return valuePayload(value);
			default: throw new Error('Internal table metadata is not a language value.');
		}
	}

	/** An observation is not a history address: recycling a slot ends the observed lifetime. */
	public observedIdentityScalar(value: Value, tag: Exclude<ValueTag, ValueTag.String>): number;
	public observedIdentityScalar(value: Value, tag: ValueTag): number | string;
	public observedIdentityScalar(value: Value, tag: ValueTag): number | string {
		switch (tag) {
			case ValueTag.Table: case ValueTag.Closure: case ValueTag.CodeFunction: case ValueTag.Thread: case ValueTag.Record: case ValueTag.Array:
				return observedRecordLifetime(this.cpu, tag, valuePayload(value));
			default: return this.identityScalar(value, tag);
		}
	}

	public kind(value: SuspendedGuestValue): SuspendedGuestValueKind {
		switch (valueTag(value)) {
			case ValueTag.Nil:
				return SuspendedGuestValueKind.Nil;
			case ValueTag.False:
			case ValueTag.True:
				return SuspendedGuestValueKind.Boolean;
			case ValueTag.Integer:
				return SuspendedGuestValueKind.Integer;
			case ValueTag.Float:
				return SuspendedGuestValueKind.Float;
			case ValueTag.String:
				return SuspendedGuestValueKind.String;
			case ValueTag.Thread:
				return SuspendedGuestValueKind.Thread;
			case ValueTag.Table:
				return SuspendedGuestValueKind.Table;
			case ValueTag.Record:
				return SuspendedGuestValueKind.Record;
			case ValueTag.Array:
				return SuspendedGuestValueKind.Array;
			case ValueTag.Closure:
			case ValueTag.CodeFunction:
				return SuspendedGuestValueKind.Function;
			default: throw new Error('Internal table metadata is not a language value.');
		}
	}

	public formatValue(value: SuspendedGuestValue): string {
		if (valueTag(value) === ValueTag.Record || valueTag(value) === ValueTag.Array) {
			const id = valuePayload(value);
			return `${this.records.typeName(id)}${valueTag(value) === ValueTag.Array ? ` (length ${this.records.length(id)})` : ''} #${id}`;
		}
		return valueToString(value, this.stringIndex);
	}

	/** Stored keys and holes are preserved; nested entries use the bounded debugger preview. */
	public formatStoredEntries(value: SuspendedGuestValue): string {
		if (valueTag(value) === ValueTag.Record || valueTag(value) === ValueTag.Array) {
			const parts: string[] = [];
			const limit = valueTag(value) === ValueTag.Array ? STORED_ENTRIES_PREVIEW_LIMIT : Number.MAX_SAFE_INTEGER;
			const count = this.records.visitFields(valuePayload(value), (name, entry) => parts.push(`${name}: ${this.previewValue(entry, 1, STORED_ENTRIES_PREVIEW_LIMIT)}`), 0, limit, true);
			if (count > limit) parts.push('…');
			return parts.length === 0 ? '{}' : parts.join('\n');
		}
		if (!valueIsTable(value)) return this.formatValue(value);
		this.storedParts.length = 0;
		this.visitTableEntries(value, this.formatStoredEntry);
		const text = this.storedParts.length === 0 ? '{}' : this.storedParts.join('\n');
		this.storedParts.length = 0;
		return text;
	}

	/** Same guest predicate as ValueSlots.isTruthy: only nil and false are false. */
	public isTruthy(value: SuspendedGuestValue): boolean {
		return isTruthy(value);
	}

	public frameValue(frame: RuntimeStackFrame, location: Blua32DebugValueLocation): Value { return readDebugFrameValue(this.cpu.memory, frame.words, location); }

	public frameCallable(frame: RuntimeStackFrame): Value {
		const memory = this.cpu.memory;
		return valueFromTag(memory.readRamRecordWord(frame.words + WordCallRegister.CallableTag * 4),
			memory.readRamRecordWord(frame.words + WordCallRegister.Callable * 4));
	}

	public readCapture(closure: Value, index: number): Value {
		const memory = this.cpu.memory;
		return loadUpvalue(memory, captureAddress(memory, valuePayload(closure), index));
	}

	/** A closure carries the execution domain in which its function record was bound. */
	public functionLocation(value: SuspendedGuestValue, target?: RuntimeFunctionLocationBuffer): RuntimeFunctionLocation | undefined {
		if (valueTag(value) !== ValueTag.Closure) return undefined;
		const closure = valuePayload(value);
		const address = this.cpu.memory.readRamRecordWord(closure + CLOSURE_PROTOTYPE_ADDRESS);
		const domain = executionDomain(this.cpu.memory.readRamRecordByte(closure + CLOSURE_BINDING_FLAGS));
		if (target === undefined) return { domain, address };
		target.domain = domain; target.address = address;
		return target;
	}

	public linkedFunctionLocation(value: SuspendedGuestValue): LinkedRuntimeFunctionLocation | undefined {
		const location = this.functionLocation(value);
		if (location !== undefined && location.domain !== null) return location;
	}

	public readStringMember(
		value: SuspendedGuestValue,
		name: string,
	): SuspendedGuestValue {
		if (valueTag(value) === ValueTag.Record || valueTag(value) === ValueTag.Array) return this.records.readPath(valuePayload(value), [name], 0)?.value ?? valueNil();
		const key = this.stringIndex.find(name);
		if (key == null) {
			return valueNil();
		}
		const table = valuePayload(value);
		this.tables.resolveStringIndex(table, key, this.lookupResult);
		if (this.lookupResult.status === TableLookupStatus.ChainExhausted) {
			throw new Error(METATABLE_LOOP_MESSAGE);
		}
		return this.lookupResult.status === TableLookupStatus.Resolved ? this.lookupResult.value : valueNil();
	}

	public readStringPath(
		value: SuspendedGuestValue,
		parts: ReadonlyArray<string>,
		startIndex: number,
	): SuspendedGuestRead {
		let current = value;
		for (let index = startIndex; index < parts.length;) {
			if (valueTag(current) === ValueTag.Record || valueTag(current) === ValueTag.Array) {
				const read = this.records.readPath(valuePayload(current), parts, index);
				if (read === undefined) return NOT_A_TABLE;
				current = read.value; index = read.next; continue;
			}
			if (!valueIsTable(current)) {
				return NOT_A_TABLE;
			}
			current = this.readStringMember(current, parts[index++]);
		}
		return { kind: 'value', value: current };
	}

	/** Stored entries only: numeric/boolean/reference keys are not stringified into lookup keys. */
	public visitTableEntries(value: SuspendedGuestValue, visitor: (key: SuspendedGuestValue, value: SuspendedGuestValue) => void): void {
		this.tables.forEachStoredEntry(valuePayload(value), visitor);
	}

	public visitTableStringMembers(
		value: SuspendedGuestValue,
		visitor: SuspendedGuestTableMemberVisitor,
	): void {
		const seen = new Set<StringId>();
		const visitEntry = (key: Value, entry: Value): void => {
			if (valueTag(key) !== ValueTag.String) return;
			const id = asStringId(key);
			if (!seen.has(id)) {
				// Lua lookup stops at the first stored value, including false and
				// non-callable shadows. Consumers filter the resolved members only.
				seen.add(id);
				visitor(this.stringIndex.toString(id), entry);
			}
		};
		let current = valuePayload(value);
		for (let depth = 0; depth < TABLE_INDEX_CHAIN_LIMIT; depth += 1) {
			this.tables.forEachStoredEntry(current, visitEntry);
			current = this.tables.indexParentTable(current);
			if (current === 0) return;
		}
		throw new Error(METATABLE_LOOP_MESSAGE);
	}

	public previewValue(
		value: SuspendedGuestValue,
		maxDepth: number,
		maxEntries: number,
	): string {
		try {
			return this.previewValueAtDepth(value, 0, maxDepth, maxEntries);
		} finally {
			this.previewVisited.clear();
			for (let depth = 0; depth < this.entryScratch.size; depth++) this.entryScratch.peek(depth).clear(2);
			this.entryScratch.clear();
		}
	}

	private previewValueAtDepth(
		value: SuspendedGuestValue,
		depth: number,
		maxDepth: number,
		maxEntries: number,
	): string {
		if (valueTag(value) === ValueTag.Record || valueTag(value) === ValueTag.Array) {
			const id = valuePayload(value), type = this.records.typeName(id) + (valueTag(value) === ValueTag.Array ? ` (length ${this.records.length(id)})` : '');
			if (depth >= maxDepth || this.previewVisited.has(id)) return `${type}{…}`;
			this.previewVisited.add(id);
			const parts = this.previewParts.get(depth); parts.length = 0;
			const count = this.records.visitFields(id, (name, entry) => parts.push(`${name} = ${this.previewValueAtDepth(entry, depth + 1, maxDepth, maxEntries)}`), 0, maxEntries);
			if (count > maxEntries) parts.push('…');
			const preview = `${type}{ ${parts.join(', ')} }`; parts.length = 0; return preview;
		}
		if (!valueIsTable(value)) {
			return valueToString(value, this.stringIndex);
		}
		const table = valuePayload(value);
		if (depth >= maxDepth || this.previewVisited.has(table)) {
			return '{…}';
		}
		this.previewVisited.add(table);
		const parts = this.previewParts.get(depth);
		const entry = this.entryScratch.get(depth);
		parts.length = 0;
		let entryCount = 0;
		this.tables.next(table, valueNil(), entry, 0);
		while (entry.getTag(0) !== ValueTag.Nil && entryCount < maxEntries) {
			const key = entry.get(0);
			parts.push(
				`${this.previewValueAtDepth(
					key,
					depth + 1,
					maxDepth,
					maxEntries,
				)} = ${this.previewValueAtDepth(
					entry.get(1),
					depth + 1,
					maxDepth,
					maxEntries,
				)}`,
			);
			entryCount += 1;
			this.tables.next(table, key, entry, 0);
		}
		if (entry.getTag(0) !== ValueTag.Nil) {
			parts.push('…');
		}
		const preview = parts.length === 0 ? '{}' : `{ ${parts.join(', ')} }`;
		parts.length = 0;
		entry.setNil(0);
		entry.setNil(1);
		return preview;
	}
}
