import { readLE32 } from '../../../machine/ts/common/endian';
import { StringPool } from '../../../machine/ts/machine/cpu/string_pool';
import { ValueTag, valueBool, valueFromTag, valueInteger, valueNil } from '../../../machine/ts/machine/cpu/value';
import type { Memory } from '../../../machine/ts/machine/memory/memory';
import { CART_READ_QUALIFIER, CART_ROM_BASE, SYSTEM_ROM_SIZE } from '../../../machine/ts/spec/bmsx/memory_map';
import { Blua32TypeRefKind as Kind, BLUA32_TYPE_NULLABLE, BLUA32_RECORD_HEADER_SIZE } from '../../../machine/ts/spec/blua32/type_format';
import { observeUnsigned, type ObservedValue } from './observed_value';

type FieldVisitor = (name: string, value: ObservedValue) => void;

/** Read the admitted descriptor of real managed records and arrays without executing guest code. */
export class ManagedRecords {
	private readonly strings: StringPool;
	public constructor(private readonly memory: Memory) { this.strings = new StringPool(memory); }
	public typeId(record: number): number { return this.memory.readRamRecordWord(record + 8); }
	public typeName(record: number): string { return this.descriptorName(this.typeId(record)); }
	public length(array: number): number { return this.memory.readRamRecordWord(array + 12); }
	/** Count flattened display fields from immutable descriptors, without reading payload values. */
	public fieldCount(record: number): number {
		const typeId = this.typeId(record);
		if (this.word(typeId) !== 2) return this.leafCount(typeId);
		const ref = this.word(typeId + 36), length = this.length(record);
		return (this.word(ref) & ~BLUA32_TYPE_NULLABLE) === Kind.Struct ? length * this.leafCount(this.word(ref + 4)) : length;
	}
	private word(address: number): number {
		const raw = address & 0x3fffffff;
		if (address < SYSTEM_ROM_SIZE) return readLE32(this.memory.systemRomStorage().bytes, address);
		if ((address & CART_READ_QUALIFIER) === 0 || raw < CART_ROM_BASE) throw new Error('Managed metadata address is not an immutable qualified TypeId.');
		return readLE32(this.memory.cartridgeController.romStorage(address >>> 31)!.bytes, raw - CART_ROM_BASE);
	}
	private name(address: number): string {
		// Metadata uses bus-qualified pointers; StringId retains only the socket bit.
		return this.strings.toString((address & ~CART_READ_QUALIFIER) >>> 0);
	}
	public descriptorName(typeId: number): string { return this.name(this.word(typeId + 24)); }
	private value(address: number, ref: number): ObservedValue {
		const kind = this.word(ref), word = this.memory.readRamRecordWord(address);
		if ((kind & BLUA32_TYPE_NULLABLE) !== 0 && word === 0) return valueNil();
		switch (kind & ~BLUA32_TYPE_NULLABLE) {
			case Kind.Bool: return valueBool(word !== 0);
			case Kind.I32: return valueFromTag(ValueTag.Integer, word);
			case Kind.U32: return observeUnsigned(word);
			case Kind.F32: return valueFromTag(ValueTag.Float, word);
			case Kind.String: return valueFromTag(ValueTag.String, word);
			case Kind.Table: return valueFromTag(ValueTag.Table, word);
			case Kind.Thread: return valueFromTag(ValueTag.Thread, word);
			case Kind.Record: return valueFromTag(ValueTag.Record, word);
			case Kind.Array: return valueFromTag(ValueTag.Array, word);
			case Kind.Value: return valueFromTag(this.memory.readRamRecordWord(address + 4), word);
			default: throw new Error('Managed field has no standalone Value representation.');
		}
	}
	/** Inline structs are visible as paths; no synthetic managed identity is made. */
	public visitFields(record: number, visitor: FieldVisitor, first = 0, last = Number.MAX_SAFE_INTEGER, stopAtLast = false): number {
		const typeId = this.typeId(record);
		return this.word(typeId) === 2 ? this.visitArray(record, typeId, visitor, first, last)
			: this.visitDescriptor(typeId, record + BLUA32_RECORD_HEADER_SIZE, '', visitor, first, last, 0, stopAtLast);
	}
	/** Pagination skips directly to the requested element, including flattened inline leaves. */
	private visitArray(array: number, typeId: number, visitor: FieldVisitor, first: number, last: number): number {
		const ref = this.word(typeId + 36), stride = this.word(typeId + 12), length = this.length(array);
		const inline = (this.word(ref) & ~BLUA32_TYPE_NULLABLE) === Kind.Struct;
		if (!inline) {
			for (let index = first, end = Math.min(last, length); index < end; ++index)
				visitor(`[${index + 1}]`, this.value(array + BLUA32_RECORD_HEADER_SIZE + index * stride, ref));
			return length;
		}
		const elementType = this.word(ref + 4), width = this.leafCount(elementType);
		if (width === 0) return 0;
		for (let element = Math.floor(first / width), end = Math.min(length, Math.ceil(last / width)); element < end; ++element)
			this.visitDescriptor(elementType, array + BLUA32_RECORD_HEADER_SIZE + element * stride, `[${element + 1}].`, visitor,
				first, last, element * width, true);
		return length * width;
	}
	private leafCount(typeId: number): number {
		const fields = this.word(typeId + 32), count = this.word(typeId + 28);
		let leaves = 0;
		for (let field = 0; field < count; ++field) {
			const ref = this.word(fields + field * 16 + 4);
			leaves += (this.word(ref) & ~BLUA32_TYPE_NULLABLE) === Kind.Struct ? this.leafCount(this.word(ref + 4)) : 1;
		}
		return leaves;
	}
	private visitDescriptor(typeId: number, payload: number, prefix: string, visitor: FieldVisitor,
		first: number, last: number, index: number, stopAtLast: boolean): number {
		const fields = this.word(typeId + 32), count = this.word(typeId + 28);
		for (let field = 0; field < count; ++field) {
			const entry = fields + field * 16, ref = this.word(entry + 4), kind = this.word(ref) & ~BLUA32_TYPE_NULLABLE;
			const address = payload + this.word(entry + 8), name = prefix + this.name(this.word(entry));
			if (kind === Kind.Struct) index = this.visitDescriptor(this.word(ref + 4), address, `${name}.`, visitor, first, last, index, stopAtLast);
			else { if (index >= first && index < last) visitor(name, this.value(address, ref)); ++index; }
			if (stopAtLast && index > last) return index;
		}
		return index;
	}
	/** Consume through an inline struct until the next materialized field value. */
	public readPath(record: number, parts: readonly string[], start: number): { value: ObservedValue; next: number } | undefined {
		let typeId = this.typeId(record), payload = record + BLUA32_RECORD_HEADER_SIZE;
		for (let index = start; index < parts.length; ++index) {
			if (this.word(typeId) === 2) {
				const array = payload - BLUA32_RECORD_HEADER_SIZE;
				if (parts[index] === 'length') return { value: valueInteger(this.length(array)), next: index + 1 };
				const written = parts[index], match = /^(?:\[(\d+)\]|(\d+))$/.exec(written);
				if (match === null) return { value: valueNil(), next: index + 1 };
				const element = Number(match[1] ?? match[2]);
				if (!Number.isSafeInteger(element) || element < 1 || element > this.length(array))
					return { value: valueNil(), next: index + 1 };
				const ref = this.word(typeId + 36), address = payload + (element - 1) * this.word(typeId + 12);
				if ((this.word(ref) & ~BLUA32_TYPE_NULLABLE) !== Kind.Struct) return { value: this.value(address, ref), next: index + 1 };
				typeId = this.word(ref + 4); payload = address; continue;
			}
			const fields = this.word(typeId + 32), count = this.word(typeId + 28);
			let found = false;
			for (let field = 0; field < count; ++field) {
				const entry = fields + field * 16;
				if (this.name(this.word(entry)) !== parts[index]) continue;
				const ref = this.word(entry + 4), address = payload + this.word(entry + 8);
				if ((this.word(ref) & ~BLUA32_TYPE_NULLABLE) !== Kind.Struct) return { value: this.value(address, ref), next: index + 1 };
				typeId = this.word(ref + 4); payload = address; found = true; break;
			}
			if (!found) return { value: valueNil(), next: index + 1 };
		}
		return undefined;
	}
}
