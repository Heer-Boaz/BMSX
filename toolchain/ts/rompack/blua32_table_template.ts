import { writeLE32 } from '../../../machine/ts/common/endian';
import {
	BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET,
	BLUA32_TABLE_TEMPLATE_FREE_OFFSET,
	BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET,
	BLUA32_TABLE_TEMPLATE_HEADER_SIZE,
	BLUA32_TABLE_TEMPLATE_NEW_INDEX_ABSENT_OFFSET,
	blua32TableTemplateBytes,
} from '../../../machine/ts/spec/blua32/image_format';
import { NEW_INDEX_KEY } from '../../../machine/ts/spec/blua32/machine_strings';
import {
	HASH_NODE_BYTES,
	HASH_NODE_KEY_TAG,
	HASH_NODE_KEY_WORD,
	HASH_NODE_LINK,
	HASH_NODE_VALUE_TAG,
	tableHashCapacity,
} from '../../../machine/ts/spec/blua32/table_format';
import {
	ValueTag,
	canonicalTableKey,
	hashCanonicalTableKey,
	valueFromTag,
	valuePayload,
	valueTag,
	type Value,
} from '../../../machine/ts/spec/blua32/value';

const VALUE_WORDS = 2, NODE_WORDS = HASH_NODE_BYTES >>> 2;
const NODE_VALUE_TAG = HASH_NODE_VALUE_TAG >>> 2, NODE_KEY_WORD = HASH_NODE_KEY_WORD >>> 2;
const NODE_KEY_TAG = HASH_NODE_KEY_TAG >>> 2, NODE_LINK = HASH_NODE_LINK >>> 2;
const CHAIN_END = -1;
// No constant is a table: the marker cannot be a template value.
const NIL_MARKER_TAG = ValueTag.Table;

/**
 * A TDUP template in its linked table storage layout. LuaJIT builds a
 * constructor template when bytecode is loaded (lj_bcread.c bcread_ktab:
 * lj_tab_set into presized parts); BMSX builds it here, with the final String
 * ids, and TDUP copies it from ROM as lj_tab_dup does.
 */
export class TableTemplateBuilder {
	public readonly array: Uint32Array;
	public readonly nodes: Uint32Array;
	public readonly hashSize: number;
	private free: number;
	private newIndexAbsent = 1;

	public constructor(public readonly arraySize: number, keyedFields: number) {
		this.hashSize = tableHashCapacity(keyedFields);
		this.array = new Uint32Array(arraySize * VALUE_WORDS);
		this.nodes = new Uint32Array(this.hashSize * NODE_WORDS);
		for (let link = NODE_LINK; link < this.nodes.length; link += NODE_WORDS) this.nodes[link] = CHAIN_END >>> 0;
		this.free = this.hashSize - 1;
	}

	public get byteCount(): number {
		return blua32TableTemplateBytes(this.arraySize, this.hashSize);
	}

	// A string key with a nil value keeps its node (lj_parse.c expr_table marks
	// it with the template itself): the marker holds the main slot that a nil
	// value would free for the next insertion until finish. Other keys with a
	// nil value are dead nodes, as in LuaJIT.
	public set(rawKey: Value, value: Value): void {
		const key = canonicalTableKey(rawKey);
		if (valueTag(key) === ValueTag.Integer && ((valuePayload(key) - 1) >>> 0) < this.arraySize) {
			const slot = (valuePayload(key) - 1) * VALUE_WORDS;
			this.array[slot] = valuePayload(value);
			this.array[slot + 1] = valueTag(value);
			return;
		}
		if (valueTag(value) === ValueTag.Nil && valueTag(key) === ValueTag.String) value = valueFromTag(NIL_MARKER_TAG);
		const nodes = this.nodes;
		let slot = hashCanonicalTableKey(key) & (this.hashSize - 1);
		do {
			const n = slot * NODE_WORDS;
			if (nodes[n + NODE_KEY_TAG] === valueTag(key) && nodes[n + NODE_KEY_WORD] === valuePayload(key)) break;
			slot = nodes[n + NODE_LINK] | 0;
		} while (slot >= 0);
		if (slot < 0) slot = this.insertKey(hashCanonicalTableKey(key) & (this.hashSize - 1), key);
		nodes[slot * NODE_WORDS] = valuePayload(value);
		nodes[slot * NODE_WORDS + NODE_VALUE_TAG] = valueTag(value);
	}

	// The runtime's insertion without growth (table.cpp insertAbsentHashKey,
	// lj_tab.c lj_tab_newkey), so a copy behaves as a table built by insertion.
	private insertKey(main: number, key: Value): number {
		const nodes = this.nodes, mask = this.hashSize - 1, head = main * NODE_WORDS;
		const next = (slot: number) => nodes[slot * NODE_WORDS + NODE_LINK] | 0;
		const setNext = (slot: number, link: number) => { nodes[slot * NODE_WORDS + NODE_LINK] = link >>> 0; };
		const live = (slot: number) => nodes[slot * NODE_WORDS + NODE_VALUE_TAG] !== ValueTag.Nil;
		const home = (slot: number) => hashCanonicalTableKey(valueFromTag(nodes[slot * NODE_WORDS + NODE_KEY_TAG], nodes[slot * NODE_WORDS + NODE_KEY_WORD])) & mask;
		const writeKey = (slot: number) => {
			nodes[slot * NODE_WORDS + NODE_KEY_WORD] = valuePayload(key);
			nodes[slot * NODE_WORDS + NODE_KEY_TAG] = valueTag(key);
		};
		if (!live(main)) { writeKey(main); return main; }
		let free = this.free;
		while (free >= 0 && nodes[free * NODE_WORDS + NODE_KEY_TAG] !== ValueTag.Nil) --free;
		this.free = free - (free >= 0 ? 1 : 0);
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
		setNext(main, CHAIN_END);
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

	// BMSX nodes keep their key with a nil value (markHashNodeDead), so the nil
	// is stored once here instead of replacing a marker on every copy (lj_tab_dup).
	public finish(): void {
		const nodes = this.nodes;
		for (let n = 0; n < nodes.length; n += NODE_WORDS) {
			const tag = nodes[n + NODE_VALUE_TAG];
			if (tag === NIL_MARKER_TAG) { nodes[n] = 0; nodes[n + NODE_VALUE_TAG] = ValueTag.Nil; }
			else if (tag !== ValueTag.Nil && nodes[n + NODE_KEY_TAG] === ValueTag.String && nodes[n + NODE_KEY_WORD] === NEW_INDEX_KEY) this.newIndexAbsent = 0;
		}
	}

	public write(bytes: Uint8Array, offset: number): void {
		writeLE32(bytes, offset + BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET, this.arraySize);
		writeLE32(bytes, offset + BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET, this.hashSize);
		writeLE32(bytes, offset + BLUA32_TABLE_TEMPLATE_FREE_OFFSET, this.free >>> 0);
		writeLE32(bytes, offset + BLUA32_TABLE_TEMPLATE_NEW_INDEX_ABSENT_OFFSET, this.newIndexAbsent);
		let word = offset + BLUA32_TABLE_TEMPLATE_HEADER_SIZE;
		for (const parts of [this.array, this.nodes]) {
			for (let index = 0; index < parts.length; index += 1, word += 4) writeLE32(bytes, word, parts[index]);
		}
	}
}
