import { BLUA32_STRING_RECORD_ALIGNMENT_SHIFT } from './image_format';
import { luaFloatToInteger } from './numeric';

// A Value is one 64-bit word, tag * 2^32 + payload. In memory (table arrays
// and hash nodes, constant tables, stacks) it is the little-endian payload
// word followed by the tag word. The linker and both runtimes use this
// encoding; a JS Number holds every supported tag/payload pair exactly.
export const VALUE_BYTES = 8, VALUE_TAG_OFFSET = 4;
// The numbers are ROM wire values: constants and templates hold tagged Values.
export const enum ValueTag {
	Nil = 0, False = 1, True = 2, Integer = 3, Float = 4, String = 5, Table = 6, Closure = 7, BuiltinFunction = 8, Thread = 9,
	Buffer = 10, // Library-owned bytes live across a real Lua call.
	KeyIndex = 11, // Opaque non-GC traversal position in a generic for's closing slot (LuaJIT LJ_KEYINDEX).
	// A function without captures, published in ROM: its payload is the address of its
	// bc[0]. It is a value, not an object (Lua's light C function, LUA_VLCF): no allocation
	// and no GC, and its identity is that address however often its expression is evaluated.
	RomFunction = 12,
	// A table published in ROM: its payload is its static table record. A value, not an
	// object: no allocation and no GC. Reads find its entries in place; every write faults.
	RomTable = 13,
	// A prototype (lj_obj.h GCproto): its payload is the prototype's address. The heap
	// kind of a prototype compiled at run time, and the value the BIOS linker passes
	// between its primitives.
	Proto = 14,
}
/** Closure, BuiltinFunction and RomFunction: a value that CALL runs. */
export function valueTagIsFunction(tag: ValueTag): boolean {
	return tag === ValueTag.Closure || tag === ValueTag.BuiltinFunction || tag === ValueTag.RomFunction;
}
/** Closure and RomFunction: a function with a prototype, which runs in a frame. */
export function valueTagIsLuaFunction(tag: ValueTag): boolean {
	return tag === ValueTag.Closure || tag === ValueTag.RomFunction;
}
declare const valueBrand: unique symbol;
// Guest Numbers themselves remain int32 or binary32, not binary64.
export type Value = number & { readonly [valueBrand]: true };
const TAG_SCALE = 0x1_0000_0000;
export function valueFromTag(tag: ValueTag, word = 0): Value { return (tag * TAG_SCALE + word) as Value; }
export function valueTag(value: Value): ValueTag { return (value / TAG_SCALE) | 0; }
export function valuePayload(value: Value): number { return value >>> 0; }

// A table operation normalizes its key before selecting the array or hash.
export function canonicalTableKey(value: Value): Value {
	const tag = valueTag(value);
	if (tag <= ValueTag.True) return valueFromTag(tag);
	if (tag !== ValueTag.Float) return value;
	const integer = luaFloatToInteger(valuePayload(value));
	if (integer !== null) return valueFromTag(ValueTag.Integer, integer >>> 0);
	return value;
}
// LuaJIT lj_tab.h:hashgcref on a BLua32 object identity.
function hashTableIdentity(word: number): number {
	const hi = (word - 0x04c11db7) | 0;
	const lo = ((word ^ hi) - ((hi << 14) | (hi >>> 18))) | 0;
	return ((lo ^ ((hi << 19) | (hi >>> 13))) - ((lo << 13) | (lo >>> 19))) >>> 0;
}
export function hashCanonicalTableKey(value: Value): number {
	switch (valueTag(value)) {
		case ValueTag.Integer: case ValueTag.Float:
		case ValueTag.KeyIndex: {
			let bits = valuePayload(value);
			bits = Math.imul(bits ^ ((bits << 14) | (bits >>> 18)), 0x85ebca6b) >>> 0;
			return (bits ^ (bits >>> 13)) >>> 0;
		}
		case ValueTag.Table: case ValueTag.Closure: case ValueTag.Buffer: case ValueTag.Thread:
		case ValueTag.RomFunction: case ValueTag.RomTable: return hashTableIdentity(valuePayload(value));
		case ValueTag.Nil: return 0x27d4eb2d;
		case ValueTag.False: return 0x85ebca6b;
		case ValueTag.True: return 0x9e3779b9;
		// Use the aligned interned record identity, not its byte address.
		case ValueTag.String: return valuePayload(value) >>> BLUA32_STRING_RECORD_ALIGNMENT_SHIFT;
		case ValueTag.BuiltinFunction: return Math.imul(valuePayload(value) + 1, 0x27d4eb2d) >>> 0;
		default: throw new Error('Internal table metadata is not a table key.');
	}
}
