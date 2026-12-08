// string.format as one host primitive. The BIOS wrapper resumes it after a
// __tostring call; the bytes produced before that call wait in a JoinBuffer.
// Spec parsing, messages and the exact binary32 decimal conversion follow the
// former BIOS implementation (musl fmt_fp: exact digits, one decimal rounding).
import { LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../spec/blua32/cop0';
import { MAIN_RAM_SIZE } from '../../spec/bmsx/memory_map';
import { numberToF32Bits } from '../../common/float32';
import { formatFloatLiteral } from '../../common/number_format';
import type { MemoryByteView } from '../memory/memory';
import type { BuiltinArgsView, BuiltinResults } from './builtin_values';
import type { ConcatBuffer } from './concat_buffer';
import { LuaExecutionError, LuaThrownValueError, LUA_OUT_OF_MEMORY_SIGNAL } from './errors';
import type { GcHeap } from './gc_heap';
import { appendJoinBuffer, finishJoinBuffer } from './join_buffer';
import { libraryInteger, libraryString, libraryToInteger } from './string_library';
import type { StringId, StringPool } from './string_pool';
import {
	asInteger, isNil, valueFromTag, valueInteger, valueNil, valuePayload, valueString, valueTag, valueToByteString,
	valueTypeNameForLuaTag, ValueTag, type Value,
} from './value';

const PERCENT = 37;
const ZERO = 48;
const POWERS_FIVE = [1, 5, 25, 125, 625, 3125, 15625, 78125];
// Width and precision have at most two digits. Exact binary32 digits are at
// most 112 (subnormals); a fixed text is at most 39 + 1 + 99 bytes.
const DIGIT_BYTES = 160;
// (template, resume position, consumed arguments, buffer, converted, ...values)
const VALUE_ARGUMENTS = 5;

export class StringFormatter {
	private readonly template: MemoryByteView = { bytes: new Uint8Array(0), byteOffset: 0, byteLength: 0 };
	private readonly source: MemoryByteView = { bytes: new Uint8Array(0), byteOffset: 0, byteLength: 0 };
	private readonly digits = new Uint8Array(DIGIT_BYTES);
	private readonly text = new Uint8Array(DIGIT_BYTES);
	private readonly limbs = new Int32Array(32);
	private digitCount = 0;
	private point = 0;
	private textLength = 0;
	private cursor = 0;

	public constructor(
		private readonly heap: GcHeap,
		private readonly strings: StringPool,
		private readonly output: ConcatBuffer,
		private readonly toStringKey: StringId,
		private readonly nameKey: StringId,
	) {}

	private fail(message: string): never {
		throw new LuaThrownValueError(valueString(this.strings.intern(message)));
	}

	private reserve(extra: number): void {
		const out = this.output, end = out.byteLength + extra;
		if (end >= MAIN_RAM_SIZE) throw LUA_OUT_OF_MEMORY_SIGNAL;
		out.reserve(end, out.byteLength);
	}

	private putRepeat(code: number, count: number): void {
		const out = this.output;
		out.bytes.fill(code, out.byteLength, out.byteLength + count);
		out.byteLength += count;
	}

	// apply_padding: sign and prefix are byte codes (0 = none); prefix is the
	// letter after a '0'. The content is a byte range.
	private putField(bytes: Uint8Array, offset: number, count: number, sign: number, prefix: number,
		width: number, left: boolean, zero: boolean): void {
		const total = (sign ? 1 : 0) + (prefix ? 2 : 0) + count;
		const padding = width > total ? width - total : 0;
		this.reserve(total + padding);
		const out = this.output;
		if (padding && !left && !zero) this.putRepeat(32, padding);
		if (sign) out.bytes[out.byteLength++] = sign;
		if (prefix) { out.bytes[out.byteLength++] = ZERO; out.bytes[out.byteLength++] = prefix; }
		if (padding && zero && !left) this.putRepeat(ZERO, padding);
		out.bytes.set(bytes.subarray(offset, offset + count), out.byteLength);
		out.byteLength += count;
		if (padding && left) this.putRepeat(32, padding);
	}

	// A text in two parts (a user __name is unbounded), with the %s zero check
	// and precision truncation over the whole.
	private putText(head: string, tail: string, width: number, precision: number, left: boolean, modified: boolean): void {
		if (modified && (head.indexOf('\0') >= 0 || tail.indexOf('\0') >= 0)) this.fail('string contains zeros');
		if (precision >= 0 && precision < head.length + tail.length) {
			if (precision < head.length) { head = head.slice(0, precision); tail = ''; }
			else tail = tail.slice(0, precision - head.length);
		}
		const n = head.length + tail.length, padding = width > n ? width - n : 0;
		this.reserve(n + padding);
		const out = this.output;
		if (padding && !left) this.putRepeat(32, padding);
		for (let i = 0; i < head.length; ++i) out.bytes[out.byteLength++] = head.charCodeAt(i);
		for (let i = 0; i < tail.length; ++i) out.bytes[out.byteLength++] = tail.charCodeAt(i);
		if (padding && left) this.putRepeat(32, padding);
	}

	// Exact decimal digits of a positive binary32 magnitude and the position
	// of the decimal point within them. Base-10000 limbs and bounded factors
	// keep every product inside a signed word, as in the BIOS original.
	private decimal(word: number): void {
		const d = this.digits;
		if (word === 0) { d[0] = ZERO; this.digitCount = 1; this.point = 1; return; }
		const exponent = word >>> 23;
		let coefficient = word & 0x7fffff, shift = -149;
		if (exponent !== 0) { coefficient |= 0x800000; shift = exponent - 150; }
		if ((coefficient & 0xffff) === 0) { coefficient >>>= 16; shift += 16; }
		if ((coefficient & 0xff) === 0) { coefficient >>>= 8; shift += 8; }
		if ((coefficient & 15) === 0) { coefficient >>>= 4; shift += 4; }
		if ((coefficient & 3) === 0) { coefficient >>>= 2; shift += 2; }
		if ((coefficient & 1) === 0) { coefficient >>>= 1; shift += 1; }
		let places = 0, remaining = shift;
		if (shift < 0) {
			places = -shift;
			remaining = places;
			while (remaining > 0 && coefficient <= 429496729) { coefficient *= 5; remaining -= 1; }
		} else if (shift < 31 && coefficient <= (0x7fffffff >>> shift)) {
			coefficient <<= shift;
			remaining = 0;
		}
		if (remaining === 0) {
			let n = 0;
			for (let v = coefficient; v !== 0; v = Math.floor(v / 10)) n += 1;
			for (let i = n - 1, v = coefficient; i >= 0; --i, v = Math.floor(v / 10)) d[i] = ZERO + v % 10;
			this.digitCount = n;
			this.point = n - places;
			return;
		}
		const limbs = this.limbs;
		limbs[0] = coefficient % 10000;
		limbs[1] = Math.floor(coefficient / 10000) % 10000;
		limbs[2] = Math.floor(coefficient / 100000000);
		let count = limbs[2] !== 0 ? 3 : limbs[1] !== 0 ? 2 : 1;
		while (remaining > 0) {
			let step = remaining, factor: number;
			if (shift < 0) {
				if (step > 7) step = 7;
				factor = POWERS_FIVE[step];
			} else {
				if (step > 17) step = 17;
				factor = 1 << step;
			}
			let carry = 0;
			for (let i = 0; i < count; ++i) {
				const product = limbs[i] * factor + carry;
				limbs[i] = product % 10000;
				carry = Math.floor(product / 10000);
			}
			while (carry !== 0) {
				limbs[count++] = carry % 10000;
				carry = Math.floor(carry / 10000);
			}
			remaining -= step;
		}
		let top = limbs[count - 1];
		const head = top >= 1000 ? 4 : top >= 100 ? 3 : top >= 10 ? 2 : 1;
		for (let i = head - 1; i >= 0; --i, top = Math.floor(top / 10)) d[i] = ZERO + top % 10;
		let n = head;
		for (let index = count - 2; index >= 0; --index, n += 4) {
			let limb = limbs[index];
			for (let i = 3; i >= 0; --i, limb = Math.floor(limb / 10)) d[n + i] = ZERO + limb % 10;
		}
		this.digitCount = n;
		this.point = n - places;
	}

	// rounded_prefix: keep `keep` digits, half to even on the exact digits.
	private roundTo(keep: number): void {
		const d = this.digits, n = this.digitCount;
		if (keep >= n) return;
		if (keep < 0) { d[0] = ZERO; this.digitCount = 1; return; }
		const next = d[keep];
		let up = next > 53;
		if (next === 53) {
			up = keep > 0 && (d[keep - 1] & 1) !== 0;
			if (!up) for (let i = keep + 1; i < n; ++i) if (d[i] !== ZERO) { up = true; break; }
		}
		if (!up) {
			if (keep === 0) { d[0] = ZERO; this.digitCount = 1; } else this.digitCount = keep;
			return;
		}
		let index = keep;
		while (index > 0 && d[index - 1] === 57) index -= 1;
		if (index === 0) {
			d[0] = 49;
			d.fill(ZERO, 1, keep + 1);
			this.digitCount = keep + 1;
			return;
		}
		d[index - 1] += 1;
		d.fill(ZERO, index, keep);
		this.digitCount = keep;
	}

	private putChars(code: number, count: number): void {
		if (count <= 0) return;
		this.text.fill(code, this.textLength, this.textLength + count);
		this.textLength += count;
	}

	private putDigits(first: number, count: number): void {
		if (count <= 0) return;
		this.text.set(this.digits.subarray(first, first + count), this.textLength);
		this.textLength += count;
	}

	private fixed(point: number, precision: number, alternate: boolean): void {
		const n = this.digitCount;
		const dot = precision > 0 || alternate;
		let fraction = 0;
		if (point <= 0) {
			this.putChars(ZERO, 1);
			if (dot) this.putChars(46, 1);
			if (precision > 0) { fraction = n - point; this.putChars(ZERO, -point); this.putDigits(0, n); }
		} else if (point >= n) {
			this.putDigits(0, n);
			this.putChars(ZERO, point - n);
			if (dot) this.putChars(46, 1);
		} else {
			this.putDigits(0, point);
			if (dot) this.putChars(46, 1);
			if (precision > 0) { fraction = n - point; this.putDigits(point, fraction); }
		}
		if (precision > 0) this.putChars(ZERO, precision - fraction);
	}

	// The unsigned text of a number goes to `text`. Bit 0 of the result is
	// the sign bit, bit 1 marks inf and nan.
	private float(value: Value, specifier: number, precision: number, alternate: boolean): number {
		const tag = valueTag(value);
		let bits: number;
		if (tag === ValueTag.Integer) bits = numberToF32Bits(asInteger(value));
		else if (tag === ValueTag.Float) bits = valuePayload(value);
		else throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		const sign = bits >>> 31, magnitude = bits & 0x7fffffff, upper = specifier === 69 || specifier === 71;
		this.textLength = 0;
		if (magnitude >= 0x7f800000) {
			const name = magnitude > 0x7f800000 ? (upper ? 'NAN' : 'nan') : (upper ? 'INF' : 'inf');
			for (let i = 0; i < 3; ++i) this.text[i] = name.charCodeAt(i);
			this.textLength = 3;
			return sign | 2;
		}
		this.decimal(magnitude);
		if (specifier === 102) {
			const keep = this.point + precision;
			if (keep < this.digitCount) {
				this.roundTo(keep);
				this.point = this.digitCount - precision;
			}
			this.fixed(this.point, precision, alternate);
			return sign;
		}
		const general = specifier === 103 || specifier === 71;
		let significant = general ? (precision === 0 ? 1 : precision) : precision + 1;
		this.roundTo(significant);
		if (this.digitCount > significant) {
			this.point += 1;
			this.digitCount = significant;
		}
		const requested = significant;
		if (general && !alternate) {
			let last = this.digitCount;
			while (last > 1 && this.digits[last - 1] === ZERO) last -= 1;
			this.digitCount = last;
			significant = last;
		}
		let exponent = this.point - 1;
		if (general && exponent >= -4 && exponent < requested) {
			const places = significant - this.point;
			this.fixed(this.point, places < 0 ? 0 : places, alternate);
			return sign;
		}
		this.fixed(1, significant - 1, alternate);
		this.putChars(upper ? 69 : 101, 1);
		this.putChars(exponent < 0 ? 45 : 43, 1);
		if (exponent < 0) exponent = -exponent;
		// A binary32 decimal exponent has at most two digits.
		this.putChars(ZERO + Math.floor(exponent / 10), 1);
		this.putChars(ZERO + exponent % 10, 1);
		return sign;
	}

	// unsigned_to_base into the digit scratch.
	private integerDigits(magnitude: number, base: number, upper: boolean): void {
		const d = this.digits;
		if (magnitude === 0) { d[0] = ZERO; this.digitCount = 1; return; }
		let n = 0;
		for (let v = magnitude; v !== 0; v = Math.floor(v / base)) n += 1;
		for (let i = n - 1, v = magnitude; i >= 0; --i, v = Math.floor(v / base)) {
			const digit = v % base;
			d[i] = digit < 10 ? ZERO + digit : (upper ? 55 : 87) + digit;
		}
		this.digitCount = n;
	}

	private integer(value: Value): number {
		const n = libraryToInteger(value, this.strings);
		if (n === null) this.fail('integer expected');
		return n;
	}

	private quoted(value: Value): void {
		const tag = valueTag(value);
		if (tag !== ValueTag.String) {
			if (tag > ValueTag.String) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
			this.putText(tag === ValueTag.Float ? formatFloatLiteral(valuePayload(value))
				: tag === ValueTag.Integer && valuePayload(value) === 0x80000000 ? '0x80000000' : valueToByteString(value, this.strings),
				'', 0, -1, false, false);
			return;
		}
		const view = this.source;
		this.strings.bindView(valuePayload(value), view);
		const raw = view.bytes, start = view.byteOffset, n = view.byteLength;
		this.reserve(2 + 4 * n);
		const out = this.output;
		out.bytes[out.byteLength++] = 34;
		for (let i = 0; i < n; ++i) {
			const code = raw[start + i];
			if (code >= 32 && code !== 127 && code !== 92 && code !== 34) { out.bytes[out.byteLength++] = code; continue; }
			out.bytes[out.byteLength++] = 92;
			if (code === 10 || code === 92 || code === 34) { out.bytes[out.byteLength++] = code; continue; }
			const next = i + 1 < n ? raw[start + i + 1] : -1;
			const padded = next >= ZERO && next <= 57;
			if (padded || code >= 100) out.bytes[out.byteLength++] = ZERO + Math.floor(code / 100);
			if (padded || code >= 10) out.bytes[out.byteLength++] = ZERO + Math.floor(code / 10) % 10;
			out.bytes[out.byteLength++] = ZERO + code % 10;
		}
		out.bytes[out.byteLength++] = 34;
	}

	// A table whose metatable has __tostring is shown by calling it.
	private toStringMethod(value: Value): Value {
		if (valueTag(value) !== ValueTag.Table) return valueNil();
		const tables = this.heap.tables, meta = tables.metatableAddress(valuePayload(value));
		return meta ? tables.getStringKey(meta, this.toStringKey) : valueNil();
	}

	// tostring without a method, then %s checks, precision and padding.
	private presentation(value: Value, width: number, precision: number, left: boolean, modified: boolean): void {
		const tag = valueTag(value);
		if (tag === ValueTag.String) {
			const view = this.source;
			this.strings.bindView(valuePayload(value), view);
			let n = view.byteLength;
			if (modified) for (let i = 0; i < n; ++i) if (view.bytes[view.byteOffset + i] === 0) this.fail('string contains zeros');
			if (precision >= 0 && precision < n) n = precision;
			this.putField(view.bytes, view.byteOffset, n, 0, 0, width, left, false);
			return;
		}
		if (tag < ValueTag.String) {
			this.putText(valueToByteString(value, this.strings), '', width, precision, left, modified);
			return;
		}
		let name = valueNil();
		if (tag === ValueTag.Table) {
			const tables = this.heap.tables, meta = tables.metatableAddress(valuePayload(value));
			if (meta) name = tables.getStringKey(meta, this.nameKey);
		}
		this.putText(valueTag(name) === ValueTag.String ? this.strings.bytes(valuePayload(name)) : valueTypeNameForLuaTag(tag),
			': 0x' + valuePayload(value).toString(16), width, precision, left, modified);
	}

	// A width or precision field of at most two digits at the cursor; -1 if none.
	private field(format: Uint8Array, start: number, size: number): number {
		let cursor = this.cursor;
		const first = cursor < size ? format[start + cursor] - ZERO : -1;
		if (first < 0 || first > 9) return -1;
		cursor += 1;
		const second = cursor < size ? format[start + cursor] - ZERO : -1;
		if (second < 0 || second > 9) { this.cursor = cursor; return first; }
		this.cursor = cursor + 1;
		return first * 10 + second;
	}

	/**
	 * (template, resume position, consumed arguments, buffer, converted, ...values).
	 * Returns the string, or (buffer, method, value, position, consumed) when a
	 * %s value has a __tostring method; the BIOS calls it and resumes there.
	 */
	public run(args: BuiltinArgsView, out: BuiltinResults): void {
		const { registers, base, length } = args, strings = this.strings;
		const templateId = libraryString(length > 0 ? registers.get(base) : valueNil(), strings);
		const resume = length > 1 ? registers.get(base + 1) : valueNil();
		const resumed = !isNil(resume);
		let index = resumed ? libraryInteger(resume, strings) - 1 : 0;
		let argumentIndex = resumed ? libraryInteger(registers.get(base + 2), strings) : 0;
		const buffer = length > 3 ? registers.get(base + 3) : valueNil();
		if (!isNil(buffer) && valueTag(buffer) !== ValueTag.Buffer) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		let box = isNil(buffer) ? 0 : valuePayload(buffer);
		let converted = resumed ? valueString(libraryString(length > 4 ? registers.get(base + 4) : valueNil(), strings)) : valueNil();
		const argCount = length > VALUE_ARGUMENTS ? length - VALUE_ARGUMENTS : 0;
		const view = this.template;
		strings.bindView(templateId, view);
		const format = view.bytes, start = view.byteOffset, size = view.byteLength;
		const output = this.output;
		output.byteLength = 0;
		while (index < size) {
			if (format[start + index] !== PERCENT) {
				let end = index + 1;
				while (end < size && format[start + end] !== PERCENT) end += 1;
				this.putField(format, start + index, end - index, 0, 0, -1, false, false);
				index = end;
				continue;
			}
			if (index === size - 1) this.fail('string.format incomplete format specifier.');
			if (format[start + index + 1] === PERCENT) {
				this.putField(format, start + index, 1, 0, 0, -1, false, false);
				index += 2;
				continue;
			}
			let cursor = index + 1;
			let left = false, plus = false, space = false, zero = false, alternate = false;
			for (; cursor < size; ++cursor) {
				const flag = format[start + cursor];
				if (flag === 45) left = true;
				else if (flag === 43) plus = true;
				else if (flag === 32) space = true;
				else if (flag === ZERO) zero = true;
				else if (flag === 35) alternate = true;
				else break;
			}
			this.cursor = cursor;
			const width = this.field(format, start, size);
			let precision = -1;
			if (this.cursor < size && format[start + this.cursor] === 46) {
				this.cursor += 1;
				precision = this.field(format, start, size);
				if (precision < 0) precision = 0;
			}
			cursor = this.cursor;
			if (cursor >= size) this.fail('string.format incomplete format specifier.');
			const specifier = format[start + cursor];
			argumentIndex += 1;
			if (argumentIndex > argCount) this.fail('string.format: missing value');
			const value = registers.get(base + VALUE_ARGUMENTS + argumentIndex - 1);
			const modified = cursor !== index + 1;
			if (specifier === 115) { // s
				let shown = value;
				if (!isNil(converted)) { shown = converted; converted = valueNil(); }
				else {
					const method = this.toStringMethod(value);
					if (!isNil(method)) {
						if (output.byteLength) box = appendJoinBuffer(this.heap, box, output, method, value);
						out.push(box ? valueFromTag(ValueTag.Buffer, box) : valueNil());
						out.push(method);
						out.push(value);
						out.push(valueInteger(index + 1));
						out.push(valueInteger(argumentIndex - 1));
						return;
					}
				}
				if (plus || space || zero || alternate) this.fail('invalid string format');
				this.presentation(shown, width, precision, left, modified);
			} else if (specifier === 99) { // c
				if (plus || space || zero || alternate || precision >= 0) this.fail('invalid character format');
				this.text[0] = this.integer(value) & 255;
				this.putField(this.text, 0, 1, 0, 0, width, left, false);
			} else if (specifier === 100 || specifier === 105 || specifier === 117 || specifier === 111 || specifier === 120 || specifier === 88) {
				const unsigned = specifier === 117 || specifier === 111 || specifier === 120 || specifier === 88;
				if ((unsigned && (plus || space)) || (alternate && (!unsigned || specifier === 117))) this.fail('invalid integer format');
				const integer = this.integer(value);
				const negative = !unsigned && integer < 0;
				const sign = specifier === 100 || specifier === 105 ? (negative ? 45 : plus ? 43 : space ? 32 : 0) : 0;
				const magnitude = negative ? -integer >>> 0 : integer >>> 0;
				this.integerDigits(magnitude, specifier === 111 ? 8 : specifier === 120 || specifier === 88 ? 16 : 10, specifier === 88);
				const d = this.digits;
				let count = this.digitCount;
				if (precision >= 0) {
					if (count < precision) {
						d.copyWithin(precision - count, 0, count);
						d.fill(ZERO, 0, precision - count);
						count = precision;
					}
					if (precision === 0 && magnitude === 0) count = 0;
				}
				let prefix = 0;
				if (alternate) {
					if (specifier !== 111) { if (magnitude !== 0) prefix = specifier; }
					else if (count === 0 || d[0] !== ZERO) {
						d.copyWithin(1, 0, count);
						d[0] = ZERO;
						count += 1;
					}
				}
				this.putField(d, 0, count, sign, prefix, width, left, zero && precision < 0);
			} else if (specifier === 102 || specifier === 101 || specifier === 69 || specifier === 103 || specifier === 71) {
				const number = valueTag(value) === ValueTag.String ? strings.number(valuePayload(value)) : value;
				const flags = this.float(number, specifier, precision < 0 ? 6 : precision, alternate);
				const sign = (flags & 1) !== 0 ? 45 : plus ? 43 : space ? 32 : 0;
				this.putField(this.text, 0, this.textLength, sign, 0, width, left, zero && (flags & 2) === 0);
			} else if (specifier === 113) { // q
				if (modified) this.fail('%q cannot have modifiers');
				this.quoted(value);
			} else this.fail(`string.format unsupported format specifier '%${String.fromCharCode(specifier)}'.`);
			index = cursor + 1;
		}
		out.push(valueString(box ? finishJoinBuffer(this.heap, strings, box, output) : strings.internBytes(output)));
	}
}
