import { asFloat, asInteger, asStringId, isNil, isTruthy, numberToHost, valuePayload, valueTag, valueToString,
	valuesEqual, valueIsInteger, valueIsNumber, valueTypeNameForLuaTag, ValueTag, type Value } from '../../../machine/ts/machine/cpu/value';
import type { StringPool } from '../../../machine/ts/machine/cpu/string_pool';

/** An unboxed U32 read from an admitted TypeRef or compiler debug location.
 * This is detached observation data, never a guest Value, object or root. */
export type UnsignedObservation = { readonly kind: 'u32'; readonly word: number };
export type ObservedValue = Value | UnsignedObservation;
export type ObservedValueKind = ValueTag | 'u32';

export function observeUnsigned(word: number): UnsignedObservation { return { kind: 'u32', word }; }
export function isUnsignedObservation(value: ObservedValue): value is UnsignedObservation {
	return typeof value !== 'number';
}
export function observedKind(value: Value): ValueTag;
export function observedKind(value: ObservedValue): ObservedValueKind;
export function observedKind(value: ObservedValue): ObservedValueKind {
	return isUnsignedObservation(value) ? value.kind : valueTag(value);
}
export function observedWord(value: ObservedValue): number {
	return isUnsignedObservation(value) ? value.word : valuePayload(value);
}
export function observedNumber(value: ObservedValue): number {
	return isUnsignedObservation(value) ? value.word : numberToHost(value);
}
export function observedInteger(value: ObservedValue): number {
	return isUnsignedObservation(value) ? value.word : asInteger(value);
}
export function observedFloat(value: ObservedValue): number { return asFloat(observedGuestValue(value)); }
export function observedStringId(value: ObservedValue): number { return asStringId(observedGuestValue(value)); }
export function observedIsInteger(value: ObservedValue): boolean { return !isUnsignedObservation(value) && valueIsInteger(value); }
export function observedIsNumber(value: ObservedValue): boolean { return isUnsignedObservation(value) || valueIsNumber(value); }
export function observedIsString(value: ObservedValue): boolean { return observedKind(value) === ValueTag.String; }
export function observedIsTable(value: ObservedValue): boolean { return observedKind(value) === ValueTag.Table; }
export function observedEqual(left: ObservedValue, right: ObservedValue): boolean {
	if (isUnsignedObservation(left)) return isUnsignedObservation(right) && left.word === right.word;
	return !isUnsignedObservation(right) && valuesEqual(left, right);
}
export function observedTypeName(kind: ObservedValueKind): string { return kind === 'u32' ? 'u32' : valueTypeNameForLuaTag(kind); }
export function observedNil(value: ObservedValue): boolean { return !isUnsignedObservation(value) && isNil(value); }
export function observedTruthy(value: ObservedValue): boolean { return isUnsignedObservation(value) || isTruthy(value); }
export function observedString(value: ObservedValue, strings: StringPool): string {
	return isUnsignedObservation(value) ? String(value.word) : valueToString(value, strings);
}
/** Only explicit dynamic values can enter a Table API or a guest Value codec. */
export function observedGuestValue(value: ObservedValue): Value {
	if (isUnsignedObservation(value)) throw new Error('An unsigned observation has no guest Value representation.');
	return value;
}
