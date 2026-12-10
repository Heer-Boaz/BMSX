import { VALUE_BYTES, VALUE_TAG_OFFSET } from './value';

// lj_obj.h:Node. Both an array element and the first field of a node are
// complete Values, so a slot returned by newKey has the same layout in either
// vector. Node: value, key, next link, pad.
export const HASH_NODE_VALUE_WORD = 0, HASH_NODE_VALUE_TAG = VALUE_TAG_OFFSET;
export const HASH_NODE_KEY_WORD = VALUE_BYTES, HASH_NODE_KEY_TAG = VALUE_BYTES + VALUE_TAG_OFFSET;
export const HASH_NODE_LINK = 2 * VALUE_BYTES, HASH_NODE_BYTES = 24;

// Node count for a requested number of hash entries: lj_tab.h hsize2hbits.
// LuaJIT never creates a one-node hash part (hsize2hbits(1) is one bit, two
// nodes), for the parser's TNEW hint and for rehashtab growth alike, so `{}`
// then `t.a = ...; t.b = ...` grows 0 -> 2 -> 4 and the second field never
// rehashes. A one-node minimum costs a full resize per table that gets a
// second hash key. NEWT hints, rehash growth, JIT allocations, fixed-key
// records and linked templates all take their size from here; keep it the
// only place that rounds a hash size.
export function tableHashCapacity(size: number): number {
	return size > 0 ? Math.max(2, 2 ** (32 - Math.clz32(size - 1))) : 0;
}
