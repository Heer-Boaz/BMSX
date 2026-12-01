import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeConformanceRunner } from '../helpers/native_conformance.mjs';
import { readLE32, writeLE32 } from '../../machine/ts/common/endian';
import { textToByteString } from '../../machine/ts/common/byte_string';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { BLUA32_IMAGE_MAGIC, Blua32ConstantTag } from '../../machine/ts/spec/blua32/image_format';
import { Blua32TypeRefKind as Kind, BLUA32_TYPE_NULLABLE } from '../../machine/ts/spec/blua32/type_format';
import type { ProgramRecordType } from '../../toolchain/ts/lua/compiler/record_types';
import { blua32TypeClosure } from '../../toolchain/ts/rompack/blua32_type_contracts';
import { bindBlua32ImageTypes, planBlua32TypeMetadata, type Blua32RecordTypeImport } from '../../toolchain/ts/rompack/blua32_type_metadata';
import { decodeBlua32Image, type Blua32ImageLayout } from '../../toolchain/ts/rompack/blua32_image';
import { Blua32RomStringLayout } from '../../toolchain/ts/rompack/blua32_rom_strings';
import { relocateBlua32ImageTypeReferences } from '../../machine/ts/rompack/blua32_type_relocation';

const scalar = (kind: number) => ({ kind, name: '' });
const systemTypes: ProgramRecordType[] = [
	{ name: 'model.private_vec', descriptorKind: 5, bodyBytes: 8, alignment: 4, stride: 0, exported: false,
		fields: [{ name: 'x', offset: 0, type: scalar(Kind.I32) }, { name: 'y', offset: 4, type: scalar(Kind.F32) }], edges: [] },
	{ name: 'model.private_leaf', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0, exported: false,
		fields: [{ name: 'count', offset: 0, type: scalar(Kind.I32) }], edges: [] },
	{ name: 'model.public_row', descriptorKind: 1, bodyBytes: 40, alignment: 8, stride: 0, exported: true, fields: [
		{ name: 'position', offset: 0, type: { kind: Kind.Struct, name: 'model.private_vec' } },
		{ name: 'leaf', offset: 8, type: { kind: (Kind.Record | BLUA32_TYPE_NULLABLE) >>> 0, name: 'model.private_leaf' } },
		{ name: 'payload', offset: 16, type: scalar(Kind.Value) },
	], edges: [{ offset: 8, kind: 13 }, { offset: 16, kind: 255 }] },
	{ name: 'model.unrelated', descriptorKind: 1, bodyBytes: 16, alignment: 1, stride: 0, exported: true, fields: [], edges: [] },
];
const cartTypes: ProgramRecordType[] = [
	{ name: 'cart.empty', descriptorKind: 5, bodyBytes: 0, alignment: 1, stride: 0, exported: false, fields: [], edges: [] },
	{ name: 'cart.nœud', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0, exported: true, fields: [
		{ name: 'empty', offset: 0, type: { kind: Kind.Struct, name: 'cart.empty' } },
		{ name: 'row', offset: 0, type: { kind: Kind.Record, name: 'model.public_row' } },
		{ name: 'next', offset: 4, type: { kind: (Kind.Record | BLUA32_TYPE_NULLABLE) >>> 0, name: 'cart.nœud' } },
	], edges: [{ offset: 0, kind: 13 }, { offset: 4, kind: 13 }] },
];

function image(own: readonly ProgramRecordType[], address: number, imports: readonly Blua32RecordTypeImport[] = []) {
	const requested = imports.length === 0 ? [] : blua32TypeClosure(imports.map(entry => entry.type), ['model.public_row']);
	const plan = planBlua32TypeMetadata(own, requested, imports, address, 144);
	const strings = new Blua32RomStringLayout(address + plan.endOffset, undefined);
	for (const type of own) { strings.add(textToByteString(type.name)); for (const field of type.fields) strings.add(textToByteString(field.name)); }
	const bucketOffset = strings.endAddress - address, bucketCount = strings.bucketCount();
	const bytes = new Uint8Array(bucketOffset + bucketCount * 4);
	strings.write(bytes, address, bucketOffset, bucketCount); plan.write(bytes, strings);
	writeLE32(bytes, 0, BLUA32_IMAGE_MAGIC); writeLE32(bytes, 4, bytes.length);
	for (const offset of [12, 28, 36, 52, 60, 80]) writeLE32(bytes, offset, address + 144);
	writeLE32(bytes, 56, plan.endOffset - 144); writeLE32(bytes, 44, address + bucketOffset); writeLE32(bytes, 48, bucketCount);
	writeLE32(bytes, 20, address + 116); writeLE32(bytes, 24, imports.length === 0 ? 1 : 2);
	writeLE32(bytes, 116, plan.addresses.get(own.at(-1)!.name)!); writeLE32(bytes, 120, Blua32ConstantTag.TypeDescriptor);
	if (imports.length !== 0) { writeLE32(bytes, 124, plan.addresses.get('model.public_row')!); writeLE32(bytes, 128, Blua32ConstantTag.TypeDescriptor); }
	for (const [offset, value] of [[92, plan.header.typeDirectoryAddress], [96, plan.header.typeCount],
		[108, plan.header.contractManifestAddress], [112, plan.header.contractManifestByteCount]]) writeLE32(bytes, offset, value);
	return decodeBlua32Image(bytes, address);
}
function describe(image: Blua32ImageLayout, imports: readonly Blua32RecordTypeImport[]): Uint8Array {
	const records = bindBlua32ImageTypes(image, imports), parts: Uint8Array[] = [];
	const word = (value: number) => { const bytes = new Uint8Array(4); writeLE32(bytes, 0, value); parts.push(bytes); };
	word(image.header.typeDirectoryAddress); word(image.header.contractManifestAddress); word(records.length);
	for (let index = 0; index < records.length; ++index) {
		const record = records[index], physical = image.types[index], name = new TextEncoder().encode(record.type.name);
		word(record.address); word(name.length); parts.push(name); word(record.contractBytes.length); parts.push(record.contractBytes);
		word(physical.nameAddress); word(physical.fieldTableAddress); word(physical.edgeTableAddress); word(physical.fields.length);
		for (const field of physical.fields) { word(field.nameAddress); word(field.typeRefAddress); word(field.offset); word(field.type.kind); word(field.type.detail); }
	}
	word(image.constants.length);
	for (const constant of image.constants) { assert.ok(constant && typeof constant === 'object' && constant.kind === 'type_descriptor'); word(constant.word); }
	return Buffer.concat(parts);
}

test('native readers, canonical private closure and mounted immutable bytes match TS for both sockets', () => {
	const runner = nativeConformanceRunner('bmsx_managed_record_image_conformance_runner');
	const directory = mkdtempSync(join(tmpdir(), 'bmsx-record-images-'));
	try {
		const system = image(systemTypes, 4096), imports = bindBlua32ImageTypes(system, []), cart = image(cartTypes, CART_ROM_BASE + 4096, imports);
		const systemPath = join(directory, 'system.image'), cartPath = join(directory, 'cart.image'), output = join(directory, 'result');
		writeFileSync(systemPath, system.bytes); writeFileSync(cartPath, cart.bytes);
		const run = () => spawnSync(runner, [systemPath, cartPath, output], { encoding: 'utf8' });
		const native = run(); assert.equal(native.status, 0, native.stderr);
		assert.deepEqual(readFileSync(`${output}.system`), describe(system, []));
		for (const slot of [0, 1] as const) {
			const bytes = relocateBlua32ImageTypeReferences(cart.bytes, cart.address, slot), mounted = decodeBlua32Image(bytes, cart.address);
			assert.deepEqual(readFileSync(`${output}.slot${slot}`), describe(mounted, imports));
			assert.deepEqual(new Uint8Array(readFileSync(`${output}.mounted${slot}`)), bytes);
		}
		const descriptor = (cart.types[1].address & 0x3fffffff) - cart.address;
		const ref = (cart.types[1].fields[1].typeRefAddress & 0x3fffffff) - cart.address;
		const mutations: Array<[string, number, number]> = [
			['reserved descriptor word', descriptor + 44, 1], ['false payload alignment', descriptor + 8, 8],
			['foreign nominal owner', ref + 4, imports.find(entry => entry.type.name === 'model.unrelated')!.address],
			['array field bound to record descriptor', ref, 12], ['unaligned descriptor directory', 92, cart.header.typeDirectoryAddress + 4],
			['unbound TypeId constant', 116, readLE32(cart.bytes, 116) + 8],
		];
		for (const [label, offset, word] of mutations) {
			const bytes = cart.bytes.slice(); writeLE32(bytes, offset, word); writeFileSync(cartPath, bytes);
			assert.throws(() => bindBlua32ImageTypes(decodeBlua32Image(bytes, cart.address), imports), undefined, label);
			const result = run(); assert.equal(result.status, 1, `${label}: ${result.stderr}`);
		}
	} finally { rmSync(directory, { recursive: true, force: true }); }
});
