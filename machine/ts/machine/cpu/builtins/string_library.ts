import { type Value, ValueTag, valuePayload, valueTag } from '../../../spec/blua32/value';
import { LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../../spec/blua32/cop0';
import { LuaExecutionError } from '../errors';
import type { StringId, StringPool } from '../values/string_pool';
import { checkMathNumber } from '../values/value_arithmetic';
import { asFloat, numberAsFloat, isNil, valueNil, valueInteger, valueIsNumber, valueToByteString, valueToInteger } from '../values/value';
import type { ValueSlots } from '../values/value_slots';

export function libraryString(value: Value, strings: StringPool): StringId {
	if (valueTag(value) === ValueTag.String) return valuePayload(value);
	if (!valueIsNumber(value)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	return strings.intern(valueToByteString(value, strings));
}

export function libraryNumber(value: Value, strings: StringPool): number {
	return valueIsNumber(value) ? numberAsFloat(value) : asFloat(checkMathNumber(value, strings));
}

export function libraryToInteger(value: Value, strings: StringPool): number | null {
	return valueToInteger(valueTag(value) === ValueTag.String ? strings.number(valuePayload(value)) : value);
}

export function libraryInteger(value: Value, strings: StringPool): number {
	const n = libraryToInteger(value, strings);
	if (n === null) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	return n;
}

// Synchronous byte/sub window. Its source is immutable; only selected byte
// results are expanded into the destination register planes.
export class StringRange {
	id: StringId = 0;
	length = 0;
	first = 0;
	count = 0;
	constructor(private readonly strings: StringPool) {}

	select(slots: ValueSlots, base: number, n: number, byte: boolean, discard = false): void {
		const i = n > 1 ? slots.get(base + 1) : valueNil(), j = n > 2 ? slots.get(base + 2) : valueNil();
		this.id = libraryString(n ? slots.get(base) : valueNil(), this.strings);
		const start = byte && isNil(i) ? 1 : libraryInteger(i, this.strings);
		const end = isNil(j) ? (byte ? start : -1) : libraryInteger(j, this.strings);
		if (discard) { this.count = 0; return; }
		const length = this.length = this.strings.byteLength(this.id);
		if (byte && start === end) {
			const index = start < 0 ? length + start : start - 1;
			this.first = index;
			this.count = (index >>> 0) < length ? 1 : 0;
			return;
		}
		const first = start > 0 ? start - 1 : start === 0 ? 0 : Math.max(0, length + start);
		const stop = end < 0 ? length + end + 1 : Math.min(length, end);
		this.first = stop > first ? first : 0;
		this.count = stop > first ? stop - first : 0;
	}

	get(index: number): Value { return valueInteger(this.strings.byteAt(this.id, this.first + index)); }
	copyRangeTo(target: ValueSlots, destination: number, first: number, copied: number, padded = 0): void {
		if (copied > 1) this.strings.placeByteIntegers(this.id, this.first + first, target, destination, copied, padded);
		else {
			if (copied) target.setInteger(destination, this.strings.byteAt(this.id, this.first + first));
			if (padded) target.clear(padded, destination + copied);
		}
	}
}
