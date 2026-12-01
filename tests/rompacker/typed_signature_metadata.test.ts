import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writeLE32 } from '../../machine/ts/common/endian';
import { textToByteString } from '../../machine/ts/common/byte_string';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { Blua32TypeRefKind as Kind, Blua32Effect as Effect } from '../../machine/ts/spec/blua32/type_format';
import type { ProgramRecordType } from '../../toolchain/ts/lua/compiler/record_types';
import type { ProgramSignature } from '../../toolchain/ts/lua/compiler/signature';
import { Blua32RomStringLayout } from '../../toolchain/ts/rompack/blua32_rom_strings';
import { bindBlua32TypeMetadata, planBlua32TypeMetadata, readBlua32TypeMetadata, assertRetainedBlua32Types,
	type Blua32RecordTypeImport, type Blua32SignatureImport } from '../../toolchain/ts/rompack/blua32_type_metadata';
import { decodeBlua32SignatureContract, encodeBlua32SignatureContract, expandedBlua32Effects, validateBlua32Signatures } from '../../toolchain/ts/rompack/blua32_signature_contracts';

const primitive = (kind: number) => ({ kind, name: '' });
const signature: ProgramSignature = { name: 'test.step', parameters: [primitive(Kind.U32)], results: [primitive(Kind.U32), primitive(Kind.Bool)],
	effects: Effect.ReadHeap, variadic: false, openResults: false, exported: true };
const cell: ProgramRecordType = { name: 'test.cell', descriptorKind: 4, bodyBytes: 24, alignment: 4, stride: 0, exported: false,
	fields: [{ name: 'value', offset: 0, type: primitive(Kind.U32) }], edges: [] };
const environment: ProgramRecordType = { name: 'test.environment', descriptorKind: 3, bodyBytes: 32, alignment: 4, stride: 0, exported: false,
	fields: [{ name: 'count', offset: 8, type: { kind: Kind.Record, name: cell.name } },
		{ name: 'next', offset: 12, type: { kind: Kind.Fn, name: signature.name } }],
	edges: [{ offset: 8, kind: 13 }, { offset: 12, kind: 16 }] };
const holder: ProgramRecordType = { name: 'test.holder', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0, exported: true,
	fields: [{ name: 'callback', offset: 0, type: { kind: Kind.Fn, name: signature.name } }], edges: [{ offset: 0, kind: 16 }] };

function image(types: readonly ProgramRecordType[], signatures: readonly ProgramSignature[], address = 4096,
	imports: readonly Blua32RecordTypeImport[] = [], signatureImports: readonly Blua32SignatureImport[] = []) {
	const plan = planBlua32TypeMetadata(types, imports.map(entry => entry.type), imports, address, 116,
		signatures, signatureImports.map(entry => entry.signature), signatureImports);
	const strings = new Blua32RomStringLayout(address + plan.endOffset, undefined);
	for (const type of types) { strings.add(textToByteString(type.name)); for (const field of type.fields) strings.add(textToByteString(field.name)); }
	const bucket = strings.endAddress - address, bucketCount = strings.bucketCount(), bytes = new Uint8Array(bucket + bucketCount * 4);
	strings.write(bytes, address, bucket, bucketCount); plan.write(bytes, strings);
	return { bytes, address, header: plan.header, ...readBlua32TypeMetadata(bytes, address, plan.header, (address) < 0x10000000 ? -1 : 0) };
}

test('typed signatures serialize exact contracts, effects and physical named references', () => {
	assert.deepEqual(decodeBlua32SignatureContract(signature.name, encodeBlua32SignatureContract(signature), true), signature);
	const encoded = image([cell, environment, holder], [signature]);
	const bound = bindBlua32TypeMetadata(encoded, []);
	assert.deepEqual(bound.types.map(entry => entry.type), [cell, environment, holder]);
	assert.deepEqual(bound.signatures.map(entry => entry.signature), [signature]);
	assert.equal(encoded.types[1].fields[1].type.detail, encoded.signatures[0].address);
	assert.equal(encoded.types[1].edges[1].kind, 16);
	assert.equal(encoded.signatures[0].parameters[0].kind, Kind.U32);
});

test('signature imports bind transitively through typed callable fields across images', () => {
	const system = image([holder], [signature]), imported = bindBlua32TypeMetadata(system, []);
	const cartHolder: ProgramRecordType = { ...holder, name: 'cart.holder', exported: false };
	const cart = image([cartHolder], [], CART_ROM_BASE + 4096, [], imported.signatures);
	const bound = bindBlua32TypeMetadata(cart, [], imported.signatures);
	assert.deepEqual(bound.types[0].type, cartHolder);
	assert.equal(cart.types[0].fields[0].type.detail, system.signatures[0].address);
	assert.throws(() => bindBlua32TypeMetadata(cart, [], [{ ...imported.signatures[0], contractBytes: new Uint8Array(16) }]), /signature import/);
});

test('signature corruption cannot pass header, exact reference or manifest binding checks', () => {
	const encoded = image([holder], [signature]), descriptor = encoded.signatures[0];
	const mutate = (address: number, value: number) => { const bytes = encoded.bytes.slice(); writeLE32(bytes, address - encoded.address, value); return bytes; };
	assert.throws(() => readBlua32TypeMetadata(mutate(descriptor.address + 8, Effect.WriteHeap), encoded.address, encoded.header, (encoded.address) < 0x10000000 ? -1 : 0), /signature header/);
	assert.throws(() => readBlua32TypeMetadata(mutate(descriptor.address + 24, descriptor.contractAddress + 4), encoded.address, encoded.header, (encoded.address) < 0x10000000 ? -1 : 0), /manifest contract/);
	const changed = readBlua32TypeMetadata(mutate(descriptor.parameterTypeRefsAddress, Kind.I32), encoded.address, encoded.header, (encoded.address) < 0x10000000 ? -1 : 0);
	assert.throws(() => bindBlua32TypeMetadata(changed, []), /physical type references/);
	assert.throws(() => encodeBlua32SignatureContract({ ...signature, effects: Effect.Alloc }), /expanded/);
	assert.equal(expandedBlua32Effects(Effect.Alloc), Effect.ReadHeap | Effect.WriteHeap | Effect.Alloc | Effect.Gc | Effect.Suspend | Effect.Trap);
});

test('function type cycles and unresolved nominal signatures are rejected', () => {
	assert.throws(() => validateBlua32Signatures([{ ...signature, parameters: [{ kind: Kind.Fn, name: signature.name }] }], []), /Recursive/);
	assert.throws(() => validateBlua32Signatures([], [holder]), /unresolved/);
	assert.throws(() => validateBlua32Signatures([{ ...signature, parameters: [{ kind: Kind.Record, name: 'absent.row' }] }], []), /unresolved/);
});

test('retained signature addresses and contract bytes require exact hot-resume identity', () => {
	const before = image([holder], [signature]), after = image([holder], [signature]);
	assertRetainedBlua32Types(before, after);
	const bytes = after.bytes.slice(); bytes[after.signatures[0].contractAddress - after.address] ^= 1;
	assert.throws(() => assertRetainedBlua32Types(before, { ...after, bytes }), /metadata/);
	assert.throws(() => assertRetainedBlua32Types(before, image([holder], [signature], 8192)), /relocate/);
});
