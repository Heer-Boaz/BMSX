import { ValueTag, valueTag, valuePayload, type Value } from '../../../spec/blua32/value';
import { writeByteString } from '../../../common/byte_string';
import { MAX_NUMBER_TEXT_BYTES, formatInteger, formatFloatBits } from '../../../common/number_format';
import { MAIN_RAM_SIZE } from '../../../spec/bmsx/memory_map';
import { LUA_OUT_OF_MEMORY_SIGNAL } from '../errors';
import type { StringPool } from '../values/string_pool';
import { asInteger } from '../values/value';
import type { ValueSlots } from '../values/value_slots';

// One host scratch buffer for a complete primitive run. It is not guest
// execution state: no roots, grant cursor, partial hash or save-state bytes.
export class ConcatBuffer {
	bytes = new Uint8Array(0);
	readonly byteOffset = 0;
	byteLength = 0;

	reserve(size: number, keep = 0): void {
		if (size <= this.bytes.length) return;
		const next = new Uint8Array(Math.min(MAIN_RAM_SIZE, Math.max(size, 2 * this.bytes.length)));
		if (keep) next.set(this.bytes.subarray(0, keep));
		this.bytes = next;
	}
	putElement(strings: StringPool, value: Value, separator: number, sepLength: number): void {
		const tag = valueTag(value), string = tag === ValueTag.String, id = valuePayload(value);
		const text = string ? '' : tag === ValueTag.Integer ? formatInteger(asInteger(value)) : formatFloatBits(id);
		const length = string ? strings.byteLength(id) : text.length, start = this.byteLength;
		const end = start + length + sepLength;
		if (end >= MAIN_RAM_SIZE) throw LUA_OUT_OF_MEMORY_SIGNAL;
		this.reserve(end, start);
		if (string) strings.copyBytes(id, 0, length, this.bytes, start);
		else writeByteString(this.bytes, start, text);
		if (sepLength) strings.copyBytes(separator, 0, sepLength, this.bytes, start + length);
		this.byteLength = end;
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
				const text = valueTag(v) === ValueTag.Integer ? formatInteger(asInteger(v)) : formatFloatBits(valuePayload(v));
				size += text.length;
				if (size >= MAIN_RAM_SIZE) throw LUA_OUT_OF_MEMORY_SIGNAL;
				writeByteString(this.bytes, cursor, text); cursor += text.length;
			}
		}
		this.byteLength = cursor;
	}
}
