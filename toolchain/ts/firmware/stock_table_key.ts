import { type Value, ValueTag, valueFromTag, valueInteger, valuePayload, valueTag } from '../../../machine/ts/machine/cpu/value';
import { BLUA32_STRING_RECORD_ALIGNMENT_SHIFT } from '../../../machine/ts/spec/blua32/image_format';
import { luaFloatToInteger } from '../../../machine/ts/spec/blua32/numeric';

export function canonicalTableKey(value: Value): Value {
	const tag = valueTag(value);
	if (tag <= ValueTag.True) return valueFromTag(tag);
	if (tag !== ValueTag.Float) return value;
	const integer = luaFloatToInteger(valuePayload(value));
	if (integer !== null) return valueInteger(integer);
	return value;
}
export function tableKeysEqual(left: Value, right: Value): boolean { return canonicalTableKey(left) === canonicalTableKey(right); }
export const STOCK_KEY_HASH_LEFT = 14, STOCK_KEY_HASH_RIGHT = 18, STOCK_KEY_HASH_FOLD = 13;
export const STOCK_BUILTIN_HASH_MULTIPLIER = 0x27d4eb2d;
export const STOCK_KEY_HASH_MULTIPLIER = 0x85ebca6b;
// A table operation normalizes its key before selecting the array or hash.
export function hashCanonicalTableKey(value: Value): number {
	switch (valueTag(value)) {
		case ValueTag.Integer: case ValueTag.Float:
		case ValueTag.Table: case ValueTag.Closure: case ValueTag.Thread: case ValueTag.CodeFunction: {
			let bits = valuePayload(value);
			bits = Math.imul(bits ^ ((bits << STOCK_KEY_HASH_LEFT) | (bits >>> STOCK_KEY_HASH_RIGHT)), STOCK_KEY_HASH_MULTIPLIER) >>> 0;
			return (bits ^ (bits >>> STOCK_KEY_HASH_FOLD)) >>> 0;
		}
		case ValueTag.Nil: return 0x27d4eb2d;
		case ValueTag.False: return 0x85ebca6b;
		case ValueTag.True: return 0x9e3779b9;
		// Use the aligned interned record identity, not its byte address.
		case ValueTag.String: return valuePayload(value) >>> BLUA32_STRING_RECORD_ALIGNMENT_SHIFT;
		case ValueTag.BuiltinFunction: return Math.imul(valuePayload(value) + 1, STOCK_BUILTIN_HASH_MULTIPLIER) >>> 0;
		default: throw new Error('Internal table metadata is not a table key.');
	}
}
