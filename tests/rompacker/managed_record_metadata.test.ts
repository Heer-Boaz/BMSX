import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CART_READ_QUALIFIER, CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { textToByteString } from '../../machine/ts/common/byte_string';
import { readLE32, writeLE32 } from '../../machine/ts/common/endian';
import { Blua32TypeRefKind as Kind, BLUA32_TYPE_NULLABLE } from '../../machine/ts/spec/blua32/type_format';
import type { ProgramRecordType } from '../../toolchain/ts/lua/compiler/record_types';
import { Blua32RomStringLayout } from '../../toolchain/ts/rompack/blua32_rom_strings';
import { bindBlua32ImageContracts, bindBlua32TypeMetadata, planBlua32TypeMetadata, readBlua32TypeMetadata, assertRetainedBlua32Types,
	type Blua32RecordTypeImport } from '../../toolchain/ts/rompack/blua32_type_metadata';
import { encodeBlua32TypeContract, decodeBlua32TypeContract, validateBlua32TypeLayouts } from '../../toolchain/ts/rompack/blua32_type_contracts';
import { BLUA32_IMAGE_MAGIC, Blua32ConstantTag } from '../../machine/ts/spec/blua32/image_format';

const primitive = (kind: number) => ({ kind, name: '' });
const types: readonly ProgramRecordType[] = [
	{ name: 'model.vec', descriptorKind: 5, bodyBytes: 16, alignment: 8, stride: 0, exported: false,
		fields: [{ name: 'count', offset: 0, type: primitive(Kind.I32) }, { name: 'value', offset: 8, type: primitive(Kind.Value) }],
		edges: [{ offset: 8, kind: 255 }] },
	{ name: 'model.leaf', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0, exported: false,
		fields: [{ name: 'count', offset: 0, type: primitive(Kind.I32) }], edges: [] },
	{ name: 'model.row', descriptorKind: 1, bodyBytes: 40, alignment: 8, stride: 0, exported: true,
		fields: [{ name: 'position', offset: 0, type: { kind: Kind.Struct, name: 'model.vec' } },
			{ name: 'child', offset: 16, type: { kind: (Kind.Record | BLUA32_TYPE_NULLABLE) >>> 0, name: 'model.leaf' } },
			{ name: 'flag', offset: 20, type: primitive(Kind.Bool) }],
		edges: [{ offset: 8, kind: 255 }, { offset: 16, kind: 13 }] },
];

function image(own: readonly ProgramRecordType[], address = 4096, imports: readonly Blua32RecordTypeImport[] = [],
	requested = imports.map(entry => entry.type), socket: 0 | 1 = 0) {
	const plan = planBlua32TypeMetadata(own, requested, imports, address, 132);
	const strings = new Blua32RomStringLayout(address + plan.endOffset, undefined);
	for (const type of own) {
		strings.add(textToByteString(type.name));
		for (const field of type.fields) strings.add(textToByteString(field.name));
	}
	const bucketOffset = strings.endAddress - address, count = strings.bucketCount();
	const bytes = new Uint8Array(bucketOffset + 4 * count);
	strings.write(bytes, address, bucketOffset, count); plan.write(bytes, strings);
	writeLE32(bytes, 0, BLUA32_IMAGE_MAGIC); writeLE32(bytes, 4, bytes.length);
	writeLE32(bytes, 20, address + 116); writeLE32(bytes, 24, own.length === 0 ? 0 : imports.length === 0 ? 1 : 2);
	for (const [offset, value] of [[92, plan.header.typeDirectoryAddress], [96, plan.header.typeCount],
		[108, plan.header.contractManifestAddress], [112, plan.header.contractManifestByteCount]]) writeLE32(bytes, offset, value);
	if (own.length !== 0) { writeLE32(bytes, 120, Blua32ConstantTag.TypeDescriptor); writeLE32(bytes, 116, plan.addresses.get(own[0].name)!); }
	if (own.length !== 0 && imports.length !== 0) { writeLE32(bytes, 128, Blua32ConstantTag.TypeDescriptor); writeLE32(bytes, 124, imports[0].address); }
	return { bytes, address, header: plan.header, ...readBlua32TypeMetadata(bytes, address, plan.header, address < CART_ROM_BASE ? -1 : socket) };
}

test('type contracts round-trip exact nominal layouts including natural record and Value alignment', () => {
	validateBlua32TypeLayouts(types);
	for (const type of types) assert.deepEqual(decodeBlua32TypeContract(type.name, encodeBlua32TypeContract(type), type.exported), type);
	const encoded = image(types), bound = bindBlua32TypeMetadata(encoded, []).types;
	assert.deepEqual(bound.map(entry => entry.type), types);
	assert.equal(encoded.types[1].alignment, 4);
	assert.equal(encoded.types[0].fields[1].offset, 8);
	assert.equal(encoded.types[2].bodyBytes, 40);
	assert.equal(encoded.contractManifest.length, 1);
	assert.equal(encoded.contractManifest[0].name, 'model.row');
});

test('public type imports bind exact private inline and managed closure to System TypeIds', () => {
	const system = image(types), imports = bindBlua32TypeMetadata(system, []).types;
	const own: ProgramRecordType = { name: 'cart.owner', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0, exported: true,
		fields: [{ name: 'row', offset: 0, type: { kind: Kind.Record, name: 'model.row' } }], edges: [{ offset: 0, kind: 13 }] };
	const cart = image([own], CART_ROM_BASE + 4096, imports);
	assert.ok((cart.types[0].address & CART_READ_QUALIFIER) !== 0);
	assert.equal(cart.types[0].fields[0].type.detail, system.types[2].address);
	assert.deepEqual(bindBlua32TypeMetadata(cart, imports).types.map(entry => entry.type), [own]);
	assert.throws(() => image([own], CART_ROM_BASE + 4096, imports, [types[2]]), /closure|Unknown/);
	assert.throws(() => image([], CART_ROM_BASE + 4096, imports, [types[1]]), /closure/);
	const altered = cart.bytes.slice();
	const ref = (cart.types[0].fields[0].typeRefAddress & 0x3fffffff) - cart.address;
	writeLE32(altered, ref + 4, system.types[1].address);
	assert.throws(() => bindBlua32TypeMetadata(readBlua32TypeMetadata(altered, cart.address, cart.header, (cart.address) < 0x10000000 ? -1 : 0), imports).types, /public contract/);
});

test('empty inline structs remain zero-sized while recursive and malformed layouts are rejected', () => {
	const empty: ProgramRecordType = { name: 'model.empty', descriptorKind: 5, bodyBytes: 0, alignment: 1, stride: 0, fields: [], edges: [], exported: false };
	const record: ProgramRecordType = { name: 'model.empty_owner', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0, exported: true,
		fields: [{ name: 'empty', offset: 0, type: { kind: Kind.Struct, name: empty.name } }, { name: 'count', offset: 0, type: primitive(Kind.I32) }], edges: [] };
	assert.deepEqual(bindBlua32TypeMetadata(image([empty, record]), []).types.map(entry => entry.type), [empty, record]);
	assert.throws(() => validateBlua32TypeLayouts([{ ...empty, fields: [{ name: 'self', offset: 0, type: { kind: Kind.Struct, name: empty.name } }] }]), /Recursive/);
	assert.throws(() => validateBlua32TypeLayouts([types[0], { ...types[1], alignment: 8 }, types[2]]), /descriptor/);
	assert.throws(() => validateBlua32TypeLayouts([{ ...types[0], fields: [types[0].fields[0], { ...types[0].fields[1], offset: 4 }] }]), /offset/);
	assert.throws(() => validateBlua32TypeLayouts([{ ...types[1], fields: [types[1].fields[0], types[1].fields[0]] }]), /Duplicate/);
	const encoded = encodeBlua32TypeContract(types[1]), trailing = new Uint8Array(encoded.length + 4);
	trailing.set(encoded);
	assert.throws(() => decodeBlua32TypeContract(types[1].name, trailing, false), /Trailing/);
});

test('Hot Resume retains descriptor addresses and their exact transitive immutable metadata', () => {
	const before = image(types), after = image(types);
	assertRetainedBlua32Types(before, after);
	const changed = after.bytes.slice(), offset = (after.types[1].address & 0x3fffffff) - after.address;
	changed[offset + 4] ^= 8;
	assert.throws(() => assertRetainedBlua32Types(before, { ...after, bytes: changed }), /metadata/);
	assert.throws(() => assertRetainedBlua32Types(before, image(types, 8192)), /relocate/);
});

test('one immutable image binds distinct socket identities without copying or patching its bytes', () => {
	const system = image(types), imports = bindBlua32TypeMetadata(system, []).types;
	const own: ProgramRecordType[] = [
		{ ...types[1], name: 'cart.leaf', exported: false },
		{ name: 'cart.owner', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0, exported: true,
			fields: [{ name: 'local', offset: 0, type: { kind: Kind.Record, name: 'cart.leaf' } },
				{ name: 'system', offset: 4, type: { kind: Kind.Record, name: 'model.row' } }],
			edges: [{ offset: 0, kind: 13 }, { offset: 4, kind: 13 }] },
	];
	const original = image(own, CART_ROM_BASE + 4096, imports), snapshot = original.bytes.slice();
	const slot0 = readBlua32TypeMetadata(original.bytes, original.address, original.header, 0);
	const slot1 = readBlua32TypeMetadata(original.bytes, original.address, original.header, 1);
	assert.deepEqual(original.bytes, snapshot);
	assert.deepEqual(bindBlua32TypeMetadata(slot0, imports).types.map(entry => entry.type), own);
	assert.deepEqual(bindBlua32TypeMetadata(slot1, imports).types.map(entry => entry.type), own);
	assert.equal(slot1.types[0].address, (slot0.types[0].address | 0x80000000) >>> 0);
	assert.equal(slot1.types[1].fields[0].type.detail, slot1.types[0].address);
	assert.equal(slot1.types[1].fields[1].type.detail, system.types[2].address);
	assert.equal(readLE32(original.bytes, 116), slot0.types[0].address & 0x3fffffff);
	assert.equal(readLE32(original.bytes, 124), imports[0].address);
	assert.deepEqual(original.bytes, image(own, original.address, imports, imports.map(entry => entry.type), 1).bytes);
	const constants = [{ kind: 'type_descriptor' as const, word: slot1.types[0].address },
		{ kind: 'type_descriptor' as const, word: imports[0].address }];
	bindBlua32ImageContracts({ ...slot1, constants }, imports);
	assert.throws(() => bindBlua32ImageContracts({ ...slot1, constants: [{ kind: 'type_descriptor', word: 0x1000 }] }, imports), /constant/);
	const qualified = original.bytes.slice();
	writeLE32(qualified, original.header.typeDirectoryAddress - original.address, slot0.types[0].address);
	assert.throws(() => readBlua32TypeMetadata(qualified, original.address, original.header, 0), /socket-qualified/);
});
