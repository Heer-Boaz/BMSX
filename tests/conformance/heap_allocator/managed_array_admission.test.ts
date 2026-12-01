import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readLE32, writeLE32 } from '../../../machine/ts/common/endian';
import { textToByteString } from '../../../machine/ts/common/byte_string';
import { RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { BLUA32_IMAGE_MAGIC } from '../../../machine/ts/spec/blua32/image_format';
import { Blua32TypeRefKind as Kind, BLUA32_TYPE_NULLABLE } from '../../../machine/ts/spec/blua32/type_format';
import type { ProgramRecordType, ProgramTypeReference } from '../../../toolchain/ts/lua/compiler/record_types';
import { Blua32RomStringLayout } from '../../../toolchain/ts/rompack/blua32_rom_strings';
import { planBlua32TypeMetadata, readBlua32TypeMetadata } from '../../../toolchain/ts/rompack/blua32_type_metadata';
import { bootManagedTestSystem, linkManagedTestSystem } from '../../helpers/managed_system';
import { writeTestBlua32Rom } from '../../helpers/blua32';
import { runCpuWithinBudget } from '../../helpers/cpu_execution';

const mailbox = 0x08020000;
const source = `local gate<const> = require('kernel/image_types')
local layout<const> = require('kernel/gc_runtime_layout')
local allocator<const> = require('kernel/dlmalloc')
local io<const>: *u32 = ${mailbox}
local occupied<const>: *u32 = layout.ram_base + layout.management_offset + layout.occupied_offset
local count<const>: *u32 = layout.ram_base + layout.management_offset + layout.control_offset + 0x70
local state<const> = layout.management_offset + layout.arena_offset
while true do
	halt_until_irq
	local physical<const>, logical<const>, objects<const> = allocator.bmsx_dlmalloc_occupied_bytes(state), *occupied, *count
	io[4] = gate.valid(io[0], io[1], -1, io[1], layout.management_offset) and 1 or 0
	io[5], io[6], io[7] = allocator.bmsx_dlmalloc_occupied_bytes(state) - physical, *occupied - logical, *count - objects
end`;

const scalar = (kind: number): ProgramTypeReference => ({ kind, name: '' });
const nullable = (kind: number, name: string): ProgramTypeReference => ({ kind: (kind | BLUA32_TYPE_NULLABLE) >>> 0, name });
const array = (name: string, elementType: ProgramTypeReference, stride: number, alignment: number,
	edges: ProgramRecordType['edges'] = []): ProgramRecordType => ({ name, elementType, descriptorKind: 2,
	bodyBytes: 16, alignment, stride, exported: true, fields: [], edges });
const types: ProgramRecordType[] = [
	{ name: 'gate.empty', descriptorKind: 5, bodyBytes: 0, alignment: 1, stride: 0, exported: false, fields: [], edges: [] },
	{ name: 'gate.leaf', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0, exported: false,
		fields: [{ name: 'x', offset: 0, type: scalar(Kind.I32) }], edges: [] },
	{ name: 'gate.item', descriptorKind: 5, bodyBytes: 16, alignment: 8, stride: 0, exported: false,
		fields: [{ name: 'x', offset: 0, type: scalar(Kind.I32) }, { name: 'ref', offset: 4, type: nullable(Kind.Record, 'gate.leaf') },
			{ name: 'value', offset: 8, type: scalar(Kind.Value) }], edges: [{ offset: 4, kind: 13 }, { offset: 8, kind: 255 }] },
	array('array<i32>', scalar(Kind.I32), 4, 4),
	array('array<f32>', scalar(Kind.F32), 4, 4),
	array('array<bool>', scalar(Kind.Bool), 4, 4),
	array('array<gate.leaf?>', nullable(Kind.Record, 'gate.leaf'), 4, 4, [{ offset: 0, kind: 13 }]),
	array('array<value>', scalar(Kind.Value), 8, 8, [{ offset: 0, kind: 255 }]),
	array('array<gate.item>', { kind: Kind.Struct, name: 'gate.item' }, 16, 8, [{ offset: 4, kind: 13 }, { offset: 8, kind: 255 }]),
	array('array<gate.empty>', { kind: Kind.Struct, name: 'gate.empty' }, 0, 1),
	array('array<array<i32>?>', nullable(Kind.Array, 'array<i32>'), 4, 4, [{ offset: 0, kind: 14 }]),
	array('array<string?>', nullable(Kind.String, ''), 4, 4, [{ offset: 0, kind: 5 }]),
	array('array<table?>', nullable(Kind.Table, ''), 4, 4, [{ offset: 0, kind: 6 }]),
	array('array<thread?>', nullable(Kind.Thread, ''), 4, 4, [{ offset: 0, kind: 9 }]),
	array('array<u32>', scalar(Kind.U32), 4, 4),
	{ name: 'buffer<u32>', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0, exported: true,
		fields: [{ name: 'data', offset: 0, type: { kind: Kind.Array, name: 'array<u32>' } },
			{ name: 'length', offset: 4, type: scalar(Kind.U32) }], edges: [{ offset: 0, kind: 14 }] },
	{ name: 'gate.unsigned', descriptorKind: 5, bodyBytes: 8, alignment: 4, stride: 0, exported: false,
		fields: [{ name: 'number', offset: 0, type: scalar(Kind.U32) },
			{ name: 'owner', offset: 4, type: nullable(Kind.Record, 'buffer<u32>') }], edges: [{ offset: 4, kind: 13 }] },
	array('array<gate.unsigned>', { kind: Kind.Struct, name: 'gate.unsigned' }, 8, 4, [{ offset: 4, kind: 13 }]),
];

function fixture(address: number) {
	const plan = planBlua32TypeMetadata(types, [], [], address, 116);
	const strings = new Blua32RomStringLayout(address + plan.endOffset, undefined);
	for (const type of types) {
		strings.add(textToByteString(type.name));
		for (const field of type.fields) strings.add(textToByteString(field.name));
	}
	const bucketOffset = strings.endAddress - address;
	const bytes = new Uint8Array(bucketOffset + strings.bucketCount() * 4);
	strings.write(bytes, address, bucketOffset, strings.bucketCount());
	plan.write(bytes, strings);
	writeLE32(bytes, 0, BLUA32_IMAGE_MAGIC); writeLE32(bytes, 4, bytes.length);
	writeLE32(bytes, 92, plan.header.typeDirectoryAddress); writeLE32(bytes, 96, plan.header.typeCount);
	writeLE32(bytes, 108, plan.header.contractManifestAddress); writeLE32(bytes, 112, plan.header.contractManifestByteCount);
	const metadata = readBlua32TypeMetadata(bytes, address, plan.header, (address) < 0x10000000 ? -1 : 0);
	return { bytes, address, header: plan.header, ...metadata };
}

type Fixture = ReturnType<typeof fixture>;
type Mutation = (bytes: Uint8Array, fixture: Fixture) => void;
const put = (bytes: Uint8Array, fixture: Fixture, address: number, value: number) => writeLE32(bytes, address - fixture.address, value);
const mutations: readonly [string, Mutation][] = [
	['array descriptor body extent', (b, f) => put(b, f, f.types[3].address + 4, 24)],
	['scalar stride', (b, f) => put(b, f, f.types[3].address + 12, 8)],
	['reference alignment', (b, f) => put(b, f, f.types[6].address + 8, 8)],
	['Value stride', (b, f) => put(b, f, f.types[7].address + 12, 4)],
	['inline stride', (b, f) => put(b, f, f.types[8].address + 12, 24)],
	['zero-width element stride', (b, f) => put(b, f, f.types[9].address + 12, 4)],
	['missing element TypeRef', (b, f) => put(b, f, f.types[3].address + 36, 0)],
	['misaligned element TypeRef', (b, f) => put(b, f, f.types[3].address + 36, f.types[3].elementTypeRefAddress + 2)],
	['element outside image', (b, f) => put(b, f, f.types[3].address + 36, f.address)],
	['foreign element owner', (b, f) => put(b, f, f.types[3].address + 36, f.types[3].elementTypeRefAddress | 0x40000000)],
	['nullable scalar', (b, f) => put(b, f, f.types[3].elementTypeRefAddress, (Kind.I32 | BLUA32_TYPE_NULLABLE) >>> 0)],
	['primitive element detail', (b, f) => put(b, f, f.types[3].elementTypeRefAddress + 4, f.types[1].address)],
	['record element bound to struct', (b, f) => put(b, f, f.types[6].elementTypeRefAddress + 4, f.types[2].address)],
	['nested array element bound to record', (b, f) => put(b, f, f.types[10].elementTypeRefAddress + 4, f.types[1].address)],
	['element kind disagrees with canonical name', (b, f) => put(b, f, f.types[3].elementTypeRefAddress, Kind.U32)],
	['unsigned scalar cannot be nullable', (b, f) => put(b, f, f.types[14].elementTypeRefAddress, (Kind.U32 | BLUA32_TYPE_NULLABLE) >>> 0)],
	['unsigned scalar cannot have nominal detail', (b, f) => put(b, f, f.types[14].elementTypeRefAddress + 4, f.types[15].address)],
	['unsigned payload does not carry an edge', (b, f) => { put(b, f, f.types[14].address + 16, 1); put(b, f, f.types[14].address + 20, f.types[6].edgeTableAddress); }],
	['buffer length alignment', (b, f) => put(b, f, f.types[15].fieldTableAddress + 16 + 8, 8)],
	['buffer backing edge kind', (b, f) => put(b, f, f.types[15].edgeTableAddress + 4, 13)],
	['inline unsigned payload is not a reference', (b, f) => put(b, f, f.types[17].edgeTableAddress, 0)],
	['unexpected fields', (b, f) => { put(b, f, f.types[3].address + 28, 1); put(b, f, f.types[3].address + 32, f.types[1].fieldTableAddress); }],
	['empty field table pointer', (b, f) => put(b, f, f.types[3].address + 32, f.types[1].fieldTableAddress)],
	['array flags', (b, f) => put(b, f, f.types[3].address + 40, 1)],
	['array reserved word', (b, f) => put(b, f, f.types[3].address + 44, 1)],
	['scalar array carrying edges', (b, f) => { put(b, f, f.types[3].address + 16, 1); put(b, f, f.types[3].address + 20, f.types[6].edgeTableAddress); }],
	['missing reference edges', (b, f) => { put(b, f, f.types[6].address + 16, 0); put(b, f, f.types[6].address + 20, 0); }],
	['wrong reference kind', (b, f) => put(b, f, f.types[6].edgeTableAddress + 4, 14)],
	['Value array without dynamic tags', (b, f) => put(b, f, f.types[7].edgeTableAddress + 4, 13)],
	['inline element missing edge', (b, f) => put(b, f, f.types[8].address + 16, 1)],
	['inline element shifted edge', (b, f) => put(b, f, f.types[8].edgeTableAddress, 0)],
	['nested array edge with record kind', (b, f) => put(b, f, f.types[10].edgeTableAddress + 4, 13)],
	['noncanonical array name', (b, f) => b[f.types[3].nameAddress - f.address + 16] = 'x'.charCodeAt(0)],
	['noncanonical nullable element name', (b, f) => b[f.types[6].nameAddress - f.address + 16 + 'array<gate.leaf'.length] = '!'.charCodeAt(0)],
	['manifest element contract mismatch', (b, f) => {
		let at = f.header.contractManifestAddress - f.address + 4;
		const count = readLE32(b, f.header.contractManifestAddress - f.address);
		for (let index = 0; index < count; ++index) {
			const nameBytes = readLE32(b, at + 4), contractBytes = readLE32(b, at + 8);
			const contract = at + 16 + ((nameBytes + 3) & ~3);
			if (readLE32(b, contract) === 2) { writeLE32(b, contract + 24, Kind.I32); break; }
			at = contract + ((contractBytes + 3) & ~3);
		}
	}],
];

for (const optLevel of [0, 3] as const) test(`guest array metadata admission validates complete element contracts (O${optLevel})`, async t => {
	const linked = linkManagedTestSystem(source, optLevel);
	const base = writeTestBlua32Rom(linked), address = (base.length + 7) & ~7;
	const valid = fixture(address);
	const machine = bootManagedTestSystem(linked);
	assert.equal(runCpuWithinBudget(machine.cpu, 2_000_000), RunResult.Halted);
	for (const [label, mutate] of [['valid scalar, u32, buffer, nullable, nested, Value and inline arrays', undefined], ...mutations] as const) {
		await t.test(label, () => {
			const image = valid.bytes.slice(); mutate?.(image, valid);
			const rom = new Uint8Array(address + image.length); rom.set(base); rom.set(image, address);
			machine.memory.installSystemRom(rom);
			machine.cpu.replaceExecutionImages([machine.executionAddressSpace.resolveSystemDomain()]);
			machine.memory.writeRamRecordWord(mailbox, address);
			machine.memory.writeRamRecordWord(mailbox + 4, rom.length);
			machine.cpu.clearHaltUntilIrq();
			assert.equal(runCpuWithinBudget(machine.cpu, 5_000_000), RunResult.Halted);
			assert.equal(machine.cpu.captureRuntimeState().hardHalted, false);
			assert.equal(machine.cpu.captureRuntimeState().exceptionActive, false);
			assert.equal(machine.memory.readRamRecordWord(mailbox + 16), mutate === undefined ? 1 : 0);
			assert.deepEqual([20, 24, 28].map(offset => machine.memory.readRamRecordWord(mailbox + offset)), [0, 0, 0],
				'validation scratch retires without physical, logical or inventory leaks');
		});
	}
});
