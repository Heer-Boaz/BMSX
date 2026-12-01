import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { Blua32TypeRefKind as Kind, BLUA32_TYPE_NULLABLE } from '../../machine/ts/spec/blua32/type_format';
import { writeLE32 } from '../../machine/ts/common/endian';
import { decodeBlua32Image } from '../../toolchain/ts/rompack/blua32_image';
import { bindBlua32ImageTypes, assertRetainedBlua32Types } from '../../toolchain/ts/rompack/blua32_type_metadata';
import { blua32TypeClosure, decodeBlua32TypeContract, encodeBlua32TypeContract, validateBlua32TypeLayouts } from '../../toolchain/ts/rompack/blua32_type_contracts';
import { relocateBlua32ImageTypeReferences } from '../../machine/ts/rompack/blua32_type_relocation';
import { arraySystemTypes, arrayCartTypes, bufferSystemTypes, bufferCartTypes, arrayType, scalarType, namedType, managedTypeImage, imageOffset, mutateImageWord } from '../helpers/managed_type_images';

test('scalar, reference, nested and inline-struct array contracts have exact current layouts', () => {
	const simple = [Kind.Bool, Kind.I32, Kind.U32, Kind.F32].map(kind => arrayType(scalarType(kind), 4, 4));
	const dynamic = arrayType(scalarType(Kind.Value), 8, 8, [{ offset: 0, kind: 255 }]);
	const references = [[Kind.String, 5], [Kind.Table, 6], [Kind.Thread, 9]].map(([kind, edge]) => arrayType(namedType(kind, '', true), 4, 4, [{ offset: 0, kind: edge }]));
	for (const types of [simple, [dynamic, ...references], arraySystemTypes]) {
		validateBlua32TypeLayouts(types);
		for (const type of types) assert.deepEqual(decodeBlua32TypeContract(type.name, encodeBlua32TypeContract(type), type.exported), type);
		assert.deepEqual(bindBlua32ImageTypes(managedTypeImage(types, 4096), []).map(entry => entry.type), types);
	}
	const system = managedTypeImage(arraySystemTypes, 4096), imports = bindBlua32ImageTypes(system, []);
	const cart = managedTypeImage(arrayCartTypes, CART_ROM_BASE + 4096, imports, ['schema.root']);
	assert.deepEqual(bindBlua32ImageTypes(cart, imports).map(entry => entry.type), arrayCartTypes);
	assert.equal(cart.types.find(type => type.name === 'array<cart.empty>')!.stride, 0);
	assert.deepEqual(blua32TypeClosure(arraySystemTypes, ['schema.root']).map(type => type.name),
		['array<i32>', 'array<schema.chunk>', 'array<string?>', 'schema.chunk', 'schema.leaf', 'schema.root']);
});

test('array schema validation rejects false strides, edges, nullable scalars and nominal identities', () => {
	const ints = arrayType(scalarType(Kind.I32), 4, 4);
	for (const invalid of [{ ...ints, stride: 8 }, { ...ints, stride: 0 }, { ...ints, bodyBytes: 24 },
		{ ...ints, alignment: 8 }, { ...ints, name: 'array<f32>' }, { ...ints, edges: [{ offset: 0, kind: 13 }] },
		{ ...ints, elementType: undefined }, { ...ints, fields: [{ name: 'x', offset: 0, type: scalarType(Kind.I32) }] },
		arrayType(scalarType((Kind.I32 | BLUA32_TYPE_NULLABLE) >>> 0), 4, 4), arrayType(scalarType((Kind.U32 | BLUA32_TYPE_NULLABLE) >>> 0), 4, 4),
		arrayType(namedType(Kind.Record, 'unknown'), 4, 4, [{ offset: 0, kind: 13 }])])
		assert.throws(() => validateBlua32TypeLayouts([invalid]));
	const recursive = { name: 'recursive', descriptorKind: 5 as const, bodyBytes: 0, alignment: 1, stride: 0, exported: false,
		fields: [{ name: 'self', offset: 0, type: namedType(Kind.Struct, 'recursive') }], edges: [] };
	assert.throws(() => validateBlua32TypeLayouts([arrayType(namedType(Kind.Struct, 'recursive'), 0, 1), recursive]), /Recursive/);
	const malformed = encodeBlua32TypeContract(ints); writeLE32(malformed, 28, 0xffffffff);
	assert.throws(() => decodeBlua32TypeContract(ints.name, malformed, false), /Truncated/);
});

test('unsigned Buffer contracts retain the exact primitive and imported array types', () => {
	const system = managedTypeImage(bufferSystemTypes, 4096), imports = bindBlua32ImageTypes(system, []);
	assert.deepEqual(imports.map(entry => entry.type), bufferSystemTypes);
	const cart = managedTypeImage(bufferCartTypes, CART_ROM_BASE + 4096, imports, ['buffer<u32>']);
	assert.deepEqual(blua32TypeClosure(bufferSystemTypes, ['buffer<u32>']).map(type => type.name), ['array<u32>', 'buffer<u32>']);
	for (const slot of [0, 1] as const) {
		const mounted = decodeBlua32Image(relocateBlua32ImageTypeReferences(cart.bytes, cart.address, slot), cart.address);
		assert.deepEqual(bindBlua32ImageTypes(mounted, imports).map(entry => entry.type), bufferCartTypes);
		assert.equal(mounted.types[0].fields[0].type.detail, system.types[1].address);
		assert.equal(mounted.types[0].fields[1].type.kind, Kind.U32);
	}
	const array = system.types[0], buffer = system.types[1];
	for (const [offset, word] of [
		[imageOffset(system, array.elementTypeRefAddress), Kind.I32],
		[imageOffset(system, array.elementTypeRefAddress), (Kind.U32 | BLUA32_TYPE_NULLABLE) >>> 0],
		[imageOffset(system, array.elementTypeRefAddress) + 4, buffer.address],
		[imageOffset(system, buffer.fields[1].typeRefAddress), (Kind.U32 | BLUA32_TYPE_NULLABLE) >>> 0],
		[imageOffset(system, buffer.edgeTableAddress), 4],
	] as const) assert.throws(() => bindBlua32ImageTypes(decodeBlua32Image(mutateImageWord(system, offset, word), system.address), []));
});

test('array element TypeRefs retain exact System identity and relocate local descriptors in both sockets', () => {
	const system = managedTypeImage(arraySystemTypes, 4096), imports = bindBlua32ImageTypes(system, []);
	const cart = managedTypeImage(arrayCartTypes, CART_ROM_BASE + 4096, imports, ['schema.root']);
	for (const slot of [0, 1] as const) {
		const bytes = relocateBlua32ImageTypeReferences(cart.bytes, cart.address, slot), mounted = decodeBlua32Image(bytes, cart.address);
		assert.deepEqual(bindBlua32ImageTypes(mounted, imports).map(entry => entry.type), arrayCartTypes);
		const leaf = mounted.types.find(type => type.name === 'cart.leaf')!, leaves = mounted.types.find(type => type.name === 'array<cart.leaf?>')!;
		assert.equal(leaves.elementType!.detail, leaf.address);
		assert.equal(mounted.types.find(type => type.name === 'array<schema.root>')!.elementType!.detail,
			imports.find(entry => entry.type.name === 'schema.root')!.address);
		assertRetainedBlua32Types(mounted, decodeBlua32Image(bytes.slice(), cart.address));
		const changed = bytes.slice(); writeLE32(changed, imageOffset(mounted, leaves.elementTypeRefAddress), Kind.Record);
		assert.throws(() => assertRetainedBlua32Types(mounted, { ...mounted, bytes: changed }), /metadata/);
	}
});

test('physical array metadata rejects malformed extents and false element/edge contracts', () => {
	const system = managedTypeImage(arraySystemTypes, 4096), imports = bindBlua32ImageTypes(system, []);
	const cart = managedTypeImage(arrayCartTypes, CART_ROM_BASE + 4096, imports, ['schema.root']);
	const array = cart.types.find(type => type.name === 'array<cart.leaf?>')!, offset = imageOffset(cart, array.address), ref = imageOffset(cart, array.elementTypeRefAddress);
	const mutations: [number, number][] = [[offset + 4, 24], [offset + 8, 8], [offset + 12, 8], [offset + 28, 1],
		[offset + 36, 0], [offset + 36, array.elementTypeRefAddress + 2], [offset + 40, 1], [offset + 44, 1],
		[ref, Kind.I32], [ref, Kind.Array], [ref + 4, imports.find(entry => entry.type.name === 'schema.unrelated')!.address],
		[imageOffset(cart, array.edgeTableAddress) + 4, 14], [imageOffset(cart, array.edgeTableAddress), 4]];
	for (const [address, word] of mutations)
		assert.throws(() => bindBlua32ImageTypes(decodeBlua32Image(mutateImageWord(cart, address, word), cart.address), imports));
});
