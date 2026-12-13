import { ValueTag, valuePayload, type Value } from '../../../spec/blua32/value';
import { LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../../spec/blua32/cop0';
import { LuaExecutionError } from '../errors';
import type { StringPool } from '../values/string_pool';
import { asFloat, asInteger, numberAsFloat, valueInteger, valueIsFloat, valueIsInteger, valueIsNumber, valueIsString } from '../values/value';
import type { ValueSlots } from '../values/value_slots';

function forNumber(value: Value, strings: StringPool): Value {
	if (valueIsString(value)) value = strings.number(valuePayload(value));
	if (!valueIsNumber(value)) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	return value;
}

// A = index, A+1 = stop, A+2 = step. Only the index is visible to Lua.
// Normalize once. FORLOOP needs no coercion, metamethod or general arithmetic.
export function prepareNumericFor(r: ValueSlots, a: number, strings: StringPool): boolean {
	const init = r.get(a), bound = r.get(a + 1), stride = r.get(a + 2);
	if (valueIsInteger(init) && valueIsInteger(stride)) {
		const i = asInteger(init), step = asInteger(stride);
		if (!step) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		if (valueIsInteger(bound)) return step > 0 ? i <= asInteger(bound) : i >= asInteger(bound);
		const numeric = forNumber(bound, strings);
		let limit: number;
		if (valueIsInteger(numeric)) limit = asInteger(numeric);
		else {
			const f = asFloat(numeric);
			if (f >= -2147483648 && f < 2147483648) limit = step > 0 ? Math.floor(f) : Math.ceil(f);
			else if (f > 0) { if (step < 0) return false; limit = 2147483647; }
			else { if (step > 0) return false; limit = -2147483648; }
		}
		r.set(a + 1, valueInteger(limit));
		return step > 0 ? i <= limit : i >= limit;
	}
	const limit = numberAsFloat(forNumber(bound, strings)), step = numberAsFloat(forNumber(stride, strings));
	const i = numberAsFloat(forNumber(init, strings));
	if (step === 0) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	if (step > 0 ? limit < i : i < limit) return false;
	if (!valueIsFloat(init)) r.setFloat(a, i);
	if (!valueIsFloat(bound)) r.setFloat(a + 1, limit);
	if (!valueIsFloat(stride)) r.setFloat(a + 2, step);
	return true;
}

export function advanceNumericFor(r: ValueSlots, a: number): boolean {
	if (r.getTag(a) === ValueTag.Integer) {
		const step = r.getPayload(a + 2) | 0, limit = r.getPayload(a + 1) | 0;
		const next = (r.getPayload(a) | 0) + step;
		if (step > 0 ? next > limit : next < limit) return false;
		r.setInteger(a, next);
	} else {
		const step = r.getFloat(a + 2), limit = r.getFloat(a + 1), next = Math.fround(r.getFloat(a) + step);
		if (!(step > 0 ? next <= limit : next >= limit)) return false;
		r.setFloat(a, next);
	}
	return true;
}
