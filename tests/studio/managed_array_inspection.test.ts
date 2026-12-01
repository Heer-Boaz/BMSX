import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { StringPool } from '../../machine/ts/machine/cpu/string_pool';
import { ValueTag, valueArray, valueFromTag } from '../../machine/ts/machine/cpu/value';
import { observedWord, observedKind, type ObservedValue } from '../../toolchain/ts/firmware/observed_value';
import { writeLE32 } from '../../machine/ts/common/endian';
import { CART_ROM_BASE, RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { Blua32TypeRefKind as Kind } from '../../machine/ts/spec/blua32/type_format';
import { SuspendedGuestSession } from '../../ide/runtime/suspended_guest';
import { InspectionValues } from '../../ide/runtime/inspection_values';
import { SuspendedValuePresentation } from '../../ide/runtime/value_presentation';
import { GuestValueSnapshot, VALUE_SNAPSHOT_ENTRIES } from '../../ide/runtime/value_snapshot';
import { arraySystemTypes, arrayType, scalarType, managedTypeImage } from '../helpers/managed_type_images';
import { cartridgeSlots } from '../helpers/cartridge';

const own = [...arraySystemTypes, arrayType(scalarType(Kind.F32), 4, 4), arrayType(scalarType(Kind.Bool), 4, 4),
	arrayType(scalarType(Kind.Value), 8, 8, [{ offset: 0, kind: 255 }])];
function rom(base: number) {
	const image = managedTypeImage(own, base + 256), bytes = new Uint8Array(256 + image.bytes.length);
	writeLE32(bytes, 0, 0x58534d42); writeLE32(bytes, 4, 72); writeLE32(bytes, 32, 256); writeLE32(bytes, 36, image.bytes.length);
	bytes.set(image.bytes, 256);
	return { bytes, ids: new Map(image.types.map(type => [type.name, type.address])) };
}
function fixture() {
	const system = rom(0), cart = rom(CART_ROM_BASE);
	const runtime = new Runtime({ systemRomBytes: system.bytes, cartridgeSlots: cartridgeSlots(cart.bytes, cart.bytes), machineModel: PSX_MACHINE_SPEC }, {
		sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
	});
	const memory = runtime.machine.memory, guest = new SuspendedGuestSession(runtime);
	const create = (domain: -1 | 0 | 1, name: string, length: number, offset: number) => {
		const array = RAM_BASE + offset, descriptor = (domain === -1 ? system.ids : cart.ids).get(name)!;
		memory.writeRamRecordWord(array, 14); memory.writeRamRecordWord(array + 8, domain === 1 ? (descriptor | 0x80000000) >>> 0 : descriptor);
		memory.writeRamRecordWord(array + 12, length);
		return array;
	};
	return { runtime, memory, guest, create };
}

for (const domain of [-1, 0, 1] as const) test(`array inspection reads direct pages and inline payloads in domain ${domain}`, () => {
	const { memory, guest, create } = fixture(), array = create(domain, 'array<i32>', 32768, 0x10000);
	for (let index = 0; index < 32768; ++index) memory.writeRamRecordWord(array + 16 + index * 4, index - 17);
	const before = memory.ramData().slice(), value = valueArray(array), inspection = new InspectionValues('arrays', guest);
	const root = inspection.describe(value); assert.equal(root.kind, 'array'); assert.ok(root.reference);
	const page = inspection.read(root.reference, 32760, 8);
	assert.equal(page.total, 32768); assert.equal(page.entries.length, 8);
	assert.deepEqual(page.entries.map(entry => entry.value.display), Array.from({ length: 8 }, (_, i) => String(32760 + i - 17)));
	assert.deepEqual(guest.readStringPath(value, ['length'], 0), { kind: 'value', value: valueFromTag(ValueTag.Integer, 32768) });
	assert.deepEqual(guest.readStringPath(value, ['[32768]'], 0), { kind: 'value', value: valueFromTag(ValueTag.Integer, 32750) });
	const outOfRange = guest.records.readPath(array, ['[0]'], 0)!;
	assert.equal(observedKind(outOfRange.value), ValueTag.Nil);
	assert.deepEqual(memory.ramData().slice(), before, 'inspection leaves every guest RAM byte unchanged');
	inspection.dispose();
});

test('inline array elements retain their owning identity, binary32 words and nested reference cycles', () => {
	const { memory, guest, create } = fixture(), array = create(1, 'array<schema.chunk>', 2, 0x10000);
	for (let i = 0; i < 2; ++i) {
		memory.writeRamRecordWord(array + 16 + 16 * i, i + 41);
		memory.writeRamRecordWord(array + 20 + 16 * i, 0);
		memory.writeRamRecordWord(array + 24 + 16 * i, i === 0 ? array : 0x7fa12345);
		memory.writeRamRecordWord(array + 28 + 16 * i, i === 0 ? ValueTag.Array : ValueTag.Float);
	}
	const fields: Array<[string, ObservedValue]> = [];
	assert.equal(guest.records.visitFields(array, (name, value) => fields.push([name, value])), 6);
	assert.deepEqual(fields.map(([name]) => name), ['[1].count', '[1].leaf', '[1].payload', '[2].count', '[2].leaf', '[2].payload']);
	assert.equal(guest.records.readPath(array, ['[2]', 'count'], 0)!.value, valueFromTag(ValueTag.Integer, 42));
	assert.equal(fields[2][1], valueArray(array)); assert.equal(observedWord(fields[5][1]), 0x7fa12345);
	const snapshots = new GuestValueSnapshot(new StringPool(memory), guest.tables, guest.records); snapshots.begin();
	const snapshot = snapshots.readValue(valueArray(array)); assert.ok(snapshot.kind === 'array');
	assert.equal(snapshot.length, 2); assert.equal(snapshot.typeName, 'array<schema.chunk>');
	assert.deepEqual(snapshot.fields[2].value, { kind: 'reference', id: array });
	assert.deepEqual(snapshot.fields[5].value, { kind: 'float', bits: 0x7fa12345 });
	assert.deepEqual(JSON.parse(JSON.stringify(snapshot)), snapshot);
	assert.match(guest.previewValue(valueArray(array), 4, 8), /length 2/);
});

test('large array snapshots and presentation are bounded and reread visible mutations', () => {
	const { memory, guest, create } = fixture(), array = create(-1, 'array<i32>', 65536, 0x10000);
	for (let i = 0; i < 65536; ++i) memory.writeRamRecordWord(array + 16 + i * 4, i);
	const snapshots = new GuestValueSnapshot(new StringPool(memory), guest.tables, guest.records); snapshots.begin();
	const snapshot = snapshots.readValue(valueArray(array)); assert.ok(snapshot.kind === 'array');
	assert.equal(snapshot.length, 65536); assert.equal(snapshot.fields.length, VALUE_SNAPSHOT_ENTRIES); assert.equal(snapshot.omitted, true);
	const presentation = new SuspendedValuePresentation(guest);
	presentation.update(valueArray(array)); assert.equal(presentation.observationChanged, true);
	presentation.update(valueArray(array)); assert.equal(presentation.observationChanged, false);
	memory.writeRamRecordWord(array + 16, 99);
	const text = presentation.update(valueArray(array)); assert.equal(presentation.observationChanged, true); assert.match(text, /99/);
	assert.deepEqual(snapshot.fields[0].value, { kind: 'integer', value: 0 }, 'stored history is detached from live array RAM');
});

test('array float/bool and explicit Value elements decode from their descriptor without tag planes', () => {
	const { memory, guest, create } = fixture();
	const floats = create(0, 'array<f32>', 2, 0x10000), booleans = create(0, 'array<bool>', 2, 0x10100);
	memory.writeRamRecordWord(floats + 16, 0x80000000); memory.writeRamRecordWord(floats + 20, 0x7fa12345);
	memory.writeRamRecordWord(booleans + 16, 0); memory.writeRamRecordWord(booleans + 20, 1);
	const values: ObservedValue[] = [];
	guest.records.visitFields(floats, (_name, value) => values.push(value));
	assert.deepEqual([...values], [valueFromTag(ValueTag.Float, 0x80000000), valueFromTag(ValueTag.Float, 0x7fa12345)]);
	values.length = 0; guest.records.visitFields(booleans, (_name, value) => values.push(value));
	assert.deepEqual([...values], [valueFromTag(ValueTag.False), valueFromTag(ValueTag.True)]);
	const dynamic = create(0, 'array<value>', 1, 0x10200);
	memory.writeRamRecordWord(dynamic + 16, floats); memory.writeRamRecordWord(dynamic + 20, ValueTag.Array);
	assert.equal(guest.records.readPath(dynamic, ['[1]'], 0)!.value, valueArray(floats));
});
