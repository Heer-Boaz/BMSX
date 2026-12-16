import {
	BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET, BLUA32_TABLE_TEMPLATE_BORDER_OFFSET, BLUA32_TABLE_TEMPLATE_FREE_OFFSET,
	BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET, BLUA32_TABLE_TEMPLATE_HEADER_SIZE,
} from '../../../spec/blua32/image_format';
import { LUA_FAULT_REASON_INVALID_NEXT_KEY } from '../../../spec/blua32/cop0';
import { staticTableGet, staticTableNode } from '../../../spec/blua32/static_table';
import { HASH_NODE_BYTES, HASH_NODE_KEY_TAG, HASH_NODE_KEY_WORD, HASH_NODE_VALUE_TAG, HASH_NODE_VALUE_WORD } from '../../../spec/blua32/table_format';
import { VALUE_BYTES, ValueTag, canonicalTableKey, valueFromTag, valuePayload, valueTag, type Value } from '../../../spec/blua32/value';
import { LuaExecutionError } from '../errors';
import type { StringId } from './string_pool';
import type { StoredEntryVisitor, TableTemplate } from './table';
import { isNil, valueInteger, valueString } from './value';
import type { ValueWriteTarget } from './value_slots';

const HEADER_WORDS = BLUA32_TABLE_TEMPLATE_HEADER_SIZE >>> 2;
const ARRAY_SIZE = BLUA32_TABLE_TEMPLATE_ARRAY_SIZE_OFFSET >>> 2, HASH_SIZE = BLUA32_TABLE_TEMPLATE_HASH_SIZE_OFFSET >>> 2;
const FREE = BLUA32_TABLE_TEMPLATE_FREE_OFFSET >>> 2, BORDER = BLUA32_TABLE_TEMPLATE_BORDER_OFFSET >>> 2;
const VALUE_WORDS = VALUE_BYTES >>> 2, NODE_WORDS = HASH_NODE_BYTES >>> 2;
const NODE_VALUE_WORD = HASH_NODE_VALUE_WORD >>> 2, NODE_VALUE_TAG = HASH_NODE_VALUE_TAG >>> 2;
const NODE_KEY_WORD = HASH_NODE_KEY_WORD >>> 2, NODE_KEY_TAG = HASH_NODE_KEY_TAG >>> 2;

/**
 * A RomTable reads its static table record (image_format) in place, at its
 * guest address. The validator admitted every record a RomTable can name, so a read
 * checks nothing.
 */
export class RomTables {
	/** The published system image's string index record (the methods of every string), or 0. */
	public stringIndex = 0;

	/** Guest address A is word A >>> 2 of `words`: a record is read in place. */
	public constructor(private readonly words: Uint32Array) {}

	/** The value of a canonical, non-nil key. */
	public get(record: number, key: Value): Value {
		const words = this.words, header = record >>> 2;
		const arraySize = words[header + ARRAY_SIZE], array = header + HEADER_WORDS;
		return staticTableGet(words, array, arraySize, words, array + arraySize * VALUE_WORDS, words[header + HASH_SIZE], key);
	}

	public getString(record: number, key: StringId): Value {
		return this.get(record, valueString(key));
	}

	/** `#t`: the border the linker stored. */
	public length(record: number): number {
		return this.words[(record >>> 2) + BORDER];
	}

	public next(record: number, rawAfter: Value, target: ValueWriteTarget, destination: number): void {
		const after = canonicalTableKey(rawAfter);
		const words = this.words, header = record >>> 2;
		const arraySize = words[header + ARRAY_SIZE];
		let position = 0;
		if (!isNil(after)) {
			const index = valueTag(after) === ValueTag.Integer ? (valuePayload(after) - 1) >>> 0 : -1;
			if (index >= 0 && index < arraySize) position = index + 1;
			else {
				const node = staticTableNode(words, header + HEADER_WORDS + arraySize * VALUE_WORDS, words[header + HASH_SIZE], after);
				if (node < 0) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_NEXT_KEY);
				position = arraySize + node + 1;
			}
		}
		this.nextStoredEntry(record, position, target, destination, true);
	}

	public nextStoredEntry(record: number, position: number, target: ValueWriteTarget, destination: number, wantsValue: boolean): number {
		const words = this.words, header = record >>> 2;
		const arraySize = words[header + ARRAY_SIZE], array = header + HEADER_WORDS;
		for (; position < arraySize; ++position) {
			const at = array + position * VALUE_WORDS, tag = words[at + 1];
			if (tag === ValueTag.Nil) continue;
			target.setInteger(destination, position + 1);
			if (wantsValue) target.setEncoded(destination + 1, tag, words[at]);
			return position + 1;
		}
		const hashSize = words[header + HASH_SIZE], nodes = array + arraySize * VALUE_WORDS;
		for (let node = position - arraySize; node < hashSize; ++node) {
			const at = nodes + node * NODE_WORDS, tag = words[at + NODE_VALUE_TAG];
			if (tag === ValueTag.Nil) continue;
			target.setEncoded(destination, words[at + NODE_KEY_TAG], words[at + NODE_KEY_WORD]);
			if (wantsValue) target.setEncoded(destination + 1, tag, words[at + NODE_VALUE_WORD]);
			return arraySize + node + 1;
		}
		target.setNil(destination);
		return 0;
	}

	/** Every live entry, array part first: the debugger's view of a table. */
	public forEachStoredEntry(record: number, visitor: StoredEntryVisitor): void {
		const words = this.words, header = record >>> 2;
		const arraySize = words[header + ARRAY_SIZE], array = header + HEADER_WORDS;
		for (let slot = 0; slot < arraySize; ++slot) {
			const at = array + slot * VALUE_WORDS, tag = words[at + 1];
			if (tag !== ValueTag.Nil) visitor(valueInteger(slot + 1), valueFromTag(tag, words[at]));
		}
		const hashSize = words[header + HASH_SIZE], nodes = array + arraySize * VALUE_WORDS;
		for (let node = 0; node < hashSize; ++node) {
			const at = nodes + node * NODE_WORDS, tag = words[at + NODE_VALUE_TAG];
			if (tag !== ValueTag.Nil) visitor(valueFromTag(words[at + NODE_KEY_TAG], words[at + NODE_KEY_WORD]), valueFromTag(tag, words[at + NODE_VALUE_WORD]));
		}
	}

	/** The record as a TDUP template, for a copy (table.copy): views, no copy. */
	public template(record: number): TableTemplate {
		const words = this.words, header = record >>> 2;
		const arraySize = words[header + ARRAY_SIZE], hashSize = words[header + HASH_SIZE];
		const array = header + HEADER_WORDS, nodes = array + arraySize * VALUE_WORDS;
		return {
			array: words.subarray(array, nodes),
			nodes: words.subarray(nodes, nodes + hashSize * NODE_WORDS),
			arraySize, hashSize, free: words[header + FREE] | 0,
		};
	}
}
