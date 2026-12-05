import { writeByteString } from '../../common/byte_string';
import { formatInteger, formatFloat } from '../../common/number_format';
import { MAIN_RAM_SIZE } from '../../spec/bmsx/memory_map';
import { LUA_OUT_OF_MEMORY_SIGNAL } from './errors';
import type { StringPool } from './string_pool';
import { MAX_NUMBER_TEXT_BYTES, asFloat, asInteger, ValueTag, valueTag, valuePayload, type Value } from './value';
import type { ValueSlots } from './value_slots';

// One host scratch buffer for a complete primitive run. It is not guest
// execution state: no roots, grant cursor, partial hash or save-state bytes.
export class ConcatBuffer {
	bytes = new Uint8Array(0);
	readonly byteOffset = 0;
	byteLength = 0;

	reserve(size: number): void {
		if (size > this.bytes.length) this.bytes = new Uint8Array(Math.min(MAIN_RAM_SIZE, Math.max(size, 2 * this.bytes.length)));
	}
	fill(strings: StringPool, slots: ValueSlots, base: number, end: number, left: Value, right: Value, size: number, numbers: number): void {
		this.reserve(Math.min(MAIN_RAM_SIZE, size + numbers * MAX_NUMBER_TEXT_BYTES));
		let cursor = 0;
		for (let i = base; i <= end + 1; ++i) {
			const v = i < end ? slots.get(i) : i === end ? left : right;
			if (valueTag(v) === ValueTag.String) {
				const id = valuePayload(v), n = strings.byteLength(id);
				strings.copyBytes(id, 0, n, this.bytes, cursor); cursor += n;
			} else {
				const text = valueTag(v) === ValueTag.Integer ? formatInteger(asInteger(v)) : formatFloat(asFloat(v));
				size += text.length;
				if (size >= MAIN_RAM_SIZE) throw LUA_OUT_OF_MEMORY_SIGNAL;
				writeByteString(this.bytes, cursor, text); cursor += text.length;
			}
		}
		this.byteLength = cursor;
	}
}
