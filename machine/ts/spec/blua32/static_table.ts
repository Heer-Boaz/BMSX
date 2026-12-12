import { HASH_NODE_BYTES, HASH_NODE_KEY_TAG, HASH_NODE_KEY_WORD, HASH_NODE_LINK, HASH_NODE_VALUE_TAG, HASH_NODE_VALUE_WORD } from './table_format';
import { VALUE_BYTES, VALUE_TAG_OFFSET, ValueTag, hashCanonicalTableKey, valueFromTag, valuePayload, valueTag, type Value } from './value';

// The read side of a static table record (image_format): lookup and border over
// its words. The linker that writes a record, the validator that admits it and
// the machine that reads a RomTable in place share these, so a record means the
// same to all three. The array part and the nodes are given as a word view and
// a word index each, which lets a caller pass one ROM view for both.

const VALUE_WORDS = VALUE_BYTES >>> 2, VALUE_TAG = VALUE_TAG_OFFSET >>> 2;
const NODE_WORDS = HASH_NODE_BYTES >>> 2;
const NODE_VALUE_WORD = HASH_NODE_VALUE_WORD >>> 2, NODE_VALUE_TAG = HASH_NODE_VALUE_TAG >>> 2;
const NODE_KEY_WORD = HASH_NODE_KEY_WORD >>> 2, NODE_KEY_TAG = HASH_NODE_KEY_TAG >>> 2, NODE_LINK = HASH_NODE_LINK >>> 2;
const MAX_ARRAY_INDEX = 0x7fffffff;

/** The node holding a canonical key, or -1 (lj_tab.c hashkey and the chain walk). */
export function staticTableNode(nodes: Uint32Array, nodeBase: number, hashSize: number, key: Value): number {
	if (hashSize === 0) return -1;
	const tag = valueTag(key), word = valuePayload(key);
	let slot = hashCanonicalTableKey(key) & (hashSize - 1);
	do {
		const at = nodeBase + slot * NODE_WORDS;
		if (nodes[at + NODE_KEY_TAG] === tag && nodes[at + NODE_KEY_WORD] === word) return slot;
		slot = nodes[at + NODE_LINK] | 0;
	} while (slot >= 0);
	return -1;
}

/** The value of a canonical, non-nil key: the array part for 1..arraySize, else the nodes. */
export function staticTableGet(
	array: Uint32Array, arrayBase: number, arraySize: number,
	nodes: Uint32Array, nodeBase: number, hashSize: number,
	key: Value,
): Value {
	if (valueTag(key) === ValueTag.Integer && ((valuePayload(key) - 1) >>> 0) < arraySize) {
		const at = arrayBase + (valuePayload(key) - 1) * VALUE_WORDS;
		return valueFromTag(array[at + VALUE_TAG], array[at]);
	}
	const node = staticTableNode(nodes, nodeBase, hashSize, key);
	if (node < 0) return valueFromTag(ValueTag.Nil);
	const at = nodeBase + node * NODE_WORDS;
	return valueFromTag(nodes[at + NODE_VALUE_TAG], nodes[at + NODE_VALUE_WORD]);
}

/**
 * The border `#t` gives a table with these parts: the runtime's length search
 * (lj_tab.c lj_tab_len and its unbound search), so a record and its copy agree.
 */
export function staticTableBorder(
	array: Uint32Array, arrayBase: number, arraySize: number,
	nodes: Uint32Array, nodeBase: number, hashSize: number,
): number {
	const arrayNil = (index: number) => array[arrayBase + (index - 1) * VALUE_WORDS + VALUE_TAG] === ValueTag.Nil;
	const absent = (index: number) => valueTag(staticTableGet(array, arrayBase, arraySize, nodes, nodeBase, hashSize,
		valueFromTag(ValueTag.Integer, index >>> 0))) === ValueTag.Nil;
	let high = arraySize, low = 0;
	if (high !== 0 && arrayNil(high)) {
		while (high - low > 1) {
			const mid = low + ((high - low) >>> 1);
			if (arrayNil(mid)) high = mid; else low = mid;
		}
		return low;
	}
	if (hashSize === 0) return high;
	low = high++;
	while (!absent(high)) {
		low = high;
		if (high > ((MAX_ARRAY_INDEX - 2) >>> 1)) {
			for (let index = 1; index < MAX_ARRAY_INDEX; ++index) if (absent(index)) return index - 1;
			return absent(MAX_ARRAY_INDEX) ? MAX_ARRAY_INDEX - 1 : MAX_ARRAY_INDEX;
		}
		high += high;
	}
	while (high - low > 1) {
		const mid = low + ((high - low) >>> 1);
		if (absent(mid)) high = mid; else low = mid;
	}
	return low;
}
