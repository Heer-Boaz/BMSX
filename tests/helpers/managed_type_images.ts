import assert from 'node:assert/strict';
import { writeLE32 } from '../../machine/ts/common/endian';
import { textToByteString } from '../../machine/ts/common/byte_string';
import { BLUA32_IMAGE_MAGIC, Blua32ConstantTag } from '../../machine/ts/spec/blua32/image_format';
import { Blua32TypeRefKind as Kind, BLUA32_TYPE_NULLABLE } from '../../machine/ts/spec/blua32/type_format';
import type { ProgramRecordType, ProgramTypeReference } from '../../toolchain/ts/lua/compiler/record_types';
import { recordTypeName } from '../../toolchain/ts/lua/compiler/record_types';
import { blua32TypeClosure } from '../../toolchain/ts/rompack/blua32_type_contracts';
import { bindBlua32ImageContracts, planBlua32TypeMetadata, type Blua32RecordTypeImport } from '../../toolchain/ts/rompack/blua32_type_metadata';
import { decodeBlua32Image, type Blua32ImageLayout } from '../../toolchain/ts/rompack/blua32_image';
import { Blua32RomStringLayout } from '../../toolchain/ts/rompack/blua32_rom_strings';

export const scalarType = (kind: number): ProgramTypeReference => ({ kind, name: '' });
export const namedType = (kind: number, name: string, nullable = false): ProgramTypeReference => ({ kind: nullable ? (kind | BLUA32_TYPE_NULLABLE) >>> 0 : kind, name });
export function arrayType(elementType: ProgramTypeReference, stride: number, alignment: number,
	edges: ProgramRecordType['edges'] = []): ProgramRecordType {
	return { name: `array<${recordTypeName(elementType)}>`, descriptorKind: 2, bodyBytes: 16, alignment, stride,
		elementType, fields: [], edges, exported: false };
}

const leaf: ProgramRecordType = { name: 'schema.leaf', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0,
	exported: false, fields: [{ name: 'id', offset: 0, type: scalarType(Kind.I32) }], edges: [] };
const chunk: ProgramRecordType = { name: 'schema.chunk', descriptorKind: 5, bodyBytes: 16, alignment: 8, stride: 0,
	exported: false, fields: [
		{ name: 'count', offset: 0, type: scalarType(Kind.I32) },
		{ name: 'leaf', offset: 4, type: namedType(Kind.Record, leaf.name, true) },
		{ name: 'payload', offset: 8, type: scalarType(Kind.Value) },
	], edges: [{ offset: 4, kind: 13 }, { offset: 8, kind: 255 }] };
const chunks = arrayType(namedType(Kind.Struct, chunk.name), 16, 8, chunk.edges);
const samples = arrayType(scalarType(Kind.I32), 4, 4);
const names = arrayType(namedType(Kind.String, '', true), 4, 4, [{ offset: 0, kind: 5 }]);
export const arraySystemTypes: ProgramRecordType[] = [leaf, chunk, chunks, samples, names,
	{ name: 'schema.root', descriptorKind: 1, bodyBytes: 32, alignment: 4, stride: 0, exported: true,
		fields: [{ name: 'samples', offset: 0, type: namedType(Kind.Array, samples.name) },
			{ name: 'chunks', offset: 4, type: namedType(Kind.Array, chunks.name) },
			{ name: 'names', offset: 8, type: namedType(Kind.Array, names.name) }],
		edges: [{ offset: 0, kind: 14 }, { offset: 4, kind: 14 }, { offset: 8, kind: 14 }] },
	{ name: 'schema.unrelated', descriptorKind: 1, bodyBytes: 16, alignment: 1, stride: 0, exported: true, fields: [], edges: [] },
];
const empty: ProgramRecordType = { name: 'cart.empty', descriptorKind: 5, bodyBytes: 0, alignment: 1, stride: 0, exported: false, fields: [], edges: [] };
const localLeaf = { ...leaf, name: 'cart.leaf' };
const leaves = arrayType(namedType(Kind.Record, localLeaf.name, true), 4, 4, [{ offset: 0, kind: 13 }]);
const nested = arrayType(namedType(Kind.Array, leaves.name, true), 4, 4, [{ offset: 0, kind: 14 }]);
const roots = arrayType(namedType(Kind.Record, 'schema.root'), 4, 4, [{ offset: 0, kind: 13 }]);
const emptyItems = arrayType(namedType(Kind.Struct, empty.name), 0, 1);
export const arrayCartTypes: ProgramRecordType[] = [empty, localLeaf, leaves, nested, roots, emptyItems,
	{ name: 'cart.root', descriptorKind: 1, bodyBytes: 40, alignment: 4, stride: 0, exported: true,
		fields: [leaves, nested, roots, emptyItems, samples].map((type, index) => ({ name: `items${index}`, offset: index * 4, type: namedType(Kind.Array, type.name) })),
		edges: [0, 4, 8, 12, 16].map(offset => ({ offset, kind: 14 })) },
];

const unsignedItems = arrayType(scalarType(Kind.U32), 4, 4);
export const bufferSystemTypes: ProgramRecordType[] = [unsignedItems,
	{ name: 'buffer<u32>', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0, exported: true,
		fields: [{ name: 'data', offset: 0, type: namedType(Kind.Array, unsignedItems.name) },
			{ name: 'length', offset: 4, type: scalarType(Kind.U32) }], edges: [{ offset: 0, kind: 14 }] },
];
export const bufferCartTypes: ProgramRecordType[] = [
	{ name: 'cart.unsigned_view', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0, exported: true,
		fields: [{ name: 'buffer', offset: 0, type: namedType(Kind.Record, 'buffer<u32>') },
			{ name: 'last', offset: 4, type: scalarType(Kind.U32) }], edges: [{ offset: 0, kind: 13 }] },
];

/** Complete current-format images for independent host/native/guest metadata admission. */
export function managedTypeImage(own: readonly ProgramRecordType[], address: number,
	imports: readonly Blua32RecordTypeImport[] = [], publicRoots: readonly string[] = []) {
	const requested = blua32TypeClosure(imports.map(entry => entry.type), publicRoots);
	const plan = planBlua32TypeMetadata(own, requested, imports, address, 144);
	const strings = new Blua32RomStringLayout(address + plan.endOffset, undefined);
	for (const type of own) { strings.add(textToByteString(type.name)); for (const field of type.fields) strings.add(textToByteString(field.name)); }
	const bucketOffset = strings.endAddress - address, bucketCount = strings.bucketCount();
	const bytes = new Uint8Array(bucketOffset + bucketCount * 4);
	strings.write(bytes, address, bucketOffset, bucketCount); plan.write(bytes, strings);
	writeLE32(bytes, 0, BLUA32_IMAGE_MAGIC); writeLE32(bytes, 4, bytes.length);
	for (const offset of [12, 28, 36, 52, 60, 80]) writeLE32(bytes, offset, address + 144);
	writeLE32(bytes, 56, plan.endOffset - 144); writeLE32(bytes, 44, address + bucketOffset); writeLE32(bytes, 48, bucketCount);
	writeLE32(bytes, 20, address + 116); writeLE32(bytes, 24, publicRoots.length === 0 ? 1 : 2);
	writeLE32(bytes, 116, plan.addresses.get(own.at(-1)!.name)!); writeLE32(bytes, 120, Blua32ConstantTag.TypeDescriptor);
	if (publicRoots.length !== 0) { writeLE32(bytes, 124, plan.addresses.get(publicRoots[0])!); writeLE32(bytes, 128, Blua32ConstantTag.TypeDescriptor); }
	for (const [offset, value] of [[92, plan.header.typeDirectoryAddress], [96, plan.header.typeCount],
		[108, plan.header.contractManifestAddress], [112, plan.header.contractManifestByteCount]]) writeLE32(bytes, offset, value);
	return decodeBlua32Image(bytes, address, (address) < 0x10000000 ? -1 : 0);
}

export function describeManagedTypeImage(image: Blua32ImageLayout, imports: readonly Blua32RecordTypeImport[]): Uint8Array {
	const records = bindBlua32ImageContracts(image, imports).types, parts: Uint8Array[] = [];
	const word = (value: number) => { const bytes = new Uint8Array(4); writeLE32(bytes, 0, value); parts.push(bytes); };
	word(image.header.typeDirectoryAddress); word(image.header.contractManifestAddress); word(records.length);
	for (let index = 0; index < records.length; ++index) {
		const record = records[index], physical = image.types[index], name = new TextEncoder().encode(record.type.name);
		word(record.address); word(name.length); parts.push(name); word(record.contractBytes.length); parts.push(record.contractBytes);
		word(physical.nameAddress); word(physical.fieldTableAddress); word(physical.edgeTableAddress); word(physical.fields.length);
		for (const field of physical.fields) { word(field.nameAddress); word(field.typeRefAddress); word(field.offset); word(field.type.kind); word(field.type.detail); }
		if (physical.descriptorKind === 2) { word(physical.elementTypeRefAddress); word(physical.elementType!.kind); word(physical.elementType!.detail); }
	}
	word(image.constants.length);
	for (const constant of image.constants) { assert.ok(constant && typeof constant === 'object' && constant.kind === 'type_descriptor'); word(constant.word); }
	return Buffer.concat(parts);
}

export function mutateImageWord(image: Blua32ImageLayout, offset: number, value: number): Uint8Array {
	const bytes = image.bytes.slice(); writeLE32(bytes, offset, value); return bytes;
}
export function imageOffset(image: Blua32ImageLayout, pointer: number): number { return (pointer & 0x3fffffff) - image.address; }
