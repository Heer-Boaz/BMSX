import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readLE32, writeLE32 } from '../../../machine/ts/common/endian';
import { textToByteString } from '../../../machine/ts/common/byte_string';
import { RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { BLUA32_IMAGE_MAGIC } from '../../../machine/ts/spec/blua32/image_format';
import { Blua32TypeRefKind as Kind, BLUA32_TYPE_NULLABLE } from '../../../machine/ts/spec/blua32/type_format';
import type { ProgramRecordType } from '../../../toolchain/ts/lua/compiler/record_types';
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

const plain = (kind: number) => ({ kind, name: '' });
const types: ProgramRecordType[] = [
	{ name: 'gate.empty', descriptorKind: 5, bodyBytes: 0, alignment: 1, stride: 0, exported: false, fields: [], edges: [] },
	{ name: 'gate.inline', descriptorKind: 5, bodyBytes: 0, alignment: 1, stride: 0, exported: false,
		fields: [{ name: 'empty', offset: 0, type: { kind: Kind.Struct, name: 'gate.empty' } }], edges: [] },
	{ name: 'gate.scalar', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0, exported: false,
		fields: [{ name: 'x', offset: 0, type: plain(Kind.I32) }], edges: [] },
	{ name: 'gate.rows', descriptorKind: 1, bodyBytes: 40, alignment: 8, stride: 0, exported: true,
		fields: [{ name: 'empty', offset: 0, type: { kind: Kind.Struct, name: 'gate.inline' } },
			{ name: 'next', offset: 0, type: { kind: (Kind.Record | BLUA32_TYPE_NULLABLE) >>> 0, name: 'gate.rows' } },
			{ name: 'value', offset: 8, type: plain(Kind.Value) }, { name: 'flag', offset: 16, type: plain(Kind.Bool) }],
		edges: [{ offset: 0, kind: 13 }, { offset: 8, kind: 255 }] },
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
	['descriptor reserved bits', (b, f) => put(b, f, f.types[3].address + 44, 1)],
	['descriptor flags', (b, f) => put(b, f, f.types[3].address + 40, 1)],
	['record stride', (b, f) => put(b, f, f.types[3].address + 12, 4)],
	['record element', (b, f) => put(b, f, f.types[3].address + 36, f.types[3].fields[1].typeRefAddress)],
	['scalar natural alignment', (b, f) => put(b, f, f.types[2].address + 8, 8)],
	['Value natural alignment', (b, f) => put(b, f, f.types[3].address + 8, 4)],
	['body byte count', (b, f) => put(b, f, f.types[3].address + 4, 48)],
	['field flags', (b, f) => put(b, f, f.types[3].fieldTableAddress + 12, 1)],
	['field offset', (b, f) => put(b, f, f.types[3].fieldTableAddress + 2 * 16 + 8, 4)],
	['duplicate field names', (b, f) => put(b, f, f.types[3].fieldTableAddress + 16, f.types[3].fields[0].nameAddress)],
	['foreign metadata owner', (b, f) => put(b, f, f.types[3].address + 32, 0x40000100)],
	['misaligned descriptor', (b, f) => put(b, f, f.header.typeDirectoryAddress, f.types[0].address + 4)],
	['duplicate nominal type', (b, f) => put(b, f, f.types[2].address + 24, f.types[3].nameAddress)],
	['invalid UTF-8 nominal name', (b, f) => b[f.types[2].nameAddress - f.address + 16] = 0xff],
	['invalid UTF-8 field name', (b, f) => b[f.types[2].fields[0].nameAddress - f.address + 16] = 0xc0],
	['nullable scalar', (b, f) => put(b, f, f.types[2].fields[0].typeRefAddress, (Kind.I32 | BLUA32_TYPE_NULLABLE) >>> 0)],
	['inactive Array field', (b, f) => put(b, f, f.types[3].fields[1].typeRefAddress, Kind.Array)],
	['primitive detail', (b, f) => put(b, f, f.types[2].fields[0].typeRefAddress + 4, f.types[2].address)],
	['unknown nominal pointer', (b, f) => put(b, f, f.types[3].fields[1].typeRefAddress + 4, f.address)],
	['edge reserved bits', (b, f) => put(b, f, f.types[3].edgeTableAddress + 4, 0x1000d)],
	['edge offset', (b, f) => put(b, f, f.types[3].edgeTableAddress, 4)],
	['edge kind', (b, f) => put(b, f, f.types[3].edgeTableAddress + 4, 6)],
	['signature activation', b => writeLE32(b, 104, 1)],
	['manifest owner', (b, f) => put(b, f, f.header.contractManifestAddress + 16, 1)],
	['manifest contract mismatch', (b, f) => {
		const at = f.header.contractManifestAddress - f.address + 4;
		const nameBytes = readLE32(b, at + 4);
		writeLE32(b, at + 16 + ((nameBytes + 3) & ~3) + 4, 48);
	}],
	['manifest trailing bytes', b => writeLE32(b, 112, readLE32(b, 112) + 4)],
	['manifest nonzero padding', (b, f) => b[f.header.contractManifestAddress - f.address + 4 + 16 + 'gate.rows'.length] = 1],
	['inline self-cycle', (b, f) => put(b, f, f.types[1].fields[0].typeRefAddress + 4, f.types[1].address)],
	['zero-sized indirect inline cycle', (b, f) => {
		put(b, f, f.types[0].address + 28, 1); put(b, f, f.types[0].address + 32, f.types[1].fieldTableAddress);
	}],
];

for (const optLevel of [0, 3] as const) test(`guest metadata admission and rollback validate actual ROM words (O${optLevel})`, async t => {
	const linked = linkManagedTestSystem(source, optLevel);
	const base = writeTestBlua32Rom(linked), address = (base.length + 7) & ~7;
	const valid = fixture(address);
	const machine = bootManagedTestSystem(linked);
	assert.equal(runCpuWithinBudget(machine.cpu, 2_000_000), RunResult.Halted);
	for (const [label, mutate] of [['valid scalar, Value-middle, zero-inline and managed recursion', undefined], ...mutations] as const) {
		await t.test(label, () => {
			const image = valid.bytes.slice(); mutate?.(image, valid);
			const rom = new Uint8Array(address + image.length); rom.set(base); rom.set(image, address);
			machine.memory.installSystemRom(rom);
			machine.cpu.replaceExecutionImages([machine.executionAddressSpace.resolveSystemDomain()]);
			machine.memory.writeRamRecordWord(mailbox, address);
			machine.memory.writeRamRecordWord(mailbox + 4, rom.length);
			machine.cpu.clearHaltUntilIrq();
			assert.equal(runCpuWithinBudget(machine.cpu, 3_000_000), RunResult.Halted);
			assert.equal(machine.cpu.captureRuntimeState().hardHalted, false);
			assert.equal(machine.cpu.captureRuntimeState().exceptionActive, false);
			assert.equal(machine.memory.readRamRecordWord(mailbox + 16), mutate === undefined ? 1 : 0);
			assert.deepEqual([20, 24, 28].map(offset => machine.memory.readRamRecordWord(mailbox + offset)), [0, 0, 0],
				'raw validation scratch retires without physical, logical or object-count leaks');
		});
	}
});
