import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CART_READ_QUALIFIER, CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { textToByteString } from '../../machine/ts/common/byte_string';
import { writeLE32 } from '../../machine/ts/common/endian';
import { Blua32TypeRefKind as Kind, BLUA32_TYPE_NULLABLE } from '../../machine/ts/spec/blua32/type_format';
import type { ProgramRecordType } from '../../toolchain/ts/lua/compiler/record_types';
import { Blua32RomStringLayout } from '../../toolchain/ts/rompack/blua32_rom_strings';
import { bindBlua32TypeMetadata, planBlua32TypeMetadata, readBlua32TypeMetadata, assertRetainedBlua32Types,
	type Blua32RecordTypeImport } from '../../toolchain/ts/rompack/blua32_type_metadata';
import { encodeBlua32TypeContract, decodeBlua32TypeContract, validateBlua32TypeLayouts } from '../../toolchain/ts/rompack/blua32_type_contracts';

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
	requested = imports.map(entry => entry.type)) {
	const plan = planBlua32TypeMetadata(own, requested, imports, address, 116);
	const strings = new Blua32RomStringLayout(address + plan.endOffset, undefined);
	for (const type of own) {
		strings.add(textToByteString(type.name));
		for (const field of type.fields) strings.add(textToByteString(field.name));
	}
	const bucketOffset = strings.endAddress - address, count = strings.bucketCount();
	const bytes = new Uint8Array(bucketOffset + 4 * count);
	strings.write(bytes, address, bucketOffset, count); plan.write(bytes, strings);
	return { bytes, address, header: plan.header, ...readBlua32TypeMetadata(bytes, address, plan.header) };
}

test('type contracts round-trip exact nominal layouts including natural record and Value alignment', () => {
	validateBlua32TypeLayouts(types);
	for (const type of types) assert.deepEqual(decodeBlua32TypeContract(type.name, encodeBlua32TypeContract(type), type.exported), type);
	const encoded = image(types), bound = bindBlua32TypeMetadata(encoded, []);
	assert.deepEqual(bound.map(entry => entry.type), types);
	assert.equal(encoded.types[1].alignment, 4);
	assert.equal(encoded.types[0].fields[1].offset, 8);
	assert.equal(encoded.types[2].bodyBytes, 40);
	assert.equal(encoded.contractManifest.length, 1);
	assert.equal(encoded.contractManifest[0].name, 'model.row');
});

test('public type imports bind exact private inline and managed closure to System TypeIds', () => {
	const system = image(types), imports = bindBlua32TypeMetadata(system, []);
	const own: ProgramRecordType = { name: 'cart.owner', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0, exported: true,
		fields: [{ name: 'row', offset: 0, type: { kind: Kind.Record, name: 'model.row' } }], edges: [{ offset: 0, kind: 13 }] };
	const cart = image([own], CART_ROM_BASE + 4096, imports);
	assert.ok((cart.types[0].address & CART_READ_QUALIFIER) !== 0);
	assert.equal(cart.types[0].fields[0].type.detail, system.types[2].address);
	assert.deepEqual(bindBlua32TypeMetadata(cart, imports).map(entry => entry.type), [own]);
	assert.throws(() => image([own], CART_ROM_BASE + 4096, imports, [types[2]]), /closure|Unknown/);
	assert.throws(() => image([], CART_ROM_BASE + 4096, imports, [types[1]]), /closure/);
	const altered = cart.bytes.slice();
	const ref = (cart.types[0].fields[0].typeRefAddress & 0x3fffffff) - cart.address;
	writeLE32(altered, ref + 4, system.types[1].address);
	assert.throws(() => bindBlua32TypeMetadata(readBlua32TypeMetadata(altered, cart.address, cart.header), imports), /public contract/);
});

test('empty inline structs remain zero-sized while recursive and malformed layouts are rejected', () => {
	const empty: ProgramRecordType = { name: 'model.empty', descriptorKind: 5, bodyBytes: 0, alignment: 1, stride: 0, fields: [], edges: [], exported: false };
	const record: ProgramRecordType = { name: 'model.empty_owner', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0, exported: true,
		fields: [{ name: 'empty', offset: 0, type: { kind: Kind.Struct, name: empty.name } }, { name: 'count', offset: 0, type: primitive(Kind.I32) }], edges: [] };
	assert.deepEqual(bindBlua32TypeMetadata(image([empty, record]), []).map(entry => entry.type), [empty, record]);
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
