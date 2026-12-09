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
	VALUE_BYTES, VALUE_TAG_OFFSET, ValueTag, asInteger, canonicalTableKey, isNil, hashCanonicalTableKey, valueFromTag, valueInteger,
	valueIsNaN, valueNil, valuePayload, valueString, valueTable, valueTag, type Value,
} from './value';
import type { ValueSlots, ValueWriteTarget } from './value_slots';

const TABLE_HASH_NEXT_END = -1;
const TABLE_MAX_ARRAY_INDEX = 0x7fffffff;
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
	Kind = 0, NewIndexAbsent = 2, Gray = 4, Metatable = 8, HashStorage = 12, Array = 16, Hash = 20, ArrayStorage = 24, Free = 28,
}
// lj_obj.h:Node. A slot returned by newKey has the same layout in either vector.
export const HASH_NODE_VALUE_WORD = 0, HASH_NODE_VALUE_TAG = VALUE_TAG_OFFSET;
export const HASH_NODE_KEY_WORD = VALUE_BYTES, HASH_NODE_KEY_TAG = VALUE_BYTES + VALUE_TAG_OFFSET;
export const HASH_NODE_LINK = 2 * VALUE_BYTES, HASH_NODE_BYTES = 24;

// A constructor template (lj_bcread.c bcread_ktab), rebuilt when its image is
// activated: node positions follow the string identities resolved then. TDUP
// copies both parts into a new table (lj_tab_dup). Image-owned and immutable
// once finished, like the prepared code. Both parts are words in the RAM
// layout of a table's storage.
export type TableTemplate = {
	readonly array: Uint32Array;
	readonly nodes: Uint32Array;
	readonly arraySize: number;
	readonly hashSize: number;
	free: number;
	newIndexAbsent: number;
};
const VALUE_WORDS = VALUE_BYTES >>> 2, NODE_WORDS = HASH_NODE_BYTES >>> 2;
const NODE_VALUE_TAG = HASH_NODE_VALUE_TAG >>> 2, NODE_KEY_WORD = HASH_NODE_KEY_WORD >>> 2;
const NODE_KEY_TAG = HASH_NODE_KEY_TAG >>> 2, NODE_LINK = HASH_NODE_LINK >>> 2;
// No constant is a table: the marker cannot be a template value.
const TEMPLATE_NIL_MARKER = valueTable(0);

export class TableRecords {
	public readonly lookup: TableLookupResult = {
		value: valueNil(), slot: -1, status: TableLookupStatus.Resolved, receiver: 0,
	};
	private readonly resizePlan = { array: 0, hashEntries: 0, pureArrayGrowth: false };
	private static readonly rehashIntegerCounts = new Uint32Array(32);
	static readonly HEADER_BYTES = 32;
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
		this.writeHeader(record, TableHeader.Free, hash - 1);
		this.initializeArray(this.arrayAddress(record), array, 0);
		this.initializeHash(this.hashAddress(record), hash);
	}
	// lj_tab_dup: the new table takes a template's parts and absence byte. The
	// parts are image constants and the table is white: no barrier.
	public initializeFromTemplate(record: number, source: TableTemplate): void {
		const memory = this.heap.memory;
		const kind = ValueTag.Table | (this.heap.white() << 8) | (source.newIndexAbsent << (8 * TableHeader.NewIndexAbsent));
		memory.writeRamRecordPair(record + TableHeader.Kind, kind, 0);
		this.writeHeader(record, TableHeader.Metatable, 0);
		memory.writeRamRecordPair(record + TableHeader.Array, source.arraySize, source.hashSize);
		this.writeHeader(record, TableHeader.Free, source.free);
		this.copyIntoStorage(this.arrayAddress(record), source.array);
		this.copyIntoStorage(this.hashAddress(record), source.nodes);
	}
	private copyIntoStorage(address: number, source: Uint32Array): void {
		if (!source.length) return;
		const target = address & RAM_RECORD_WORD_MASK, memory = this.heap.memory;
		memory.ramWords.set(source, target >>> 2);
		memory.invalidateRamWrite(target, source.length << 2);
	}
	// Presized for every keyed field: no mapping grows it.
	public static createTemplate(arraySize: number, hashSize: number): TableTemplate {
		const nodes = new Uint32Array(hashSize * NODE_WORDS);
		for (let link = NODE_LINK; link < nodes.length; link += NODE_WORDS) nodes[link] = TABLE_HASH_NEXT_END >>> 0;
		return { array: new Uint32Array(arraySize * VALUE_WORDS), nodes, arraySize, hashSize, free: hashSize - 1, newIndexAbsent: 1 };
	}
	// lj_bcread.c bcread_ktab: lj_tab_set into a template's presized parts. A
	// string key with a nil value keeps its node (lj_parse.c expr_table marks it
	// with the template itself): the marker holds the main slot that a nil value
	// would free for the next insertion until finishTemplate. Other keys with a
	// nil value are dead nodes, as in LuaJIT.
	public static setTemplateEntry(template: TableTemplate, key: Value, value: Value): void {
		if (valueTag(key) === ValueTag.Integer && (asInteger(key) - 1 >>> 0) < template.arraySize) {
			const slot = (asInteger(key) - 1) * VALUE_WORDS;
			template.array[slot] = valuePayload(value);
			template.array[slot + 1] = valueTag(value);
			return;
		}
		if (isNil(value) && valueTag(key) === ValueTag.String) value = TEMPLATE_NIL_MARKER;
		const nodes = template.nodes, home = hashCanonicalTableKey(key) & (template.hashSize - 1);
		let slot = home;
		do {
			const n = slot * NODE_WORDS;
			if (nodes[n + NODE_KEY_TAG] === valueTag(key) && nodes[n + NODE_KEY_WORD] === valuePayload(key)) break;
			slot = nodes[n + NODE_LINK] | 0;
		} while (slot >= 0);
		if (slot < 0) slot = TableRecords.insertTemplateKey(template, home, key);
		nodes[slot * NODE_WORDS] = valuePayload(value);
		nodes[slot * NODE_WORDS + NODE_VALUE_TAG] = valueTag(value);
	}
	// insertHashWithoutGrowth while rebuilding (table.cpp insertAbsentHashKey),
	// on the template's own words.
	private static insertTemplateKey(template: TableTemplate, main: number, key: Value): number {
		const nodes = template.nodes, mask = template.hashSize - 1, head = main * NODE_WORDS;
		const next = (slot: number) => nodes[slot * NODE_WORDS + NODE_LINK] | 0;
		const setNext = (slot: number, link: number) => { nodes[slot * NODE_WORDS + NODE_LINK] = link >>> 0; };
		const live = (slot: number) => nodes[slot * NODE_WORDS + NODE_VALUE_TAG] !== ValueTag.Nil;
		const home = (slot: number) => hashCanonicalTableKey(valueFromTag(nodes[slot * NODE_WORDS + NODE_KEY_TAG], nodes[slot * NODE_WORDS + NODE_KEY_WORD])) & mask;
		const writeKey = (slot: number) => {
			nodes[slot * NODE_WORDS + NODE_KEY_WORD] = valuePayload(key);
			nodes[slot * NODE_WORDS + NODE_KEY_TAG] = valueTag(key);
		};
		if (!live(main)) { writeKey(main); return main; }
		let free = template.free;
		while (free >= 0 && nodes[free * NODE_WORDS + NODE_KEY_TAG] !== ValueTag.Nil) --free;
		template.free = free - (free >= 0 ? 1 : 0);
		const occupied = home(main);
		if (occupied === main) {
			writeKey(free);
			setNext(free, next(main));
			setNext(main, free);
			return free;
		}
		nodes.copyWithin(free * NODE_WORDS, head, head + NODE_LINK);
		setNext(free, next(main));
		let prev = occupied;
		while (next(prev) !== main) prev = next(prev);
		setNext(prev, free);
		setNext(main, TABLE_HASH_NEXT_END);
		nodes[head] = 0; nodes[head + NODE_VALUE_TAG] = ValueTag.Nil;
		let anchor = free;
		for (let n; (n = next(anchor)) >= 0; anchor = n) {
			if (!live(n) || home(n) !== main) continue;
			setNext(anchor, next(n));
			setNext(n, next(main));
			setNext(main, n);
			while ((n = next(anchor)) >= 0) {
				if (live(n)) {
					const h = home(n);
					if (h !== anchor && h !== n) {
						setNext(anchor, next(n));
						setNext(n, next(h));
						setNext(h, n);
						continue;
					}
				}
				anchor = n;
			}
			break;
		}
		writeKey(main);
		return main;
	}
	// The node of a template's String key, or -1: a copy keeps the same node.
	public static templateStringNode(template: TableTemplate, key: StringId): number {
		if (!template.hashSize) return -1;
		const nodes = template.nodes;
		let slot = hashCanonicalTableKey(valueString(key)) & (template.hashSize - 1);
		do {
			const n = slot * NODE_WORDS;
			if (nodes[n + NODE_KEY_TAG] === ValueTag.String && nodes[n + NODE_KEY_WORD] === key) return slot;
			slot = nodes[n + NODE_LINK] | 0;
		} while (slot >= 0);
		return -1;
	}
	// BMSX nodes keep their key with a nil value (markHashNodeDead), so the nil
	// is stored once here instead of replacing a marker on every copy (lj_tab_dup).
	public static finishTemplate(template: TableTemplate, newIndexKey: Value): void {
		const nodes = template.nodes;
		for (let n = 0; n < nodes.length; n += NODE_WORDS) {
			const tag = nodes[n + NODE_VALUE_TAG];
			if (tag === ValueTag.Table) { nodes[n] = 0; nodes[n + NODE_VALUE_TAG] = ValueTag.Nil; }
			else if (tag !== ValueTag.Nil && valueFromTag(nodes[n + NODE_KEY_TAG], nodes[n + NODE_KEY_WORD]) === newIndexKey) template.newIndexAbsent = 0;
		}
	}
	public copyOwn(source: number): number {
		const array = this.arrayCapacity(source), hash = this.hashSize(source);
		const copy = this.heap.budget.allocateRecord(TableRecords.HEADER_BYTES, true, array * VALUE_BYTES, TableHeader.ArrayStorage,
			valueTable(source), valueNil(), valueNil(), TableRecords.HEADER_BYTES + TableRecords.storageBytes(array, hash), LuaAllocationMode.Direct,
			TableRecords.hashStorageBytes(hash), TableHeader.HashStorage);
		// The rooted source keeps its layout, but admission can clear weak entries.
		const memory = this.heap.memory;
		const absence = memory.readRamRecordByte(source + TableHeader.NewIndexAbsent);
		const kind = ValueTag.Table | (this.heap.white() << 8) | (absence << (8 * TableHeader.NewIndexAbsent));
		memory.writeRamRecordPair(copy + TableHeader.Kind, kind, 0);
		this.writeHeader(copy, TableHeader.Metatable, 0);
		memory.writeRamRecordPair(copy + TableHeader.Array, array, hash);
		this.writeHeader(copy, TableHeader.Free, this.readHeader(source, TableHeader.Free));
		this.copyStorage(this.arrayAddress(copy), this.arrayAddress(source), array * VALUE_BYTES);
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
	// Node count for a requested number of hash entries: lj_tab.h hsize2hbits.
	// LuaJIT never creates a one-node hash part (hsize2hbits(1) is one bit, two
	// nodes), for the parser's TNEW hint and for rehashtab growth alike, so
	// `{}` then `t.a = ...; t.b = ...` grows 0 -> 2 -> 4 and the second field
	// never rehashes. A one-node minimum costs a full resize per table that
	// gets a second hash key. Mirrors TableRecord::hashCapacity (table.cpp);
	// keep this the only place that rounds a hash size.
	public static hashCapacity(size: number): number { return size > 0 ? Math.max(2, nextPowerOfTwo(size)) : 0; }
	public static hashStorageBytes(count: number): number { return count * HASH_NODE_BYTES; }
	private hashNext(nodes: number, node: number): number {
		return this.heap.memory.readRamRecordWord(nodes + (node * HASH_NODE_BYTES) + HASH_NODE_LINK) | 0;
	}
	private setHashNext(nodes: number, node: number, next: number): void {
		this.heap.memory.writeRamRecordWord(nodes + (node * HASH_NODE_BYTES) + HASH_NODE_LINK, next >>> 0);
	}
	public static storageBytes(array: number, hash: number): number { return VALUE_BYTES * array + TableRecords.hashStorageBytes(hash); }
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
	private hashFree(record: number): number { return this.readHeader(record, TableHeader.Free) | 0; }
	public arrayAddress(record: number): number { return this.readHeader(record, TableHeader.ArrayStorage); }
	public hashAddress(record: number): number { return this.readHeader(record, TableHeader.HashStorage); }
	private bindHash(record: number, hash: number, address: number): void {
		this.writeHeader(record, TableHeader.HashStorage, address);
		this.writeHeader(record, TableHeader.Hash, hash);
		this.writeHeader(record, TableHeader.Free, hash - 1);
	}
	private initializeArray(address: number, capacity: number, retained: number): void {
		if (capacity === retained) return;
		const memory = this.heap.memory, start = (address & RAM_RECORD_WORD_MASK) + retained * VALUE_BYTES;
		const bytes = (capacity - retained) * VALUE_BYTES;
		memory.ramData().fill(0, start, start + bytes);
		memory.invalidateRamWrite(start, bytes);
	}
	private initializeHash(address: number, count: number): void {
		if (!count) return;
		const memory = this.heap.memory, ram = memory.ramData(), base = address & RAM_RECORD_WORD_MASK;
		const bytes = TableRecords.hashStorageBytes(count);
		ram.fill(0, base, base + bytes);
		for (let node = base; node < base + bytes; node += HASH_NODE_BYTES) {
			writeLE32(ram, node + HASH_NODE_LINK, TABLE_HASH_NEXT_END);
		}
		memory.invalidateRamWrite(base, bytes);
	}
	private freeStorage(record: number): void {
		const array = this.arrayAddress(record), hash = this.hashAddress(record);
		if (array) this.heap.budget.releaseRecord(array, this.arrayCapacity(record) * VALUE_BYTES);
		if (hash) this.heap.budget.releaseRecord(hash, TableRecords.hashStorageBytes(this.hashSize(record)));
	}
	public freeRecord(record: number): void {
		this.freeStorage(record);
		this.heap.budget.releaseObject(record, TableRecords.HEADER_BYTES);
	}
	public readValue(address: number): Value {
		const words = this.heap.memory.ramWords, i = (address & RAM_RECORD_WORD_MASK) >>> 2;
		return valueFromTag(words[i + 1], words[i]);
	}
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
			const n = base + (index * HASH_NODE_BYTES);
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
	// HREF/AREF result: a byte offset into private RAM, zero for no slot.
	public valueSlot(record: number, key: Value): number {
		if (valueTag(key) === ValueTag.Integer) {
			const slot = (asInteger(key) - 1) >>> 0;
			if (slot < this.arrayCapacity(record)) return (this.arrayAddress(record) & RAM_RECORD_WORD_MASK) + slot * VALUE_BYTES;
		}
		if (isNil(key) || valueIsNaN(key)) return 0;
		const hash = this.hashSize(record);
		if (!hash) return 0;
		const nodes = this.hashAddress(record) & RAM_RECORD_WORD_MASK;
		const index = this.probeHash(key, hashCanonicalTableKey(key) & (hash - 1), nodes);
		return index < 0 ? 0 : nodes + index * HASH_NODE_BYTES;
	}
	public getHash(record: number, key: Value): Value {
		const hash = this.hashSize(record);
		if (!hash) return valueNil();
		const words = this.hashAddress(record);
		const index = this.probeHash(key, hashCanonicalTableKey(key) & (hash - 1), words);
		if (index < 0) return valueNil();
		return this.readValue(words + index * HASH_NODE_BYTES);
	}
	// No new node, allocation, method call or frame publication on this path.
	public tryAssignIdentity(record: number, key: Value, value: Value): boolean {
		const index = this.findNodeIndex(record, key);
		if (index < 0) return isNil(value) && this.newIndexMetatable(record) === 0;
		const node = this.hashAddress(record) + (index * HASH_NODE_BYTES), memory = this.heap.memory;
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
		return this.readValue(this.arrayAddress(record) + slot * VALUE_BYTES);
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
		const tags = words + VALUE_TAG_OFFSET;
		const tag = memory.readRamRecordByte(tags + slot * VALUE_BYTES);
		if (tag === ValueTag.Nil && this.metatableAddress(record) !== 0) return false;
		target.setEncoded(destination, tag, memory.readRamRecordWord(words + slot * VALUE_BYTES)); return true;
	}
	public storeIntegerArrayKey(record: number, index: number, tag: ValueTag, word: number): boolean {
		const slot = this.integerArrayIndex(index), array = this.arrayCapacity(record);
		if (slot < 0 || slot >= array) return false;
		const words = this.arrayAddress(record), tags = words + VALUE_TAG_OFFSET;
		if (this.heap.memory.readRamRecordByte(tags + slot * VALUE_BYTES) === ValueTag.Nil) {
			const meta = this.newIndexMetatable(record);
			if (meta !== 0 && !isNil(this.getStringKey(meta, valuePayload(this.newIndexKey)))) return false;
		}
		this.heap.writeTableAssignment(record, tag, word);
		this.heap.memory.writeRamRecordPair(words + slot * VALUE_BYTES, word, tag);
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
		return slot < 0 ? 0 : nodes + (slot * HASH_NODE_BYTES);
	}
	public tryOverwriteString(record: number, key: StringId, value: Value, result: TableLookupResult): boolean {
		const hash = this.hashSize(record);
		if (!hash) { result.slot = -1; return false; }
		const nodes = this.hashAddress(record) & RAM_RECORD_WORD_MASK, string = valueString(key);
		const slot = this.probeHash(string, hashCanonicalTableKey(string) & (hash - 1), nodes);
		if (slot >= 0 && !isNil(value)) {
			const node = nodes + (slot * HASH_NODE_BYTES);
			if (this.heap.memory.ramData()[node + HASH_NODE_VALUE_TAG] !== ValueTag.Nil) {
				this.overwriteNode(record, node, value); return true;
			}
			if (this.newIndexMetatable(record) === 0) {
				this.reviveNode(record, node, string, value); return true;
			}
		}
		result.slot = slot; return false;
	}
	// The key becomes a live edge again: barrier both, as tryAssignIdentity does.
	private reviveNode(record: number, node: number, key: Value, value: Value): void {
		this.overwriteNode(record, node, value, key);
		if (key === this.newIndexKey) this.heap.memory.writeRamRecordByte(record + TableHeader.NewIndexAbsent, 0);
	}
	private overwriteNode(record: number, node: number, value: Value, insertedKey?: Value): void {
		const memory = this.heap.memory, tag = valueTag(value), word = valuePayload(value);
		this.heap.writeTableAssignment(record, tag, word, insertedKey);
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
			const address = words + (node * HASH_NODE_BYTES);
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
					present = slot >= 0 && this.heap.memory.readRamRecordByte(words + slot * HASH_NODE_BYTES + HASH_NODE_VALUE_TAG) !== ValueTag.Nil;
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
		this.setOwn(record, key, value, TABLE_HASH_UNPROBED, LuaAllocationMode.Direct);
	}
	public assignScheduled(record: number, key: Value, value: Value, slot = TABLE_HASH_UNPROBED): number {
		return this.setOwn(record, key, value, slot, LuaAllocationMode.Scheduled);
	}
	public resumeAssignment(record: number, key: Value, value: Value): boolean {
		return this.setOwn(record, key, value, TABLE_HASH_UNPROBED, LuaAllocationMode.Retry) !== HASH_STORE_DECLINED;
	}
	private setOwn(record: number, rawKey: Value, value: Value, resolved: number, policy: LuaAllocationMode): number {
		if (isNil(rawKey)) throw new LuaExecutionError(LUA_FAULT_REASON_INDEX_NIL);
		if (valueIsNaN(rawKey)) throw new LuaExecutionError(LUA_FAULT_REASON_INDEX_NAN);
		const key = canonicalTableKey(rawKey);
		const tag = valueTag(value);
		const slot = this.getArrayIndex(key), array = this.arrayCapacity(record);
		if (slot >= 0 && slot < array) {
			const word = valuePayload(value);
			this.heap.writeTableAssignment(record, tag, word);
			const words = this.arrayAddress(record);
			this.heap.memory.writeRamRecordPair(words + slot * VALUE_BYTES, word, tag); return -1;
		}
		return this.setHash(record, key, value, resolved, policy);
	}
	private setHash(record: number, key: Value, value: Value, resolved = TABLE_HASH_UNPROBED,
		policy = LuaAllocationMode.Direct): number {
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
			const slot = words + index * HASH_NODE_BYTES;
			if (memory.readRamRecordByte(slot + HASH_NODE_VALUE_TAG) === ValueTag.Nil) {
				if (key === this.newIndexKey) memory.writeRamRecordByte(record + TableHeader.NewIndexAbsent, 0);
				this.heap.writeBarrier(record, GC_RECORD_LINK);
			}
			this.overwriteNode(record, slot & RAM_RECORD_WORD_MASK, value);
			return index;
		}
		let slot = this.newKey(record, key, hash, words, home);
		if (!slot) {
			if (policy !== LuaAllocationMode.Direct) return HASH_STORE_DECLINED;
			let recovery = LuaAllocationRecovery.CurrentOrFresh;
			do {
				recovery = this.heap.recoverAllocation(recovery, valueTable(record), key, value);
				slot = this.newKey(record, key);
			} while (!slot);
		}
		memory.writeRamRecordPair(slot, word, tag);
		if (valueTag(key) === ValueTag.Integer && (asInteger(key) - 1 >>> 0) < this.arrayCapacity(record)) return -1;
		return (slot - (this.hashAddress(record) & RAM_RECORD_WORD_MASK)) / HASH_NODE_BYTES;
	}

	// lj_tab_newkey: no GC step between returning a TValue address and
	// HSTORE. Zero means that the backing really could not be reserved.
	public newKey(record: number, key: Value, hash = this.hashSize(record), words = this.hashAddress(record),
		home = hashCanonicalTableKey(key) & (hash - 1)): number {
		let node = hash ? this.insertHashWithoutGrowth(record, home, key, hash, words, false) : -1;
		if (node < 0) {
			node = this.growForNewKey(record, key);
			if (node === HASH_STORE_DECLINED) return 0;
		}
		if (key === this.newIndexKey) this.heap.memory.writeRamRecordByte(record + TableHeader.NewIndexAbsent, 0);
		this.heap.writeBarrier(record, GC_RECORD_LINK);
		return node < 0 ? (this.arrayAddress(record) & RAM_RECORD_WORD_MASK) + (asInteger(key) - 1) * VALUE_BYTES
			: (this.hashAddress(record) & RAM_RECORD_WORD_MASK) + node * HASH_NODE_BYTES;
	}

	public store(record: number, keyTag: ValueTag, keyWord: number, tag: ValueTag, word: number): void {
		this.set(record, valueFromTag(keyTag, keyWord), valueFromTag(tag, word));
	}
	public setStringKey(record: number, key: StringId, value: Value): void { this.setHash(record, valueString(key), value); }
	public storeStringKey(record: number, key: StringId, tag: ValueTag, word: number,
		resolved = TABLE_HASH_UNPROBED): number {
		return this.setHash(record, valueString(key), valueFromTag(tag, word), resolved, LuaAllocationMode.Direct);
	}
	private findFreeIndex(record: number, words: number): number {
		const memory = this.heap.memory;
		for (let index = this.hashFree(record); index >= 0; --index) {
			if (memory.readRamRecordByte(words + index * HASH_NODE_BYTES + HASH_NODE_KEY_TAG) === ValueTag.Nil) return index;
		}
		return -1;
	}
	private insertHashWithoutGrowth(record: number, main: number, key: Value, hash: number, nodes: number, rebuilding: boolean): number {
		const memory = this.heap.memory, head = nodes + main * HASH_NODE_BYTES;
		let slot = main;
		if (memory.readRamRecordByte(head + HASH_NODE_VALUE_TAG) !== ValueTag.Nil) {
			const free = this.findFreeIndex(record, nodes);
			this.writeHeader(record, TableHeader.Free, free < 0 ? -1 : free - 1);
			if (free < 0) return -1;
			const occupied = this.readValue(head + HASH_NODE_KEY_WORD);
			const home = hashCanonicalTableKey(occupied) & (hash - 1);
			if (home !== main) {
				if (!rebuilding) this.heap.tableEntriesMoved(record);
				const to = nodes + free * HASH_NODE_BYTES;
				this.copyStorage(to, head, HASH_NODE_BYTES);
				let prev = home;
				while (this.hashNext(nodes, prev) !== main) prev = this.hashNext(nodes, prev);
				this.setHashNext(nodes, prev, free);
				this.setHashNext(nodes, main, TABLE_HASH_NEXT_END);
				memory.writeRamRecordPair(head, 0, ValueTag.Nil);
				let anchor = free;
				for (let next; (next = this.hashNext(nodes, anchor)) >= 0; anchor = next) {
					const n = nodes + next * HASH_NODE_BYTES;
					if (memory.readRamRecordByte(n + HASH_NODE_VALUE_TAG) === ValueTag.Nil
						|| (hashCanonicalTableKey(this.readValue(n + HASH_NODE_KEY_WORD)) & (hash - 1)) !== main) continue;
					this.setHashNext(nodes, anchor, this.hashNext(nodes, next));
					this.setHashNext(nodes, next, this.hashNext(nodes, main));
					this.setHashNext(nodes, main, next);
					while ((next = this.hashNext(nodes, anchor)) >= 0) {
						const tail = nodes + next * HASH_NODE_BYTES;
						if (memory.readRamRecordByte(tail + HASH_NODE_VALUE_TAG) !== ValueTag.Nil) {
							const h = hashCanonicalTableKey(this.readValue(tail + HASH_NODE_KEY_WORD)) & (hash - 1);
							if (h !== anchor && h !== next) {
								this.setHashNext(nodes, anchor, this.hashNext(nodes, next));
								this.setHashNext(nodes, next, this.hashNext(nodes, h));
								this.setHashNext(nodes, h, next);
								continue;
							}
						}
						anchor = next;
					}
					break;
				}
			} else {
				this.setHashNext(nodes, free, this.hashNext(nodes, main));
				this.setHashNext(nodes, main, free);
				slot = free;
			}
		}
		memory.writeRamRecordPair(nodes + slot * HASH_NODE_BYTES + HASH_NODE_KEY_WORD, valuePayload(key), valueTag(key));
		return slot;
	}
	private reinsertMapping(record: number, key: Value, value: Value, base: number, array: number, hash: number, nodes: number): number {
		if (valueTag(key) === ValueTag.Integer && (asInteger(key) - 1 >>> 0) < array) {
			this.heap.memory.writeRamRecordPair(base + (asInteger(key) - 1) * VALUE_BYTES, valuePayload(value), valueTag(value));
			return -1;
		}
		const slot = this.insertHashWithoutGrowth(record, hashCanonicalTableKey(key) & (hash - 1), key, hash, nodes, true);
		this.heap.memory.writeRamRecordPair(nodes + slot * HASH_NODE_BYTES, valuePayload(value), valueTag(value));
		return slot;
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
		const node = this.hashAddress(record) + (index * HASH_NODE_BYTES);
		if (this.heap.memory.readRamRecordByte(node + HASH_NODE_VALUE_TAG) !== ValueTag.Nil)
			this.markHashNodeDead(record, node, key);
	}
	// LuaJIT rehashtab/bestasize (lj_tab.c), ported directly; mirrors
	// TableRecord::planRehash (table.cpp), which documents the mechanism. A
	// slot is key - 1 (BLua32 has no unused slot 0). Keys 1 and 2 share band 0;
	// band b > 0 holds slots [2^b, 2^(b+1)) and gives an array of 2 << b keys,
	// so the smallest array part holds two elements (0 -> 2 -> 4, never
	// 0 -> 1 -> 2). Band b is taken when 2*sum > 2^b (more than a quarter of
	// its slots, not PUC Lua's half): a Value is 8 bytes and a hash node 24,
	// LuaJIT's TValue/Node ratio. Do not reintroduce a band for key 1 alone or
	// the half-density test (plans/frame-spike-measurement-20261207.md).
	private planRehash(record: number, key: Value): void {
		const plan = this.resizePlan, added = this.getArrayIndex(key);
		const array = this.arrayCapacity(record), hash = this.hashSize(record);
		if (!array && !hash) {
			// Only the new key: keys 1 and 2 pass band 0, any other key fails
			// the density test of its band and takes one hash entry.
			const inArray = added >= 0 && added < 2;
			plan.array = inArray ? 2 : 0;
			plan.hashEntries = inArray ? 0 : 1;
			plan.pureArrayGrowth = inArray;
			return;
		}
		const ram = this.heap.memory.ramData(), tags = (this.arrayAddress(record) & RAM_RECORD_WORD_MASK) + VALUE_TAG_OFFSET;
		const bins = TableRecords.rehashIntegerCounts;
		bins.fill(0);
		let integers = 0;
		// countarray: band 0 is slots [0, 2), band b is [2^b, 2^(b+1)).
		for (let start = 0, bin = 0; start < array; ++bin) {
			const end = Math.min(array, 2 * 2 ** bin);
			let live = 0;
			for (let i = start; i < end; ++i) live += +(ram[tags + i * VALUE_BYTES] !== ValueTag.Nil);
			bins[bin] = live; integers += live;
			start = end;
		}
		const arrayLive = integers;
		let total = arrayLive + 1;
		const words = this.hashAddress(record) & RAM_RECORD_WORD_MASK;
		// counthash: integer keys in the hash count toward their array band.
		for (let i = 0; i < hash; ++i) {
			const node = words + (i * HASH_NODE_BYTES);
			if (ram[node + HASH_NODE_VALUE_TAG] === ValueTag.Nil) continue;
			++total;
			if (ram[node + HASH_NODE_KEY_TAG] !== ValueTag.Integer) continue;
			const slot = (readLE32(ram, node + HASH_NODE_KEY_WORD) | 0) - 1;
			if (slot < 0) continue;
			++bins[slot < 2 ? 0 : 31 - Math.clz32(slot)]; ++integers;
		}
		if (added >= 0) { ++bins[added < 2 ? 0 : 31 - Math.clz32(added)]; ++integers; }
		// bestasize.
		let size = 0, kept = 0;
		for (let bin = 0, sum = 0, power = 1; 2 * integers > power && sum !== integers; ++bin, power *= 2) {
			if (bins[bin] > 0 && 2 * (sum += bins[bin]) > power) { size = 2 * power; kept = sum; }
		}
		plan.array = size; plan.hashEntries = total - kept;
		plan.pureArrayGrowth = size > array && added >= 0 && added < size && kept === arrayLive + 1;
	}
	private growForNewKey(record: number, key: Value): number {
		const array = this.arrayCapacity(record), hash = this.hashSize(record);
		this.planRehash(record, key);
		const plan = this.resizePlan, capacity = TableRecords.hashCapacity(plan.hashEntries);
		const previous = TableRecords.storageBytes(array, hash), requested = TableRecords.storageBytes(plan.array, capacity);
		if (requested > previous && this.heap.budget.usedBytes() + requested - previous > this.heap.budget.capacity()) return HASH_STORE_DECLINED;
		return this.resize(record, plan.array, capacity, plan.pureArrayGrowth && capacity === hash, key, previous, requested);
	}
	private resize(record: number, array: number, hash: number, keepHash: boolean, key: Value, previous: number, requested: number): number {
		const oldArray = this.arrayCapacity(record), oldHash = this.hashSize(record);
		const oldWords = this.hashAddress(record);
		const memory = this.heap.memory, arena = this.heap.arena;
		const storage = keepHash ? oldWords : hash ? arena.allocate(TableRecords.hashStorageBytes(hash), true) : 0;
		if (hash && !storage) return HASH_STORE_DECLINED;
		const oldBase = this.arrayAddress(record);
		let base = oldBase;
		if (array > oldArray) {
			base = oldBase ? arena.resizeBacking(oldBase, array * VALUE_BYTES) : arena.allocate(array * VALUE_BYTES, true);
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
		if (array < oldArray) {
			for (let i = array; i < oldArray; ++i) {
				const tag = memory.readRamRecordByte(base + i * VALUE_BYTES + VALUE_TAG_OFFSET);
				if (tag !== ValueTag.Nil) this.reinsertMapping(record, valueInteger(i + 1),
					valueFromTag(tag, memory.readRamRecordWord(base + VALUE_BYTES * i)), base, array, hash, storage);
			}
		}
		if (array !== oldArray) {
			const keep = Math.min(array, oldArray);
			if (array) {
				this.initializeArray(base, array, keep);
				if (array < oldArray) arena.shrinkBacking(base, array * VALUE_BYTES);
			} else {
				arena.free(base);
				this.writeHeader(record, TableHeader.ArrayStorage, 0);
			}
		}
		for (let i = 0, n = keepHash ? 0 : oldHash; i < n; ++i) {
			const node = oldWords + i * HASH_NODE_BYTES, value = this.readValue(node);
			if (!isNil(value)) this.reinsertMapping(record, this.readValue(node + HASH_NODE_KEY_WORD), value, base, array, hash, storage);
		}
		const slot = isNil(key) ? -1 : this.reinsertMapping(record, key, valueNil(), base, array, hash, storage);
		this.heap.budget.replaceRecord(keepHash ? 0 : oldWords, previous, requested);
		return slot;
	}
	public writeArrayRange(record: number, start: number, slots: ValueSlots, first: number, count: number): void {
		const end = start + count;
		const capacity = this.arrayCapacity(record);
		if (end > capacity) {
			const hash = this.hashSize(record), previous = TableRecords.storageBytes(capacity, hash);
			const requested = TableRecords.storageBytes(end, hash), owner = valueTable(record);
			let recovery = this.heap.budget.admit(requested - previous, owner);
			if (gcPacedPhase(this.heap.phase())) this.heap.assistBeforeReservation(TableRecords.storageBytes(end, hash), owner);
			while (this.resize(record, end, hash, hash === 0, valueNil(), previous, requested) === HASH_STORE_DECLINED)
				recovery = this.heap.recoverAllocation(recovery, owner);
		}
		this.heap.writeBarrier(record, GC_RECORD_LINK);
		const memory = this.heap.memory, words = memory.ramWords;
		const address = (this.arrayAddress(record) & RAM_RECORD_WORD_MASK) + start * VALUE_BYTES;
		for (let i = 0, at = address >>> 2; i < count; ++i, at += 2) {
			words[at] = slots.getPayload(first + i);
			words[at + 1] = slots.getTag(first + i);
		}
		memory.invalidateRamWrite(address, count * VALUE_BYTES);
	}
	public length(record: number): number {
		let high = this.arrayCapacity(record), low = 0;
		const base = this.arrayAddress(record), m = this.heap.memory;
		if (high && m.readRamRecordByte(base + (high - 1) * VALUE_BYTES + VALUE_TAG_OFFSET) === ValueTag.Nil) {
			while (high - low > 1) {
				const mid = low + ((high - low) >>> 1);
				if (m.readRamRecordByte(base + (mid - 1) * VALUE_BYTES + VALUE_TAG_OFFSET) === ValueTag.Nil) high = mid; else low = mid;
			}
			return low;
		}
		if (!this.hashSize(record)) return high;
		low = high++;
		while (!isNil(this.getInteger(record, high))) {
			low = high;
			if (high > ((TABLE_MAX_ARRAY_INDEX - 2) >>> 1)) {
				for (let k = 1; k < TABLE_MAX_ARRAY_INDEX; ++k)
					if (isNil(this.getInteger(record, k))) return k - 1;
				return isNil(this.getInteger(record, TABLE_MAX_ARRAY_INDEX)) ? TABLE_MAX_ARRAY_INDEX - 1 : TABLE_MAX_ARRAY_INDEX;
			}
			high += high;
		}
		while (high - low > 1) {
			const mid = low + ((high - low) >>> 1);
			if (isNil(this.getInteger(record, mid))) high = mid; else low = mid;
		}
		return low;
	}
	public clear(record: number): void {
		this.heap.tableEntriesMoved(record);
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
			const words = this.arrayAddress(record), tag = memory.readRamRecordByte(words + slot * VALUE_BYTES + VALUE_TAG_OFFSET);
			if (tag === ValueTag.Nil) return false;
			target.setEncoded(destination, ValueTag.Integer, slot + 1);
			target.setEncoded(destination + 1, tag, memory.readRamRecordWord(words + slot * VALUE_BYTES)); return true;
		}
		const node = this.hashAddress(record) + (slot - array) * HASH_NODE_BYTES;
		const tag = memory.readRamRecordByte(node + HASH_NODE_VALUE_TAG);
		if (tag === ValueTag.Nil) return false;
		const keyTag = memory.readRamRecordByte(node + HASH_NODE_KEY_TAG);
		target.setEncoded(destination, keyTag, memory.readRamRecordWord(node + HASH_NODE_KEY_WORD));
		target.setEncoded(destination + 1, tag, memory.readRamRecordWord(node + HASH_NODE_VALUE_WORD)); return true;
	}
	public scanSlots(record: number): number { return this.arrayCapacity(record) + 2 * this.hashSize(record); }
	public forEachStoredEntry(record: number, visitor: StoredEntryVisitor, first = 0, last = 0x7fffffff): void {
		const memory = this.heap.memory;
		const array = this.arrayCapacity(record), hash = this.hashSize(record), words = this.hashAddress(record);
		const end = Math.min(array + hash, last);
		const base = this.arrayAddress(record), arrayTags = base + VALUE_TAG_OFFSET;
		const arrayEnd = Math.min(array, last);
		for (let slot = first; slot < arrayEnd; ++slot) {
			const tag = memory.readRamRecordByte(arrayTags + slot * VALUE_BYTES);
			if (tag !== ValueTag.Nil) visitor(valueInteger(slot + 1), valueFromTag(tag, memory.readRamRecordWord(base + slot * VALUE_BYTES)));
		}
		for (let key = Math.max(first - array, 0); key < end - array; ++key) {
			const node = words + key * HASH_NODE_BYTES;
			const valueTag = memory.readRamRecordByte(node + HASH_NODE_VALUE_TAG);
			if (valueTag === ValueTag.Nil) continue;
			const keyTag = memory.readRamRecordByte(node + HASH_NODE_KEY_TAG);
			visitor(valueFromTag(keyTag, memory.readRamRecordWord(node + HASH_NODE_KEY_WORD)),
				valueFromTag(valueTag, memory.readRamRecordWord(node + HASH_NODE_VALUE_WORD)));
		}
	}
	public clearWeakEntries(record: number, first: number, end: number): void {
		const memory = this.heap.memory;
		const array = this.arrayCapacity(record), hash = this.hashSize(record);
		const base = this.arrayAddress(record), arrayTags = base + VALUE_TAG_OFFSET;
		for (let slot = first; slot < Math.min(array, end); ++slot) {
			const tag = memory.readRamRecordByte(arrayTags + slot * VALUE_BYTES);
			if (tag === ValueTag.Nil) continue;
			const word = memory.readRamRecordWord(base + slot * VALUE_BYTES);
			if (this.heap.mayClear(valueFromTag(tag, word))) memory.writeRamRecordByte(arrayTags + slot * VALUE_BYTES, ValueTag.Nil);
		}
		const words = this.hashAddress(record);
		for (let i = Math.max(first - array, 0); i < Math.min(hash, end - array); ++i) {
			const node = words + (i * HASH_NODE_BYTES);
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
		const arrayWords = this.arrayAddress(record), arrayTags = arrayWords + VALUE_TAG_OFFSET;
		for (; position < arraySize; ++position) {
			const tag = memory.readRamRecordByte(arrayTags + position * VALUE_BYTES);
			if (tag === ValueTag.Nil) continue;
			target.setInteger(destination, position + 1);
			if (wantsValue) target.setEncoded(destination + 1, tag, memory.readRamRecordWord(arrayWords + position * VALUE_BYTES));
			return position + 1;
		}
		const hash = this.hashSize(record), words = this.hashAddress(record);
		for (let key = position - arraySize; key < hash; ++key) {
			const node = words + key * HASH_NODE_BYTES, tag = memory.readRamRecordByte(node + HASH_NODE_VALUE_TAG);
			if (tag === ValueTag.Nil) continue;
			const keyTag = memory.readRamRecordByte(node + HASH_NODE_KEY_TAG);
			target.setEncoded(destination, keyTag, memory.readRamRecordWord(node + HASH_NODE_KEY_WORD));
			if (wantsValue) target.setEncoded(destination + 1, tag, memory.readRamRecordWord(node + HASH_NODE_VALUE_WORD));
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
