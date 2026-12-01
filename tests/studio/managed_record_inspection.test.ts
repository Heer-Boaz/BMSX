import { observedInteger, observedWord, observedKind, type ObservedValue } from '../../toolchain/ts/firmware/observed_value';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { StringPool } from '../../machine/ts/machine/cpu/string_pool';
import { ValueTag, valueFromTag, valueRecord } from '../../machine/ts/machine/cpu/value';
import { writeLE32 } from '../../machine/ts/common/endian';
import { textToByteString } from '../../machine/ts/common/byte_string';
import { CART_ROM_BASE, RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { BLUA32_IMAGE_MAGIC } from '../../machine/ts/spec/blua32/image_format';
import { Blua32TypeRefKind as Kind, BLUA32_TYPE_NULLABLE } from '../../machine/ts/spec/blua32/type_format';
import type { ProgramRecordType } from '../../toolchain/ts/lua/compiler/record_types';
import { planBlua32TypeMetadata } from '../../toolchain/ts/rompack/blua32_type_metadata';
import { Blua32RomStringLayout } from '../../toolchain/ts/rompack/blua32_rom_strings';
import { ManagedRecords } from '../../toolchain/ts/firmware/stock_managed';
import { SuspendedGuestSession } from '../../ide/runtime/suspended_guest';
import { InspectionValues } from '../../ide/runtime/inspection_values';
import { SuspendedValuePresentation } from '../../ide/runtime/value_presentation';
import { GuestValueSnapshot, VALUE_SNAPSHOT_ENTRIES } from '../../ide/runtime/value_snapshot';
import { cartridgeSlots } from '../helpers/cartridge';

const scalar = (kind: number) => ({ kind, name: '' });
function types(name: string): ProgramRecordType[] {
	return [
		{ name: 'model.coordinates', descriptorKind: 5, bodyBytes: 8, alignment: 4, stride: 0, exported: false,
			fields: [{ name: 'x', offset: 0, type: scalar(Kind.I32) }, { name: 'y', offset: 4, type: scalar(Kind.F32) }], edges: [] },
		{ name, descriptorKind: 1, bodyBytes: 48, alignment: 8, stride: 0, exported: true, fields: [
			{ name: 'position', offset: 0, type: { kind: Kind.Struct, name: 'model.coordinates' } },
			{ name: 'enabled', offset: 8, type: scalar(Kind.Bool) }, { name: 'count', offset: 12, type: scalar(Kind.I32) },
			{ name: 'next', offset: 16, type: { kind: (Kind.Record | BLUA32_TYPE_NULLABLE) >>> 0, name } },
			{ name: 'label', offset: 20, type: scalar((Kind.String | BLUA32_TYPE_NULLABLE) >>> 0) },
			{ name: 'dynamic', offset: 24, type: scalar(Kind.Value) },
		], edges: [{ offset: 16, kind: 13 }, { offset: 20, kind: 5 }, { offset: 24, kind: 255 }] },
	];
}
function rom(own: readonly ProgramRecordType[], base: number) {
	const address = base + 256, plan = planBlua32TypeMetadata(own, [], [], address, 116);
	const strings = new Blua32RomStringLayout(address + plan.endOffset, undefined);
	for (const type of own) { strings.add(textToByteString(type.name)); for (const field of type.fields) strings.add(textToByteString(field.name)); }
	const bucketOffset = strings.endAddress - address, bucketCount = strings.bucketCount();
	const image = new Uint8Array(bucketOffset + bucketCount * 4);
	strings.write(image, address, bucketOffset, bucketCount); plan.write(image, strings);
	writeLE32(image, 0, BLUA32_IMAGE_MAGIC); writeLE32(image, 4, image.length); writeLE32(image, 20, address + 116);
	for (const [offset, value] of [[92, plan.header.typeDirectoryAddress], [96, plan.header.typeCount],
		[108, plan.header.contractManifestAddress], [112, plan.header.contractManifestByteCount]]) writeLE32(image, offset, value);
	const bytes = new Uint8Array(256 + image.length);
	writeLE32(bytes, 0, 0x58534d42); writeLE32(bytes, 4, 72); writeLE32(bytes, 32, 256); writeLE32(bytes, 36, image.length); bytes.set(image, 256);
	return { bytes, ids: plan.addresses };
}
function fixture() {
	const system = rom(types('model.nœud'), 0), first = rom(types('model.nœud'), CART_ROM_BASE), second = rom(types('model.oœud'), CART_ROM_BASE);
	const runtime = new Runtime({ systemRomBytes: system.bytes, cartridgeSlots: cartridgeSlots(first.bytes, second.bytes), machineModel: PSX_MACHINE_SPEC }, {
		sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
	});
	const guest = new SuspendedGuestSession(runtime), memory = runtime.machine.memory;
	const ids = [system.ids.get('model.nœud')!, first.ids.get('model.nœud')!, (second.ids.get('model.oœud')! | 0x80000000) >>> 0];
	const records = ids.map((typeId, index) => {
		const record = RAM_BASE + 0x10000 + index * 64;
		for (const [offset, word] of [[0, 13], [8, typeId], [16, -7], [20, 0x7fa12345], [24, 1], [28, 17], [32, record], [36, 0], [40, 0x80000000], [44, ValueTag.Float]])
			memory.writeRamRecordWord(record + offset, word);
		return record;
	});
	return { runtime, guest, memory, records };
}

for (const domain of [-1, 0, 1] as const) test(`managed record inspection follows immutable descriptors and Unicode names in domain ${domain}`, () => {
	const { guest, memory, records } = fixture(), record = records[domain + 1];
	const reader = new ManagedRecords(memory), fields: Array<[string, ObservedValue]> = [];
	assert.equal(reader.typeName(record), domain === 1 ? 'model.oœud' : 'model.nœud');
	assert.equal(reader.visitFields(record, (name, value) => fields.push([name, value])), 7);
	assert.deepEqual(fields.map(([name]) => name), ['position.x', 'position.y', 'enabled', 'count', 'next', 'label', 'dynamic']);
	assert.equal(observedInteger(fields[0][1]), -7);
	assert.equal(observedWord(fields[1][1]), 0x7fa12345);
	assert.equal(observedKind(fields[2][1]), ValueTag.True);
	assert.equal(fields[4][1], valueRecord(record));
	assert.equal(observedKind(fields[5][1]), ValueTag.Nil);
	assert.equal(fields[6][1], valueFromTag(ValueTag.Float, 0x80000000));
	assert.deepEqual(guest.readStringPath(valueRecord(record), ['position', 'x'], 0), { kind: 'value', value: fields[0][1] });
});

test('record paging, aliases, cycle previews and mutable presentation use the same nominal object', () => {
	const { guest, memory, records } = fixture(), record = records[2], value = valueRecord(record);
	const inspection = new InspectionValues('records', guest), root = inspection.describe(value);
	assert.equal(root.kind, 'record'); assert.ok(root.reference);
	const page = inspection.read(root.reference, 2, 4);
	assert.equal(page.total, 7); assert.deepEqual(page.entries.map(entry => entry.key.display), ['enabled', 'count', 'next', 'label']);
	assert.equal(page.entries[2].value.reference, root.reference);
	assert.match(guest.previewValue(value, 3, 10), /next = model\.oœud\{…\}/);
	const presentation = new SuspendedValuePresentation(guest);
	assert.match(presentation.update(value), /count: 17/); assert.equal(presentation.observationChanged, true);
	presentation.update(value); assert.equal(presentation.observationChanged, false);
	memory.writeRamRecordWord(record + 28, 99);
	assert.match(presentation.update(value), /count: 99/); assert.equal(presentation.observationChanged, true);
	inspection.dispose();
});

test('record snapshots detach fields and retain binary32 NaN and negative-zero bits across JSON', () => {
	const { guest, memory, records } = fixture(), record = records[0];
	const snapshot = new GuestValueSnapshot(new StringPool(memory), guest.tables, guest.records); snapshot.begin();
	const value = snapshot.readValue(valueRecord(record));
	assert.equal(value.kind, 'record'); assert.ok(value.kind === 'record');
	assert.deepEqual(value.fields.find(field => field.name === 'position.y')!.value, { kind: 'float', bits: 0x7fa12345 });
	assert.deepEqual(value.fields.find(field => field.name === 'dynamic')!.value, { kind: 'float', bits: 0x80000000 });
	assert.deepEqual(value.fields.find(field => field.name === 'next')!.value, { kind: 'reference', id: record });
	memory.writeRamRecordWord(record + 28, 99);
	assert.deepEqual(value.fields.find(field => field.name === 'count')!.value, { kind: 'integer', value: 17 });
	assert.deepEqual(JSON.parse(JSON.stringify(value)), value);
});

test('record snapshots stop at the shared entry budget', () => {
	const count = VALUE_SNAPSHOT_ENTRIES + 2;
	const wide: ProgramRecordType = { name: 'model.wide', descriptorKind: 1, bodyBytes: Math.ceil((16 + count * 4) / 8) * 8,
		alignment: 4, stride: 0, exported: true, fields: Array.from({ length: count }, (_, index) => ({ name: `f${index}`, offset: index * 4, type: scalar(Kind.I32) })), edges: [] };
	const system = rom([wide], 0), runtime = new Runtime({ systemRomBytes: system.bytes, cartridgeSlots: cartridgeSlots(), machineModel: PSX_MACHINE_SPEC }, {
		sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
	});
	const memory = runtime.machine.memory, record = RAM_BASE + 0x10000, guest = new SuspendedGuestSession(runtime);
	memory.writeRamRecordWord(record, 13); memory.writeRamRecordWord(record + 8, system.ids.get(wide.name)!);
	for (let index = 0; index < count; ++index) memory.writeRamRecordWord(record + 16 + index * 4, index);
	const reader = new GuestValueSnapshot(new StringPool(memory), guest.tables, guest.records); reader.begin();
	const value = reader.readValue(valueRecord(record)); assert.ok(value.kind === 'record');
	assert.equal(value.omitted, true); assert.equal(value.fields.length, VALUE_SNAPSHOT_ENTRIES);
	assert.deepEqual(value.fields.at(-1), { name: `f${VALUE_SNAPSHOT_ENTRIES - 1}`, value: { kind: 'integer', value: VALUE_SNAPSHOT_ENTRIES - 1 } });
});
