import { RAM_RECORD_WORD_MASK } from '../../spec/bmsx/memory_map';
import { GC_OBJECT_PREFIX, GC_RECORD_LINK } from './gc_object';
import { nextPowerOfTwo } from '../common/numeric';
import { LUA_FAULT_REASON_INDEX_NAN, LUA_FAULT_REASON_INDEX_NIL, LUA_FAULT_REASON_INVALID_NEXT_KEY } from '../../spec/blua32/cop0';
import { LuaExecutionError } from './errors';
import { LuaAllocationMode, LuaAllocationRecovery } from './lua_heap';
import { gcPacedPhase, type GcHeap } from './gc_heap';
import { readLE32, writeLE32 } from '../../common/endian';
import type { StringId } from './string_pool';
import {
	ValueTag, asInteger, canonicalTableKey, isNil, hashCanonicalTableKey, valueFromTag, valueInteger,
	valueIsNaN, valueNil, valuePayload, valueString, valueTable, valueTag, type Value,
} from './value';
import { ValueSlots, type ValueWriteTarget } from './value_slots';

const TABLE_HASH_NEXT_END = -1;
const TABLE_MAX_ARRAY_INDEX = 0x7fffffff;
const TABLE_HASH_SLOT_BUDGET_BYTES = 10;
// A fixed-string Store carries an unprobed, absent (-1), or matched hash node,
// including a matched tombstone.
export const TABLE_HASH_UNPROBED = -2;
export const HASH_STORE_DECLINED = -3;
export const TABLE_INDEX_CHAIN_LIMIT = 2000;  // Lua 5.5 MAXTAGLOOP
export const enum TableLookupStatus { Resolved, ChainExhausted, Invoke, NonTable, Store }
export type TableLookupResult = { value: Value; slot: number; status: TableLookupStatus; receiver: number };
type StoredEntryVisitor = (key: Value, value: Value) => void;
export interface TableStringProbe { node: number; value: Value }

export const enum TableHeader {
	Kind = 0, NewIndexAbsent = 2, Gray = 4, Metatable = 8, HashStorage = 12, Array = 16, Hash = 20, Length = 24, Free = 28, ArrayStorage = 32,
}
// One 16-byte hash node holds a whole mapping: both payload words, both tags
// and the signed collision link (machine/cpp table.h HashNodeField).
export const HASH_NODE_KEY_WORD = 0, HASH_NODE_VALUE_WORD = 4, HASH_NODE_KEY_TAG = 8, HASH_NODE_VALUE_TAG = 9, HASH_NODE_LINK = 12;
export const HASH_NODE_SHIFT = 4, HASH_NODE_BYTES = 1 << HASH_NODE_SHIFT;
// Logical hash slots: keys are [0, hash), their values [hash, 2 * hash).
function hashSlotWord(nodes: number, hash: number, slot: number): number {
	return slot < hash ? nodes + (slot << HASH_NODE_SHIFT) + HASH_NODE_KEY_WORD
		: nodes + ((slot - hash) << HASH_NODE_SHIFT) + HASH_NODE_VALUE_WORD;
}
function hashSlotTag(nodes: number, hash: number, slot: number): number {
	return slot < hash ? nodes + (slot << HASH_NODE_SHIFT) + HASH_NODE_KEY_TAG
		: nodes + ((slot - hash) << HASH_NODE_SHIFT) + HASH_NODE_VALUE_TAG;
}
export const TABLE_RECORD_FIELDS_MAX = 8;
export type TableRecordTemplate = {
	readonly keys: Uint32Array; readonly fields: Int8Array; readonly next: Int8Array; readonly homes: number;
};

export class TableRecords {
	// Returning allocation never calls the guest or collector. Only the
	// synchronous fill reads this heap-local scratch; it is not a root.
	public readonly constructorFields = new Array<Value>(TABLE_RECORD_FIELDS_MAX);
	public readonly lookup: TableLookupResult = {
		value: valueNil(), slot: -1, status: TableLookupStatus.Resolved, receiver: 0,
	};
	private readonly bulkArray = new ValueSlots(0);
	private readonly resizePlan = { array: 0, hashEntries: 0, pureArrayGrowth: false };
	private static readonly rehashIntegerCounts = new Uint32Array(32);
	static readonly HEADER_BYTES = 36;
	static readonly HEADER_CHARGE = 32;
	public readonly newIndexKey: Value;
	public constructor(private readonly heap: GcHeap, newIndexKey: StringId) {
		this.newIndexKey = valueString(newIndexKey);
	}
	public initialize(record: number, array: number, hash: number): void {
		const memory = this.heap.memory;
		const kind = ValueTag.Table | (this.heap.white() << 8) | (1 << (8 * TableHeader.NewIndexAbsent));
		memory.writeRamRecordPair(record + TableHeader.Kind, kind, 0);
		this.writeHeader(record, TableHeader.Metatable, 0);
		memory.writeRamRecordPair(record + TableHeader.Array, array, hash);
		memory.writeRamRecordPair(record + TableHeader.Length, 0, hash - 1);
		this.initializeArray(this.arrayAddress(record), array, 0);
		this.initializeHash(this.hashAddress(record), hash);
	}
	public copyOwn(source: number): number {
		const array = this.arrayCapacity(source), hash = this.hashSize(source);
		const copy = this.heap.budget.allocateRecord(TableRecords.HEADER_BYTES, true, array * 5, TableHeader.ArrayStorage,
			valueTable(source), valueNil(), valueNil(), TableRecords.HEADER_CHARGE + TableRecords.allocationCharge(array, hash), LuaAllocationMode.Direct,
			TableRecords.hashStorageBytes(hash), TableHeader.HashStorage);
		// The rooted source keeps its layout, but admission can clear weak entries.
		const memory = this.heap.memory;
		const absence = memory.readRamRecordByte(source + TableHeader.NewIndexAbsent);
		const kind = ValueTag.Table | (this.heap.white() << 8) | (absence << (8 * TableHeader.NewIndexAbsent));
		memory.writeRamRecordPair(copy + TableHeader.Kind, kind, 0);
		this.writeHeader(copy, TableHeader.Metatable, 0);
		memory.writeRamRecordPair(copy + TableHeader.Array, array, hash);
		memory.writeRamRecordPair(copy + TableHeader.Length, this.lengthHint(source), this.readHeader(source, TableHeader.Free));
		this.copyStorage(this.arrayAddress(copy), this.arrayAddress(source), array * 5);
		this.copyStorage(this.hashAddress(copy), this.hashAddress(source), TableRecords.hashStorageBytes(hash));
		this.heap.publishObject(copy);
		return copy;
	}
	private copyStorage(dst: number, src: number, bytes: number): void {
		if (!bytes) return;
		const start = src & RAM_RECORD_WORD_MASK, target = dst & RAM_RECORD_WORD_MASK;
		this.heap.memory.ramData().copyWithin(target, start, start + bytes);
		this.heap.memory.invalidateRamWrite(target, bytes);
	}
	public static planStringRecord(keys: Uint32Array): TableRecordTemplate {
		const capacity = TableRecords.hashCapacity(keys.length);
		const fields = new Int8Array(capacity).fill(-1), next = new Int8Array(capacity).fill(-1);
		const home = new Uint8Array(keys.length);
		let homes = 0;
		for (let i = 0; i < keys.length; ++i) {
			home[i] = hashCanonicalTableKey(valueString(keys[i])) & (capacity - 1);
			homes |= 1 << home[i];
		}
		let available = ((1 << capacity) - 1) & ~homes;
		for (let i = 0; i < keys.length; ++i) {
			const h = home[i];
			if (fields[h] < 0) fields[h] = i;
			else {
				const slot = 31 - Math.clz32(available & -available);
				available &= available - 1;
				fields[slot] = i; next[slot] = next[h]; next[h] = slot;
			}
		}
		return { keys, fields, next, homes };
	}

	public fillStringRecord(record: number, layout: TableRecordTemplate): void {
		const m = this.heap.memory, ram = m.ramData(), words = m.ramWords;
		const nodes = this.hashAddress(record) & RAM_RECORD_WORD_MASK;
		let present = false;
		for (let homes = layout.homes; homes; homes &= homes - 1) {
			const home = 31 - Math.clz32(homes & -homes);
			let previous = -1;
			for (let source = home; source >= 0; source = layout.next[source]) {
				const field = layout.fields[source], v = this.constructorFields[field];
				if (isNil(v)) continue;
				const slot = previous < 0 ? home : source, node = nodes + (slot << HASH_NODE_SHIFT);
				if (previous >= 0) words[(nodes + (previous << HASH_NODE_SHIFT) + HASH_NODE_LINK) >>> 2] = slot;
				const key = layout.keys[field];
				ram[node + HASH_NODE_KEY_TAG] = ValueTag.String;
				words[(node + HASH_NODE_KEY_WORD) >>> 2] = key;
				ram[node + HASH_NODE_VALUE_TAG] = valueTag(v);
				words[(node + HASH_NODE_VALUE_WORD) >>> 2] = valuePayload(v);
				if (valueString(key) === this.newIndexKey) m.writeRamRecordByte(record + TableHeader.NewIndexAbsent, 0);
				previous = slot; present = true;
			}
		}
		if (present) {
			m.invalidateRamWrite(nodes, TableRecords.hashStorageBytes(layout.fields.length));
			this.heap.writeBarrier(record, GC_RECORD_LINK);
		}
	}

	public static hashCapacity(size: number): number { return size > 0 ? nextPowerOfTwo(size) : 0; }
	public static hashStorageBytes(count: number): number { return count << HASH_NODE_SHIFT; }
	private hashNext(nodes: number, node: number): number {
		return this.heap.memory.readRamRecordWord(nodes + (node << HASH_NODE_SHIFT) + HASH_NODE_LINK) | 0;
	}
	private setHashNext(nodes: number, node: number, next: number): void {
		this.heap.memory.writeRamRecordWord(nodes + (node << HASH_NODE_SHIFT) + HASH_NODE_LINK, next >>> 0);
	}
	public static storageBytes(array: number, hash: number): number { return 5 * array + TableRecords.hashStorageBytes(hash); }
	public static allocationCharge(array: number, hash: number): number { return 5 * array + TABLE_HASH_SLOT_BUDGET_BYTES * hash; }
	private readHeader(record: number, field: TableHeader): number { return this.heap.memory.readRamRecordWord(record + field); }
	private writeHeader(record: number, field: TableHeader, word: number): void { this.heap.memory.writeRamRecordWord(record + field, word); }
	public metatableAddress(record: number): number { return this.readHeader(record, TableHeader.Metatable); }
	// Only the metatable's own mapping matters. Its mutation paths maintain the proof.
	private newIndexMetatable(record: number): number {
		const meta = this.metatableAddress(record);
		return meta !== 0 && this.heap.memory.readRamRecordByte(meta + TableHeader.NewIndexAbsent) === 1 ? 0 : meta;
	}
	public setMetatableAddress(record: number, address: number): void {
		this.heap.writeBarrier(record, GC_RECORD_LINK);
		this.writeHeader(record, TableHeader.Metatable, address);
	}
	public arrayCapacity(record: number): number { return this.readHeader(record, TableHeader.Array); }
	public hashSize(record: number): number { return this.readHeader(record, TableHeader.Hash); }
	private lengthHint(record: number): number { return this.readHeader(record, TableHeader.Length); }
	private hashFree(record: number): number { return this.readHeader(record, TableHeader.Free) | 0; }
	public arrayAddress(record: number): number { return this.readHeader(record, TableHeader.ArrayStorage); }
	public hashAddress(record: number): number { return this.readHeader(record, TableHeader.HashStorage); }
	private bindHash(record: number, hash: number, address: number): void {
		this.writeHeader(record, TableHeader.HashStorage, address);
		this.writeHeader(record, TableHeader.Hash, hash);
		this.writeHeader(record, TableHeader.Free, hash - 1);
	}
	private initializeArray(address: number, capacity: number, retained: number): void {
		if (!capacity) return;
		const memory = this.heap.memory, ram = memory.ramData();
		const tags = (address & RAM_RECORD_WORD_MASK) + capacity * 4;
		ram.fill(ValueTag.Nil, tags + retained, tags + capacity);
		memory.invalidateRamWrite(tags, capacity);
	}
	private initializeHash(address: number, count: number): void {
		if (!count) return;
		const memory = this.heap.memory, ram = memory.ramData(), base = address & RAM_RECORD_WORD_MASK;
		const bytes = TableRecords.hashStorageBytes(count);
		for (let node = base; node < base + bytes; node += HASH_NODE_BYTES) {
			writeLE32(ram, node + HASH_NODE_KEY_TAG, 0);
			writeLE32(ram, node + HASH_NODE_LINK, TABLE_HASH_NEXT_END);
		}
		memory.invalidateRamWrite(base, bytes);
	}
	private freeStorage(record: number): void {
		const array = this.arrayAddress(record), hash = this.hashAddress(record);
		if (array) this.heap.budget.releaseRecord(array, this.arrayCapacity(record) * 5);
		if (hash) this.heap.budget.releaseRecord(hash, this.hashSize(record) * TABLE_HASH_SLOT_BUDGET_BYTES);
	}
	public freeRecord(record: number): void {
		this.freeStorage(record);
		this.heap.budget.releaseObject(record, TableRecords.HEADER_CHARGE);
	}
	private tagAt(record: number, slot: number): ValueTag {
		return this.heap.memory.readRamRecordByte(hashSlotTag(this.hashAddress(record), this.hashSize(record), slot));
	}
	private writeHashSlot(nodes: number, hash: number, slot: number, tag: ValueTag, word: number): void {
		this.heap.memory.writeRamRecordWord(hashSlotWord(nodes, hash, slot), word);
		this.heap.memory.writeRamRecordByte(hashSlotTag(nodes, hash, slot), tag);
	}
	private writeSlot(words: number, tags: number, slot: number, tag: ValueTag, word: number): void {
		this.heap.memory.writeRamRecordWord(words + slot * 4, word);
		this.heap.memory.writeRamRecordByte(tags + slot, tag);
	}
	private hashValueSlot(record: number, index: number): number { return this.hashSize(record) + index; }
	// Callers normalize the key once before lookup/insertion. Integral Float
	// keys are Integer keys, including -0. Nil and NaN cannot name entries.
	private getArrayIndex(key: Value): number {
		return valueTag(key) === ValueTag.Integer ? this.integerArrayIndex(asInteger(key)) : -1;
	}
	private integerArrayIndex(key: number): number { return key > 0 ? key - 1 : -1; }
	private findNodeIndex(record: number, key: Value): number {
		const hash = this.hashSize(record);
		if (hash === 0) return -1;
		const words = this.hashAddress(record);
		const home = hashCanonicalTableKey(key) & (hash - 1);
		return this.probeHash(key, home, words);
	}
	private probeHash(key: Value, home: number, nodes: number): number {
		const memory = this.heap.memory, bytes = memory.ramData(), words = memory.ramWords;
		const base = nodes & RAM_RECORD_WORD_MASK, tag = valueTag(key), payload = valuePayload(key);
		let index = home;
		do {
			const n = base + (index << HASH_NODE_SHIFT);
			if (bytes[n + HASH_NODE_KEY_TAG] === tag && words[(n + HASH_NODE_KEY_WORD) >>> 2] === payload) return index;
			index = words[(n + HASH_NODE_LINK) >>> 2] | 0;
		} while (index >= 0);
		return -1;
	}

	public get(record: number, rawKey: Value): Value {
		if (isNil(rawKey) || valueIsNaN(rawKey)) return valueNil();
		const key = canonicalTableKey(rawKey);
		return this.getCanonical(record, key, this.getArrayIndex(key));
	}
	private getCanonical(record: number, key: Value, arrayIndex: number): Value {
		if (arrayIndex >= 0 && arrayIndex < this.arrayCapacity(record)) return this.arrayValue(record, arrayIndex);
		return this.getHash(record, key);
	}
	public getHash(record: number, key: Value): Value {
		const hash = this.hashSize(record);
		if (!hash) return valueNil();
		const words = this.hashAddress(record);
		const index = this.probeHash(key, hashCanonicalTableKey(key) & (hash - 1), words);
		if (index < 0) return valueNil();
		const slot = hash + index;
		return valueFromTag(this.heap.memory.readRamRecordByte(hashSlotTag(words, hash, slot)), this.heap.memory.readRamRecordWord(hashSlotWord(words, hash, slot)));
	}
	// No new node, allocation, method call or frame publication on this path.
	public tryAssignIdentity(record: number, key: Value, value: Value): boolean {
		const index = this.findNodeIndex(record, key);
		if (index < 0) return isNil(value) && this.newIndexMetatable(record) === 0;
		const node = this.hashAddress(record) + (index << HASH_NODE_SHIFT), memory = this.heap.memory;
		const absent = memory.readRamRecordByte(node + HASH_NODE_VALUE_TAG) === ValueTag.Nil;
		if (absent && this.newIndexMetatable(record) !== 0) return false;
		const tag = valueTag(value);
		if (tag !== ValueTag.Nil) {
			const word = valuePayload(value);
			this.heap.writeTableAssignment(record, tag, word, absent ? key : undefined);
			memory.writeRamRecordWord(node + HASH_NODE_VALUE_WORD, word);
		}
		memory.writeRamRecordByte(node + HASH_NODE_VALUE_TAG, tag);
		return true;
	}
	private arrayValue(record: number, slot: number): Value {
		const words = this.arrayAddress(record), memory = this.heap.memory;
		return valueFromTag(memory.readRamRecordByte(words + this.arrayCapacity(record) * 4 + slot), memory.readRamRecordWord(words + slot * 4));
	}
	public load(record: number, keyTag: ValueTag, keyWord: number, target: ValueWriteTarget, destination: number): void {
		const value = this.get(record, valueFromTag(keyTag, keyWord));
		target.setEncoded(destination, valueTag(value), valuePayload(value));
	}
	public getInteger(record: number, index: number): Value {
		return this.getCanonical(record, valueInteger(index), this.integerArrayIndex(index));
	}
	public loadInteger(record: number, index: number, target: ValueWriteTarget, destination: number): void {
		const array = this.integerArrayIndex(index);
		if (array >= 0 && array < this.arrayCapacity(record)) {
			const value = this.arrayValue(record, array); target.setEncoded(destination, valueTag(value), valuePayload(value)); return;
		}
		const value = this.getInteger(record, index);
		target.setEncoded(destination, valueTag(value), valuePayload(value));
	}
	public loadIntegerArrayKey(record: number, index: number, target: ValueWriteTarget, destination: number): boolean {
		const slot = this.integerArrayIndex(index), array = this.arrayCapacity(record);
		if (slot < 0 || slot >= array) return false;
		const memory = this.heap.memory, words = this.arrayAddress(record);
		const tags = words + array * 4;
		const tag = memory.readRamRecordByte(tags + slot);
		if (tag === ValueTag.Nil && this.metatableAddress(record) !== 0) return false;
		target.setEncoded(destination, tag, memory.readRamRecordWord(words + slot * 4)); return true;
	}
	public storeIntegerArrayKey(record: number, index: number, tag: ValueTag, word: number): boolean {
		const slot = this.integerArrayIndex(index), array = this.arrayCapacity(record);
		if (slot < 0 || slot >= array) return false;
		const words = this.arrayAddress(record), tags = words + array * 4;
		if (this.heap.memory.readRamRecordByte(tags + slot) === ValueTag.Nil) {
			const meta = this.newIndexMetatable(record);
			if (meta !== 0 && !isNil(this.getStringKey(meta, valuePayload(this.newIndexKey)))) return false;
		}
		this.heap.writeTableAssignment(record, tag, word);
		this.writeSlot(words, tags, slot, tag, word);
		this.updateLengthHint(record, slot, tag !== ValueTag.Nil);
		return true;
	}
	public setInteger(record: number, index: number, value: Value): void { this.set(record, valueInteger(index), value); }
	public storeInteger(record: number, index: number, tag: ValueTag, word: number): void { this.set(record, valueInteger(index), valueFromTag(tag, word)); }
	// A byte offset in this table's current RAM vector, never a site prediction.
	public stringNode(record: number, key: StringId): number {
		const hash = this.hashSize(record);
		if (!hash) return 0;
		const nodes = this.hashAddress(record) & RAM_RECORD_WORD_MASK, string = valueString(key);
		const slot = this.probeHash(string, hashCanonicalTableKey(string) & (hash - 1), nodes);
		return slot < 0 ? 0 : nodes + (slot << HASH_NODE_SHIFT);
	}
	public tryOverwriteString(record: number, key: StringId, value: Value, result: TableLookupResult): boolean {
		const hash = this.hashSize(record);
		if (!hash) { result.slot = -1; return false; }
		const nodes = this.hashAddress(record) & RAM_RECORD_WORD_MASK, string = valueString(key);
		const slot = this.probeHash(string, hashCanonicalTableKey(string) & (hash - 1), nodes);
		if (slot >= 0 && !isNil(value)) {
			const node = nodes + (slot << HASH_NODE_SHIFT);
			if (this.heap.memory.ramData()[node + HASH_NODE_VALUE_TAG] !== ValueTag.Nil) {
				this.overwriteNode(record, node, value); return true;
			}
		}
		result.slot = slot; return false;
	}
	private overwriteNode(record: number, node: number, value: Value): void {
		const memory = this.heap.memory, tag = valueTag(value), word = valuePayload(value);
		this.heap.writeTableAssignment(record, tag, word);
		memory.ramWords[(node + HASH_NODE_VALUE_WORD) >>> 2] = word;
		memory.ramData()[node + HASH_NODE_VALUE_TAG] = tag;
		const watches = memory.ramWriteWatches();
		if (watches.historyEpoch() & 1) watches.consumeHistoryWrites(node + HASH_NODE_VALUE_WORD, HASH_NODE_VALUE_TAG - HASH_NODE_VALUE_WORD + 1);
	}
	public getStringKey(record: number, key: StringId): Value {
		const node = this.stringNode(record, key), memory = this.heap.memory;
		return node ? valueFromTag(memory.ramData()[node + HASH_NODE_VALUE_TAG], memory.ramWords[(node + HASH_NODE_VALUE_WORD) >>> 2]) : valueNil();
	}
	public beginStringProbe(record: number, key: StringId, probe: TableStringProbe): void {
		const count = this.hashSize(record);
		probe.node = count === 0 ? -1 : hashCanonicalTableKey(valueString(key)) & (count - 1);
		probe.value = valueNil();
	}
	public advanceStringProbe(record: number, key: StringId, probe: TableStringProbe, limit: number): number {
		const words = this.hashAddress(record), memory = this.heap.memory;
		let node = probe.node, inspected = 0;
		while (node >= 0 && inspected < limit) {
			++inspected;
			const address = words + (node << HASH_NODE_SHIFT);
			if (memory.readRamRecordByte(address + HASH_NODE_KEY_TAG) === ValueTag.String && memory.readRamRecordWord(address + HASH_NODE_KEY_WORD) === key) {
				probe.value = valueFromTag(memory.readRamRecordByte(address + HASH_NODE_VALUE_TAG), memory.readRamRecordWord(address + HASH_NODE_VALUE_WORD));
				node = -1; break;
			}
			node = this.hashNext(words, node);
		}
		probe.node = node;
		return inspected;
	}
	public metafield(record: number, key: StringId): Value {
		const meta = this.metatableAddress(record);
		return meta !== 0 ? this.getStringKey(meta, key) : valueNil();
	}
	public resolveIndex(receiver: Value, key: Value, result: TableLookupResult): void {
		if (valueTag(receiver) === ValueTag.Table) {
			const record = valuePayload(receiver);
			const own = valueTag(key) === ValueTag.String ? this.getStringKey(record, valuePayload(key)) : this.get(record, key);
			if (!isNil(own) || !this.metatableAddress(record)) {
				result.value = own; result.receiver = record; result.status = TableLookupStatus.Resolved; return;
			}
		}
		this.finishIndex(receiver, key, result);
	}
	// The initial receiver has already missed. Probe each forwarded receiver once.
	public finishIndex(receiver: Value, key: Value, result: TableLookupResult, depth = 0): void {
		const string = valueTag(key) === ValueTag.String, canonical = canonicalTableKey(key);
		const valid = !isNil(canonical) && !valueIsNaN(canonical), index = string ? -1 : this.getArrayIndex(canonical);
		for (; depth < TABLE_INDEX_CHAIN_LIMIT; ++depth) {
			const record = valuePayload(receiver);
			let method: Value;
			if (valueTag(receiver) === ValueTag.Table) {
				method = this.metafield(record, this.heap.indexKey);
				if (isNil(method)) {
					result.value = valueNil(); result.receiver = record; result.status = TableLookupStatus.Resolved; return;
				}
			} else if (valueTag(receiver) === ValueTag.String && !isNil(this.heap.stringIndexTable)) method = this.heap.stringIndexTable;
			else { result.value = receiver; result.status = TableLookupStatus.NonTable; return; }
			const tag = valueTag(method);
			if (tag === ValueTag.Closure || tag === ValueTag.BuiltinFunction) {
				result.value = method; result.receiver = record; result.status = TableLookupStatus.Invoke; return;
			}
			receiver = method;
			if (tag === ValueTag.Table) {
				const address = valuePayload(receiver);
				const own = string ? this.getStringKey(address, valuePayload(key)) : valid ? this.getCanonical(address, canonical, index) : valueNil();
				if (!isNil(own)) { result.value = own; result.receiver = address; result.status = TableLookupStatus.Resolved; return; }
			}
		}
		result.status = TableLookupStatus.ChainExhausted;
	}
	public resolveAssignment(receiver: Value, rawKey: Value, result: TableLookupResult, fixedString = false, ownSlot = TABLE_HASH_UNPROBED): void {
		fixedString ||= valueTag(rawKey) === ValueTag.String;
		const validKey = fixedString || (!isNil(rawKey) && !valueIsNaN(rawKey));
		const key = fixedString ? rawKey : canonicalTableKey(rawKey);
		const arrayIndex = fixedString ? -1 : this.getArrayIndex(key);
		for (let depth = 0;; ++depth) {
			if (valueTag(receiver) !== ValueTag.Table) {
				if (depth === TABLE_INDEX_CHAIN_LIMIT) break;
				result.value = receiver; result.slot = -1; result.status = TableLookupStatus.NonTable; return;
			}
			const record = valuePayload(receiver), meta = this.newIndexMetatable(record);
			if (meta === 0 && depth < TABLE_INDEX_CHAIN_LIMIT) {
				result.receiver = record; result.slot = ownSlot;
				result.status = TableLookupStatus.Store; return;
			}
			let slot = TABLE_HASH_UNPROBED, present = false;
			if (fixedString) {
				const hash = this.hashSize(record);
				slot = -1;
				if (hash !== 0) {
					const words = this.hashAddress(record);
					slot = ownSlot === TABLE_HASH_UNPROBED ? this.probeHash(key, hashCanonicalTableKey(key) & (hash - 1), words) : ownSlot;
					present = slot >= 0 && this.heap.memory.readRamRecordByte(hashSlotTag(words, hash, hash + slot)) !== ValueTag.Nil;
				}
			} else if (validKey) present = !isNil(this.getCanonical(record, key, arrayIndex));
			if (!present && depth === TABLE_INDEX_CHAIN_LIMIT) break;
			const method = present ? valueNil() : this.getStringKey(meta, valuePayload(this.newIndexKey));
			const tag = valueTag(method);
			if (tag === ValueTag.Nil || tag === ValueTag.Closure || tag === ValueTag.BuiltinFunction) {
				result.receiver = record; result.value = method;
				result.status = tag === ValueTag.Nil ? TableLookupStatus.Store : TableLookupStatus.Invoke;
				result.slot = tag === ValueTag.Nil ? slot : -1;
				return;
			}
			receiver = method; ownSlot = TABLE_HASH_UNPROBED;
		}
		result.slot = -1; result.status = TableLookupStatus.ChainExhausted;
	}
	public set(record: number, key: Value, value: Value): void {
		this.setOwn(record, key, value, TABLE_HASH_UNPROBED, LuaAllocationMode.Direct, 0);
	}
	public assignScheduled(record: number, key: Value, value: Value, slot = TABLE_HASH_UNPROBED, extraHashSlots = 0): number {
		return this.setOwn(record, key, value, slot, LuaAllocationMode.Scheduled, extraHashSlots);
	}
	public resumeAssignment(record: number, key: Value, value: Value, extraHashSlots: number): boolean {
		return this.setOwn(record, key, value, TABLE_HASH_UNPROBED, LuaAllocationMode.Retry, extraHashSlots) !== HASH_STORE_DECLINED;
	}
	private setOwn(record: number, rawKey: Value, value: Value, resolved: number, policy: LuaAllocationMode, extraHashSlots = 0): number {
		if (isNil(rawKey)) throw new LuaExecutionError(LUA_FAULT_REASON_INDEX_NIL);
		if (valueIsNaN(rawKey)) throw new LuaExecutionError(LUA_FAULT_REASON_INDEX_NAN);
		const key = canonicalTableKey(rawKey);
		const tag = valueTag(value);
		const slot = this.getArrayIndex(key), array = this.arrayCapacity(record);
		if (slot >= 0 && slot < array) {
			const word = valuePayload(value);
			this.heap.writeTableAssignment(record, tag, word);
			const words = this.arrayAddress(record);
			this.writeSlot(words, words + array * 4, slot, tag, word); this.updateLengthHint(record, slot, tag !== ValueTag.Nil); return -1;
		}
		const node = this.setHash(record, key, value, resolved, policy, extraHashSlots);
		if (node !== HASH_STORE_DECLINED && slot >= 0) this.updateLengthHint(record, slot, tag !== ValueTag.Nil);
		return node;
	}
	private setHash(record: number, key: Value, value: Value, resolved = TABLE_HASH_UNPROBED,
		policy = LuaAllocationMode.Direct, extraHashSlots = 0): number {
		const tag = valueTag(value), word = valuePayload(value);
		if (tag === ValueTag.Nil) { this.removeFromHash(record, key, resolved); return -1; }
		const hash = this.hashSize(record), words = this.hashAddress(record);
		const home = hashCanonicalTableKey(key) & (hash - 1);
		const memory = this.heap.memory;
		let index = resolved;
		if (index === TABLE_HASH_UNPROBED) {
			index = hash === 0 ? -1 : this.probeHash(key, home, words);
		}
		if (index >= 0) {
			const valueSlot = index + hash, prior = memory.readRamRecordByte(hashSlotTag(words, hash, valueSlot));
			if (prior !== ValueTag.Nil) {
				this.overwriteNode(record, (words & RAM_RECORD_WORD_MASK) + (index << HASH_NODE_SHIFT), value);
				return index;
			}
		}
		if (hash !== 0) {
			if (index >= 0) {
				this.writeHashSlot(words, hash, index + hash, tag, word);
			} else index = this.insertHashWithoutGrowth(record, home, key, value, hash, words, false);
			if (index >= 0) {
				if (key === this.newIndexKey) memory.writeRamRecordByte(record + TableHeader.NewIndexAbsent, 0);
				this.heap.writeTableAssignment(record, tag, word, key);
				return index;
			}
		}
		index = this.insertHashWithAdmission(record, key, value, policy, extraHashSlots);
		if (index === HASH_STORE_DECLINED) return index;
		if (key === this.newIndexKey) memory.writeRamRecordByte(record + TableHeader.NewIndexAbsent, 0);
		// resize() invalidates an outstanding scan; relocated old edges keep their marks.
		this.heap.writeTableAssignment(record, tag, word, key);
		return index;
	}
	public store(record: number, keyTag: ValueTag, keyWord: number, tag: ValueTag, word: number): void {
		this.set(record, valueFromTag(keyTag, keyWord), valueFromTag(tag, word));
	}
	public setStringKey(record: number, key: StringId, value: Value): void { this.setHash(record, valueString(key), value); }
	public storeStringKey(record: number, key: StringId, tag: ValueTag, word: number,
		resolved = TABLE_HASH_UNPROBED, extraHashSlots = 0): number {
		return this.setHash(record, valueString(key), valueFromTag(tag, word), resolved, LuaAllocationMode.Direct, extraHashSlots);
	}
	private findFreeIndex(record: number, hash: number, words: number): number {
		const memory = this.heap.memory;
		for (let index = this.hashFree(record); index >= 0; --index) {
			if (memory.readRamRecordByte(hashSlotTag(words, hash, index)) === ValueTag.Nil) return index;
		}
		return -1;
	}
	private insertHashWithoutGrowth(record: number, main: number, key: Value, value: Value, hash: number, words: number,
		rebuilding: boolean): number {
		const memory = this.heap.memory;
		const keySlot = main, valueSlot = keySlot + hash;
		const tag = valueTag(key), word = valuePayload(key), nextTag = valueTag(value), nextWord = valuePayload(value);
		if (memory.readRamRecordByte(hashSlotTag(words, hash, valueSlot)) === ValueTag.Nil) {
			this.writeHashSlot(words, hash, keySlot, tag, word); this.writeHashSlot(words, hash, valueSlot, nextTag, nextWord); return main;
		}
		const free = this.findFreeIndex(record, hash, words);
		this.writeHeader(record, TableHeader.Free, free < 0 ? -1 : free - 1);
		if (free < 0) return -1;
		const keyTag = memory.readRamRecordByte(hashSlotTag(words, hash, keySlot));
		const mainWord = memory.readRamRecordWord(hashSlotWord(words, hash, keySlot));
		const freeKey = free, freeValue = freeKey + hash;
		const occupiedMain = hashCanonicalTableKey(valueFromTag(keyTag, mainWord)) & (hash - 1);
		if (occupiedMain !== main) {
			if (!rebuilding) this.heap.tableEntriesMoved(record);
			this.writeHashSlot(words, hash, freeKey, keyTag, mainWord);
			this.writeHashSlot(words, hash, freeValue, memory.readRamRecordByte(hashSlotTag(words, hash, valueSlot)), memory.readRamRecordWord(hashSlotWord(words, hash, valueSlot)));
			this.setHashNext(words, free, this.hashNext(words, main));
			let previous = occupiedMain;
			for (let remaining = hash; remaining !== 0; --remaining) {
				const next = this.hashNext(words, previous);
				if (next === main || next < 0) break;
				previous = next;
			}
			this.setHashNext(words, previous, free);
			this.writeHashSlot(words, hash, keySlot, tag, word); this.writeHashSlot(words, hash, valueSlot, nextTag, nextWord);
			this.setHashNext(words, main, TABLE_HASH_NEXT_END); return main;
		}
		this.writeHashSlot(words, hash, freeKey, tag, word); this.writeHashSlot(words, hash, freeValue, nextTag, nextWord);
		this.setHashNext(words, free, this.hashNext(words, main));
		this.setHashNext(words, main, free); return free;
	}
	// The resize supplies the destination layout and already cleared its scan cursor.
	private reinsertMapping(record: number, key: Value, value: Value, base: number, array: number, hash: number, words: number): number {
		if (valueTag(key) === ValueTag.Integer) {
			const slot = asInteger(key) - 1;
			if (slot >= 0 && slot < array) {
				this.writeSlot(base, base + array * 4, slot, valueTag(value), valuePayload(value));
				return -1;
			}
		}
		const home = hashCanonicalTableKey(key) & (hash - 1);
		return this.insertHashWithoutGrowth(record, home, key, value, hash, words, true);
	}
	private markHashNodeDead(record: number, node: number, key: Value): void {
		// Only the value tag retires the mapping. next can still use the key.
		const memory = this.heap.memory;
		memory.writeRamRecordByte(node + HASH_NODE_VALUE_TAG, ValueTag.Nil);
		if (key === this.newIndexKey) memory.writeRamRecordByte(record + TableHeader.NewIndexAbsent, 1);
	}
	private removeFromHash(record: number, key: Value, resolved: number): void {
		const index = resolved === TABLE_HASH_UNPROBED ? this.findNodeIndex(record, key) : resolved;
		if (index < 0) return;
		const node = this.hashAddress(record) + (index << HASH_NODE_SHIFT);
		if (this.heap.memory.readRamRecordByte(node + HASH_NODE_VALUE_TAG) !== ValueTag.Nil)
			this.markHashNodeDead(record, node, key);
	}
	// Same power-of-two census as lj_tab.c:rehashtab, with key 1 at slot 0.
	private planRehash(record: number, key: Value): void {
		const plan = this.resizePlan, added = this.getArrayIndex(key);
		const array = this.arrayCapacity(record), hash = this.hashSize(record);
		if (!array && !hash) {
			plan.array = +(added === 0);
			plan.hashEntries = +(added !== 0);
			plan.pureArrayGrowth = added === 0;
			return;
		}
		const ram = this.heap.memory.ramData(), tags = (this.arrayAddress(record) & RAM_RECORD_WORD_MASK) + array * 4;
		const bins = TableRecords.rehashIntegerCounts;
		bins.fill(0);
		let integers = 0;
		for (let start = 0, bin = 0; start < array; ++bin) {
			const end = Math.min(array, 2 ** bin);
			let live = 0;
			for (let i = start; i < end; ++i) live += +(ram[tags + i] !== ValueTag.Nil);
			bins[bin] = live; integers += live;
			start = end;
		}
		const arrayLive = integers;
		let total = arrayLive + 1;
		const words = this.hashAddress(record) & RAM_RECORD_WORD_MASK;
		for (let i = 0; i < hash; ++i) {
			const node = words + (i << HASH_NODE_SHIFT);
			if (ram[node + HASH_NODE_VALUE_TAG] === ValueTag.Nil) continue;
			++total;
			if (ram[node + HASH_NODE_KEY_TAG] !== ValueTag.Integer) continue;
			const slot = (readLE32(ram, node + HASH_NODE_KEY_WORD) | 0) - 1;
			if (slot < 0) continue;
			++bins[32 - Math.clz32(slot)]; ++integers;
		}
		if (added >= 0) { ++bins[32 - Math.clz32(added)]; ++integers; }
		let size = 0, kept = 0;
		for (let bin = 0, sum = 0, power = 1; sum < integers && 2 * integers > power; ++bin, power *= 2) {
			sum += bins[bin];
			if (2 * sum > power) { size = power; kept = sum; }
		}
		plan.array = size; plan.hashEntries = total - kept;
		plan.pureArrayGrowth = size > array && added >= 0 && added < size && kept === arrayLive + 1;
	}
	private insertHashWithAdmission(record: number, key: Value, value: Value, policy: LuaAllocationMode, extraHashSlots: number): number {
		const budget = this.heap.budget, owner = valueTable(record), plan = this.resizePlan;
		const array = this.arrayCapacity(record), hash = this.hashSize(record);
		const previous = TableRecords.allocationCharge(array, hash);
		let recovery = LuaAllocationRecovery.CurrentOrFresh;
		for (;;) {
			this.planRehash(record, key);
			const minimum = TableRecords.hashCapacity(plan.hashEntries);
			let capacity = extraHashSlots ? TableRecords.hashCapacity(plan.hashEntries + extraHashSlots) : minimum;
			for (;;) {
				const keepHash = plan.pureArrayGrowth && capacity === hash;
				const requested = TableRecords.allocationCharge(plan.array, capacity);
				const admitted = requested <= previous || (policy === LuaAllocationMode.Retry || recovery !== LuaAllocationRecovery.CurrentOrFresh
					? budget.usedBytes() + requested - previous <= budget.capacity()
					: budget.prepareAllocation(requested - previous, owner, key, value));
				if (admitted) {
					const bytes = TableRecords.storageBytes(plan.array > array ? plan.array : 0, keepHash ? 0 : capacity);
					if (policy !== LuaAllocationMode.Retry && gcPacedPhase(this.heap.phase())) this.heap.assistBeforeReservation(bytes, owner, key, value);
					const slot = this.resize(record, plan.array, capacity, keepHash, key, value, previous, requested);
					if (slot !== HASH_STORE_DECLINED) return slot;
				}
				if (capacity === minimum) break;
				capacity = minimum;
			}
			extraHashSlots = 0;
			if (policy !== LuaAllocationMode.Direct) return HASH_STORE_DECLINED;
			recovery = this.heap.recoverAllocation(recovery, owner, key, value);
			// Weak clearing can make the existing reservation fit.
			if (hash !== 0) {
				const words = this.hashAddress(record);
				const home = hashCanonicalTableKey(key) & (hash - 1);
				const slot = this.insertHashWithoutGrowth(record, home, key, value, hash, words, false);
				if (slot >= 0) return slot;
			}
		}
	}
	private resize(record: number, array: number, hash: number, keepHash: boolean, key: Value, value: Value, previous: number, requested: number): number {
		const oldArray = this.arrayCapacity(record), oldHash = this.hashSize(record);
		const oldWords = this.hashAddress(record);
		const memory = this.heap.memory, arena = this.heap.arena;
		const storage = keepHash ? oldWords : hash ? arena.allocate(TableRecords.hashStorageBytes(hash), true) : 0;
		if (hash && !storage) return HASH_STORE_DECLINED;
		const oldBase = this.arrayAddress(record);
		let base = oldBase;
		if (array > oldArray) {
			base = oldBase ? arena.resizeBacking(oldBase, array * 5) : arena.allocate(array * 5, true);
			if (!base) {
				if (storage && !keepHash) arena.free(storage);
				return HASH_STORE_DECLINED;
			}
		}
		this.heap.tableEntriesMoved(record);
		this.writeHeader(record, TableHeader.Array, array);
		if (!keepHash) this.bindHash(record, hash, storage);
		this.writeHeader(record, TableHeader.ArrayStorage, base);
		if (!keepHash) this.initializeHash(storage, hash);
		const offset = base & RAM_RECORD_WORD_MASK;
		if (array < oldArray) {
			for (let i = array; i < oldArray; ++i) {
				const tag = memory.readRamRecordByte(base + oldArray * 4 + i);
				if (tag !== ValueTag.Nil) this.reinsertMapping(record, valueInteger(i + 1),
					valueFromTag(tag, memory.readRamRecordWord(base + 4 * i)), base, array, hash, storage);
			}
		}
		if (array !== oldArray) {
			const keep = Math.min(array, oldArray);
			memory.ramData().copyWithin(offset + array * 4, offset + oldArray * 4, offset + oldArray * 4 + keep);
			if (array) {
				this.initializeArray(base, array, keep);
				if (array < oldArray) arena.shrinkBacking(base, array * 5);
			} else {
				arena.free(base);
				this.writeHeader(record, TableHeader.ArrayStorage, 0);
			}
		}
		for (let i = 0, n = keepHash ? 0 : oldHash; i < n; ++i) {
			const vt = memory.readRamRecordByte(hashSlotTag(oldWords, oldHash, i + oldHash));
			if (vt !== ValueTag.Nil) this.reinsertMapping(record,
				valueFromTag(memory.readRamRecordByte(hashSlotTag(oldWords, oldHash, i)), memory.readRamRecordWord(hashSlotWord(oldWords, oldHash, i))),
				valueFromTag(vt, memory.readRamRecordWord(hashSlotWord(oldWords, oldHash, i + oldHash))), base, array, hash, storage);
		}
		const slot = isNil(key) ? -1 : this.reinsertMapping(record, key, value, base, array, hash, storage);
		this.heap.budget.replaceRecord(keepHash ? 0 : oldWords, previous, requested);
		return slot;
	}
	// Borrowed until the next bulk table access. The admitted capacity locates the tag plane.
	public values(record: number, capacity: number): ValueSlots {
		this.bulkArray.bindRam(this.heap.memory, this.arrayAddress(record) & RAM_RECORD_WORD_MASK, capacity);
		return this.bulkArray;
	}
	public writableArray(record: number, end: number): ValueSlots {
		const capacity = this.arrayCapacity(record);
		if (end > capacity) {
			const hash = this.hashSize(record), previous = TableRecords.allocationCharge(capacity, hash);
			const requested = TableRecords.allocationCharge(end, hash), owner = valueTable(record);
			let recovery = this.heap.budget.admit(requested - previous, owner);
			if (gcPacedPhase(this.heap.phase())) this.heap.assistBeforeReservation(TableRecords.storageBytes(end, hash), owner);
			while (this.resize(record, end, hash, hash === 0, valueNil(), valueNil(), previous, requested) === HASH_STORE_DECLINED)
				recovery = this.heap.recoverAllocation(recovery, owner);
		}
		this.heap.writeBarrier(record, GC_RECORD_LINK);
		return this.values(record, Math.max(end, capacity));
	}
	private updateLengthHint(record: number, slot: number, present: boolean): void {
		const hint = this.lengthHint(record);
		if (present ? slot === hint : slot + 1 === hint) this.writeHeader(record, TableHeader.Length, present ? hint + 1 : hint - 1);
	}
	private hasIntegerKey(record: number, key: number): boolean {
		if (key <= this.arrayCapacity(record)) return !isNil(this.arrayValue(record, key - 1));
		const index = this.findNodeIndex(record, valueInteger(key));
		return index >= 0 && this.tagAt(record, this.hashValueSlot(record, index)) !== ValueTag.Nil;
	}
	public length(record: number): number {
		let low = this.lengthHint(record), high: number;
		if (low === this.arrayCapacity(record) && this.hashSize(record) === 0) {
			if (low === 0 || this.heap.memory.readRamRecordByte(this.arrayAddress(record) + low * 4 + low - 1) !== ValueTag.Nil) return low;
		}
		if (low !== 0 && !this.hasIntegerKey(record, low)) { high = low; low = 0; }
		else if (low === TABLE_MAX_ARRAY_INDEX) return low;
		else {
			if (!this.hasIntegerKey(record, low + 1)) return low;
			++low;
			high = Math.min(low * 2, TABLE_MAX_ARRAY_INDEX);
			while (low !== TABLE_MAX_ARRAY_INDEX && this.hasIntegerKey(record, high)) {
				low = high;
				high = Math.min(low * 2, TABLE_MAX_ARRAY_INDEX);
			}
		}
		while (high - low > 1) {
			const middle = low + ((high - low) >>> 1);
			if (this.hasIntegerKey(record, middle)) low = middle; else high = middle;
		}
		this.writeHeader(record, TableHeader.Length, low);
		return low;
	}
	public clear(record: number): void {
		this.heap.tableEntriesMoved(record);
		this.writeHeader(record, TableHeader.Length, 0);
		this.heap.memory.writeRamRecordByte(record + TableHeader.NewIndexAbsent, 1);
		this.freeStorage(record);
		this.bindHash(record, 0, 0);
		this.writeHeader(record, TableHeader.Array, 0);
		this.writeHeader(record, TableHeader.ArrayStorage, 0);

	}
	public storedSlotCount(record: number): number { return this.arrayCapacity(record) + this.hashSize(record); }
	public loadStoredEntry(record: number, slot: number, target: ValueWriteTarget, destination: number): boolean {
		const memory = this.heap.memory, array = this.arrayCapacity(record);
		if (slot < array) {
			const words = this.arrayAddress(record), tag = memory.readRamRecordByte(words + array * 4 + slot);
			if (tag === ValueTag.Nil) return false;
			target.setEncoded(destination, ValueTag.Integer, slot + 1);
			target.setEncoded(destination + 1, tag, memory.readRamRecordWord(words + slot * 4)); return true;
		}
		const key = slot - array, hash = this.hashSize(record), value = key + hash;
		const words = this.hashAddress(record);
		const tag = memory.readRamRecordByte(hashSlotTag(words, hash, value));
		if (tag === ValueTag.Nil) return false;
		const keyTag = memory.readRamRecordByte(hashSlotTag(words, hash, key));
		target.setEncoded(destination, keyTag, memory.readRamRecordWord(hashSlotWord(words, hash, key)));
		target.setEncoded(destination + 1, tag, memory.readRamRecordWord(hashSlotWord(words, hash, value))); return true;
	}
	public scanSlots(record: number): number { return this.arrayCapacity(record) + 2 * this.hashSize(record); }
	public forEachStoredEntry(record: number, visitor: StoredEntryVisitor, first = 0, last = 0x7fffffff): void {
		const memory = this.heap.memory;
		const array = this.arrayCapacity(record), hash = this.hashSize(record), words = this.hashAddress(record);
		const end = Math.min(array + hash, last);
		const base = this.arrayAddress(record), arrayTags = base + array * 4;
		const arrayEnd = Math.min(array, last);
		for (let slot = first; slot < arrayEnd; ++slot) {
			const tag = memory.readRamRecordByte(arrayTags + slot);
			if (tag !== ValueTag.Nil) visitor(valueInteger(slot + 1), valueFromTag(tag, memory.readRamRecordWord(base + slot * 4)));
		}
		for (let key = Math.max(first - array, 0); key < end - array; ++key) {
			const value = key + hash;
			const valueTag = memory.readRamRecordByte(hashSlotTag(words, hash, value));
			if (valueTag === ValueTag.Nil) continue;
			const keyTag = memory.readRamRecordByte(hashSlotTag(words, hash, key));
			visitor(valueFromTag(keyTag, memory.readRamRecordWord(hashSlotWord(words, hash, key))),
				valueFromTag(valueTag, memory.readRamRecordWord(hashSlotWord(words, hash, value))));
		}
	}
	public clearWeakEntries(record: number, first: number, end: number): void {
		const memory = this.heap.memory;
		const array = this.arrayCapacity(record), hash = this.hashSize(record);
		const base = this.arrayAddress(record), arrayTags = base + array * 4;
		for (let slot = first; slot < Math.min(array, end); ++slot) {
			const tag = memory.readRamRecordByte(arrayTags + slot);
			if (tag === ValueTag.Nil) continue;
			const word = memory.readRamRecordWord(base + slot * 4);
			if (this.heap.mayClear(valueFromTag(tag, word))) memory.writeRamRecordByte(arrayTags + slot, ValueTag.Nil);
		}
		const words = this.hashAddress(record);
		for (let i = Math.max(first - array, 0); i < Math.min(hash, end - array); ++i) {
			const node = words + (i << HASH_NODE_SHIFT);
			const tag = memory.readRamRecordByte(node + HASH_NODE_VALUE_TAG);
			if (tag === ValueTag.Nil) continue;
			const key = valueFromTag(memory.readRamRecordByte(node + HASH_NODE_KEY_TAG), memory.readRamRecordWord(node + HASH_NODE_KEY_WORD));
			if (this.heap.mayClear(key) || this.heap.mayClear(valueFromTag(tag, memory.readRamRecordWord(node + HASH_NODE_VALUE_WORD))))
				this.markHashNodeDead(record, node, key);
		}
	}
	public next(record: number, rawAfter: Value, target: ValueWriteTarget, destination: number): void {
		const after = canonicalTableKey(rawAfter);
		const arraySize = this.arrayCapacity(record);
		let position = 0;
		if (!isNil(after)) {
			const array = this.getArrayIndex(after);
			if (array >= 0 && array < arraySize) position = array + 1;
			else {
				const index = this.findNodeIndex(record, after);
				if (index < 0) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_NEXT_KEY);
				position = arraySize + index + 1;
			}
		}
		this.nextStoredEntry(record, position, target, destination, true);
	}
	public nextStoredEntry(record: number, position: number, target: ValueWriteTarget, destination: number, wantsValue: boolean): number {
		const memory = this.heap.memory, arraySize = this.arrayCapacity(record);
		const arrayWords = this.arrayAddress(record), arrayTags = arrayWords + arraySize * 4;
		for (; position < arraySize; ++position) {
			const tag = memory.readRamRecordByte(arrayTags + position);
			if (tag === ValueTag.Nil) continue;
			target.setInteger(destination, position + 1);
			if (wantsValue) target.setEncoded(destination + 1, tag, memory.readRamRecordWord(arrayWords + position * 4));
			return position + 1;
		}
		const hash = this.hashSize(record), words = this.hashAddress(record);
		for (let key = position - arraySize; key < hash; ++key) {
			const value = key + hash, tag = memory.readRamRecordByte(hashSlotTag(words, hash, value));
			if (tag === ValueTag.Nil) continue;
			const keyTag = memory.readRamRecordByte(hashSlotTag(words, hash, key));
			target.setEncoded(destination, keyTag, memory.readRamRecordWord(hashSlotWord(words, hash, key)));
			if (wantsValue) target.setEncoded(destination + 1, tag, memory.readRamRecordWord(hashSlotWord(words, hash, value)));
			return arraySize + key + 1;
		}
		target.setNil(destination);
		return 0;
	}
	public getTrackedHeapBytes(record: number): number {
		const storage = this.hashAddress(record), array = this.arrayAddress(record);
		return (array ? this.heap.arena.allocationBytes(array) : 0) + this.heap.arena.allocationBytes(record - GC_OBJECT_PREFIX)
			+ (storage !== 0 ? this.heap.arena.allocationBytes(storage) : 0);
	}
}
