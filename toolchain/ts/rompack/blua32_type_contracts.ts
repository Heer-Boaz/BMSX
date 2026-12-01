import { readLE32, writeLE32 } from '../../../machine/ts/common/endian';
import { utf8FatalDecoder } from '../../../machine/ts/common/serializer/binencoder';
import { MAIN_RAM_SIZE } from '../../../machine/ts/spec/bmsx/memory_map';
import { Blua32ManifestKind, Blua32TypeRefKind as Kind, BLUA32_TYPE_NULLABLE } from '../../../machine/ts/spec/blua32/type_format';
import { recordTypeName, type ProgramRecordType, type ProgramRecordTypeRef } from '../lua/compiler/record_types';

const encoder = new TextEncoder();
const align = (value: number, alignment: number): number => Math.ceil(value / alignment) * alignment;

export type Blua32ContractEntry = {
	readonly kind: Blua32ManifestKind.ExportType | Blua32ManifestKind.ImportType;
	readonly name: string;
	readonly ownerDomain: 0 | 1;
	readonly contractBytes: Uint8Array;
};

export function blua32BytesEqual(a: Uint8Array, b: Uint8Array): boolean {
	if (a.byteLength !== b.byteLength) return false;
	for (let i = 0; i < a.byteLength; ++i) if (a[i] !== b[i]) return false;
	return true;
}

function compareBytes(a: Uint8Array, b: Uint8Array): number {
	for (let i = 0, end = Math.min(a.length, b.length); i < end; ++i)
		if (a[i] !== b[i]) return a[i] - b[i];
	return a.length - b.length;
}

export function blua32Utf8Order(a: string, b: string): number {
	return compareBytes(encoder.encode(a), encoder.encode(b));
}

function nameBytes(name: string, empty = false): Uint8Array {
	const bytes = encoder.encode(name);
	if ((!empty && bytes.length === 0) || utf8FatalDecoder.decode(bytes) !== name)
		throw new Error('BLua32 contract name is not canonical UTF-8.');
	return bytes;
}

class ContractWriter {
	private offset = 0;
	private bytes = new Uint8Array(128);
	private reserve(count: number): void {
		const required = this.offset + count;
		if (required <= this.bytes.length) return;
		const next = new Uint8Array(Math.max(required, this.bytes.length * 2));
		next.set(this.bytes); this.bytes = next;
	}
	public word(value: number): void {
		if (!Number.isInteger(value) || value < 0 || value > 0xffffffff)
			throw new Error('BLua32 contract word is outside u32.');
		this.reserve(4); writeLE32(this.bytes, this.offset, value); this.offset += 4;
	}
	public payload(bytes: Uint8Array): void {
		const count = align(bytes.length, 4);
		this.reserve(count); this.bytes.set(bytes, this.offset); this.offset += count;
	}
	public finish(): Uint8Array { return this.bytes.slice(0, this.offset); }
}

class ContractReader {
	public offset = 0;
	public constructor(private readonly bytes: Uint8Array) {}
	public word(): number {
		if (this.offset > this.bytes.length - 4) throw new Error('Truncated BLua32 contract.');
		const value = readLE32(this.bytes, this.offset); this.offset += 4; return value;
	}
	public payload(count: number): Uint8Array {
		const extent = align(count, 4);
		if (count < 0 || extent > this.bytes.length - this.offset) throw new Error('Truncated BLua32 contract payload.');
		const result = this.bytes.subarray(this.offset, this.offset + count);
		for (let i = count; i < extent; ++i) if (this.bytes[this.offset + i] !== 0)
			throw new Error('BLua32 contract padding is not zero.');
		this.offset += extent; return result;
	}
	public name(count: number, empty = false): string {
		const value = utf8FatalDecoder.decode(this.payload(count));
		if (!empty && value.length === 0) throw new Error('BLua32 contract name is empty.');
		return value;
	}
	public count(count: number, minimumBytes: number): void {
		if (count > Math.floor((this.bytes.length - this.offset) / minimumBytes))
			throw new Error('BLua32 contract count exceeds its payload.');
	}
	public finish(): void {
		if (this.offset !== this.bytes.length) throw new Error('Trailing BLua32 contract bytes.');
	}
}

function writeTypeRef(writer: ContractWriter, ref: ProgramRecordTypeRef): void {
	const name = nameBytes(ref.name, true);
	writer.word(ref.kind >>> 0); writer.word(name.length); writer.payload(name);
}

function readTypeRef(reader: ContractReader): ProgramRecordTypeRef {
	const kind = reader.word(), name = reader.name(reader.word(), true);
	return { kind, name };
}

export function encodeBlua32TypeContract(type: ProgramRecordType): Uint8Array {
	const writer = new ContractWriter();
	writer.word(type.descriptorKind); writer.word(type.bodyBytes); writer.word(type.alignment); writer.word(type.stride);
	writer.word(type.fields.length); writer.word(type.edges.length);
	if (type.descriptorKind === 2) writeTypeRef(writer, type.elementType!);
	for (const field of type.fields) {
		const name = nameBytes(field.name);
		writer.word(name.length); writer.word(field.offset); writer.word(0);
		writer.payload(name); writeTypeRef(writer, field.type);
	}
	for (const edge of type.edges) { writer.word(edge.offset); writer.word(edge.kind); }
	return writer.finish();
}

export function decodeBlua32TypeContract(name: string, bytes: Uint8Array, exported: boolean): ProgramRecordType {
	const reader = new ContractReader(bytes);
	const descriptorKind = reader.word();
	if (descriptorKind !== 1 && descriptorKind !== 2 && descriptorKind !== 5) throw new Error('Unsupported managed descriptor kind.');
	const bodyBytes = reader.word(), alignment = reader.word(), stride = reader.word();
	const fieldCount = reader.word(), edgeCount = reader.word();
	const elementType = descriptorKind === 2 ? readTypeRef(reader) : undefined;
	reader.count(fieldCount, 20);
	const fields: ProgramRecordType['fields'][number][] = [];
	for (let i = 0; i < fieldCount; ++i) {
		const length = reader.word(), offset = reader.word(), flags = reader.word();
		if (flags !== 0) throw new Error('BLua32 field flags are reserved.');
		const fieldName = reader.name(length), type = readTypeRef(reader);
		fields.push({ name: fieldName, offset, type });
	}
	reader.count(edgeCount, 8);
	const edges: ProgramRecordType['edges'][number][] = [];
	for (let i = 0; i < edgeCount; ++i) {
		const offset = reader.word(), kind = reader.word();
		if (kind > 255) throw new Error('BLua32 edge reserved bytes are not zero.');
		edges.push({ offset, kind });
	}
	reader.finish();
	return { name, descriptorKind, bodyBytes, alignment, stride, fields, edges, exported,
		...(elementType === undefined ? {} : { elementType }) };
}

export function encodeBlua32ContractManifest(entries: readonly Blua32ContractEntry[]): Uint8Array {
	const named = entries.map(entry => ({ entry, name: nameBytes(entry.name) }));
	named.sort((a, b) => compareBytes(a.name, b.name));
	const writer = new ContractWriter();
	writer.word(named.length);
	let previous: Uint8Array | undefined;
	for (const { entry, name } of named) {
		if (previous !== undefined && compareBytes(previous, name) >= 0)
			throw new Error('BLua32 contract symbols must be unique.');
		previous = name;
		writer.word(entry.kind); writer.word(name.length); writer.word(entry.contractBytes.length); writer.word(entry.ownerDomain);
		writer.payload(name); writer.payload(entry.contractBytes);
	}
	return writer.finish();
}

export function decodeBlua32ContractManifest(bytes: Uint8Array): Blua32ContractEntry[] {
	const reader = new ContractReader(bytes), count = reader.word();
	reader.count(count, 16);
	const entries: Blua32ContractEntry[] = [];
	let previous: Uint8Array | undefined;
	for (let i = 0; i < count; ++i) {
		const kind = reader.word(), nameCount = reader.word(), contractCount = reader.word(), ownerDomain = reader.word();
		if (kind !== Blua32ManifestKind.ExportType && kind !== Blua32ManifestKind.ImportType)
			throw new Error('Unsupported managed manifest entry kind.');
		if (ownerDomain !== 0 && ownerDomain !== 1) throw new Error('Invalid BLua32 contract owner domain.');
		const rawName = reader.payload(nameCount), name = utf8FatalDecoder.decode(rawName);
		if (name.length === 0 || previous !== undefined && compareBytes(previous, rawName) >= 0)
			throw new Error('BLua32 contract names are not strictly UTF-8 sorted.');
		previous = rawName;
		const contractBytes = reader.payload(contractCount);
		decodeBlua32TypeContract(name, contractBytes, kind === Blua32ManifestKind.ExportType);
		entries.push({ kind, name, ownerDomain, contractBytes });
	}
	reader.finish(); return entries;
}

/** Source and imported schemas use the same physical layout proof. */
export function validateBlua32TypeLayouts(types: readonly ProgramRecordType[]): void {
	const named = new Map<string, ProgramRecordType>();
	for (const type of types) {
		nameBytes(type.name);
		if (named.has(type.name)) throw new Error('Duplicate nominal BLua32 type.');
		named.set(type.name, type);
	}
	const state = new Map<string, number>();
	const validate = (type: ProgramRecordType): void => {
		const status = state.get(type.name);
		if (status === 2) return;
		if (status === 1) throw new Error('Recursive inline BLua32 layout.');
		state.set(type.name, 1);
		if (type.descriptorKind !== 1 && type.descriptorKind !== 2 && type.descriptorKind !== 5
			|| !Number.isInteger(type.bodyBytes) || type.bodyBytes < 0 || type.bodyBytes > MAIN_RAM_SIZE)
			throw new Error('Invalid managed type body or kind.');
		let cursor = 0, alignment = 1;
		const names = new Set<string>(), expected: { offset: number; kind: number }[] = [];
		const storage = (ref: ProgramRecordTypeRef): { width: number; alignment: number; edges: readonly { offset: number; kind: number }[] } => {
			const nullable = (ref.kind & BLUA32_TYPE_NULLABLE) !== 0, kind = ref.kind & ~BLUA32_TYPE_NULLABLE;
			if (nullable && kind !== Kind.String && kind !== Kind.Table && kind !== Kind.Thread && kind !== Kind.Record && kind !== Kind.Array)
				throw new Error('Unsupported managed nullable type.');
			let width = 4, fieldAlignment = 4, edge = 0;
			let inline: ProgramRecordType | undefined;
			switch (kind) {
				case Kind.Bool: case Kind.I32: case Kind.U32: case Kind.F32: break;
				case Kind.String: edge = 5; break;
				case Kind.Table: edge = 6; break;
				case Kind.Thread: edge = 9; break;
				case Kind.Record: case Kind.Array: {
					const target = named.get(ref.name);
					if (target === undefined || target.descriptorKind !== (kind === Kind.Record ? 1 : 2))
						throw new Error('Unknown managed BLua32 reference type.');
					edge = kind === Kind.Record ? 13 : 14; break;
				}
				case Kind.Struct:
					inline = named.get(ref.name);
					if (inline === undefined || inline.descriptorKind !== 5) throw new Error('Unknown inline BLua32 struct field.');
					validate(inline); width = inline.bodyBytes; fieldAlignment = inline.alignment; break;
				case Kind.Value: width = 8; fieldAlignment = 8; edge = 255; break;
				default: throw new Error('Unsupported managed storage type.');
			}
			if (kind !== Kind.Record && kind !== Kind.Array && kind !== Kind.Struct && ref.name !== '')
				throw new Error('Primitive BLua32 TypeRef has a nominal name.');
			return { width, alignment: fieldAlignment, edges: inline !== undefined ? inline.edges : edge === 0 ? [] : [{ offset: 0, kind: edge }] };
		};
		if (type.descriptorKind === 2) {
			if (type.elementType === undefined || type.fields.length !== 0 || type.bodyBytes !== 16)
				throw new Error('Invalid BLua32 array descriptor.');
			const element = storage(type.elementType);
			if (type.name !== `array<${recordTypeName(type.elementType)}>` || type.stride !== align(element.width, element.alignment)
				|| type.alignment !== element.alignment)
				throw new Error('BLua32 array name, stride or alignment disagrees with its element.');
			for (const edge of element.edges) expected.push(edge);
		} else {
			if (type.elementType !== undefined || type.stride !== 0) throw new Error('Non-array BLua32 descriptor has element metadata.');
			for (const field of type.fields) {
				nameBytes(field.name);
				if (names.has(field.name)) throw new Error('Duplicate BLua32 field name.');
				names.add(field.name);
				const layout = storage(field.type);
				cursor = align(cursor, layout.alignment);
				if (field.offset !== cursor) throw new Error('BLua32 field offset disagrees with declared layout.');
				alignment = Math.max(alignment, layout.alignment);
				for (const nested of layout.edges) expected.push({ offset: cursor + nested.offset, kind: nested.kind });
				cursor += layout.width;
			}
			const bodyBytes = type.descriptorKind === 1 ? align(16 + cursor, 8) : align(cursor, alignment);
			if (type.bodyBytes !== bodyBytes || type.alignment !== alignment)
				throw new Error('BLua32 descriptor disagrees with its fields.');
		}
		if (type.edges.length !== expected.length) throw new Error('BLua32 trace edges disagree with its storage.');
		for (let i = 0; i < expected.length; ++i)
			if (type.edges[i].offset !== expected[i].offset || type.edges[i].kind !== expected[i].kind)
				throw new Error('BLua32 trace edges disagree with its fields.');
		state.set(type.name, 2);
	};
	for (const type of types) validate(type);
}

/** Private metadata is reachable through a public root, never an extra public import. */
export function blua32TypeClosure(types: readonly ProgramRecordType[], roots: readonly string[]): ProgramRecordType[] {
	const named = new Map(types.map(type => [type.name, type]));
	const seen = new Set<string>(), pending = roots.slice(), result: ProgramRecordType[] = [];
	while (pending.length !== 0) {
		const name = pending.pop()!;
		if (seen.has(name)) continue;
		const type = named.get(name);
		if (type === undefined) throw new Error('Incomplete BLua32 nominal type closure.');
		seen.add(name); result.push(type);
		for (const field of type.fields) if (field.type.name !== '') pending.push(field.type.name);
		if (type.elementType !== undefined && type.elementType.name !== '') pending.push(type.elementType.name);
	}
	result.sort((a, b) => blua32Utf8Order(a.name, b.name));
	return result;
}
