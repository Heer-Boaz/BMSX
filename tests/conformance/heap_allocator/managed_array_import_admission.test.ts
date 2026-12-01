import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writeLE32 } from '../../../machine/ts/common/endian';
import { textToByteString } from '../../../machine/ts/common/byte_string';
import { RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { BLUA32_IMAGE_MAGIC } from '../../../machine/ts/spec/blua32/image_format';
import { CART_READ_QUALIFIER, CART_ROM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { Blua32TypeRefKind as Kind, BLUA32_TYPE_NULLABLE } from '../../../machine/ts/spec/blua32/type_format';
import type { ProgramRecordType } from '../../../toolchain/ts/lua/compiler/record_types';
import { Blua32RomStringLayout } from '../../../toolchain/ts/rompack/blua32_rom_strings';
import { planBlua32TypeMetadata, type Blua32RecordTypeImport } from '../../../toolchain/ts/rompack/blua32_type_metadata';
import { encodeBlua32TypeContract, type Blua32ContractEntry } from '../../../toolchain/ts/rompack/blua32_type_contracts';
import { bootManagedTestSystem, linkManagedTestSystem } from '../../helpers/managed_system';
import { cartridgeSlots } from '../../helpers/cartridge';
import { writeTestBlua32Rom } from '../../helpers/blua32';
import { runCpuWithinBudget } from '../../helpers/cpu_execution';

const mailbox = 0x08020000, imageOffset = 0x100;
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
	io[4] = gate.valid(io[0], io[1], io[2], io[3], layout.management_offset) and 1 or 0
	io[5], io[6], io[7] = allocator.bmsx_dlmalloc_occupied_bytes(state) - physical, *occupied - logical, *count - objects
end`;
const primitive = (kind: number) => ({ kind, name: '' });
const systemTypes: ProgramRecordType[] = [
	{ name: 'closure.private_leaf', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0, exported: false,
		fields: [{ name: 'x', offset: 0, type: primitive(Kind.I32) }], edges: [] },
	{ name: 'closure.private_item', descriptorKind: 5, bodyBytes: 8, alignment: 4, stride: 0, exported: false,
		fields: [{ name: 'x', offset: 0, type: primitive(Kind.I32) },
			{ name: 'leaf', offset: 4, type: { kind: (Kind.Record | BLUA32_TYPE_NULLABLE) >>> 0, name: 'closure.private_leaf' } }],
		edges: [{ offset: 4, kind: 13 }] },
	{ name: 'array<closure.private_item>', descriptorKind: 2, bodyBytes: 16, alignment: 4, stride: 8, exported: false,
		elementType: { kind: Kind.Struct, name: 'closure.private_item' }, fields: [], edges: [{ offset: 4, kind: 13 }] },
	{ name: 'closure.public_row', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0, exported: true,
		fields: [{ name: 'data', offset: 0, type: { kind: Kind.Array, name: 'array<closure.private_item>' } }], edges: [{ offset: 0, kind: 14 }] },
	{ name: 'array<i32>', descriptorKind: 2, bodyBytes: 16, alignment: 4, stride: 4, exported: false,
		elementType: primitive(Kind.I32), fields: [], edges: [] },
];

function metadata(types: readonly ProgramRecordType[], address: number, start: number, imports: readonly Blua32RecordTypeImport[] = []) {
	const plan = planBlua32TypeMetadata(types, imports.map(entry => entry.type), imports, address, start);
	const strings = new Blua32RomStringLayout(address + plan.endOffset, undefined);
	for (const type of types) {
		strings.add(textToByteString(type.name));
		for (const field of type.fields) strings.add(textToByteString(field.name));
	}
	const bucketOffset = strings.endAddress - address;
	const bytes = new Uint8Array(bucketOffset + strings.bucketCount() * 4);
	strings.write(bytes, address, bucketOffset, strings.bucketCount()); plan.write(bytes, strings);
	writeLE32(bytes, 0, BLUA32_IMAGE_MAGIC); writeLE32(bytes, 4, bytes.length);
	writeLE32(bytes, 92, plan.header.typeDirectoryAddress); writeLE32(bytes, 96, plan.header.typeCount);
	writeLE32(bytes, 108, plan.header.contractManifestAddress); writeLE32(bytes, 112, plan.header.contractManifestByteCount);
	return { bytes, plan };
}

// The malformed manifest is intentionally assembled without the host validator.
function encodeEntries(entries: readonly Blua32ContractEntry[]): Uint8Array {
	const sorted = [...entries].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
	const names = sorted.map(entry => new TextEncoder().encode(entry.name));
	const align = (n: number) => (n + 3) & ~3;
	const bytes = new Uint8Array(4 + sorted.reduce((sum, entry, i) => sum + 16 + align(names[i].length) + align(entry.contractBytes.length), 0));
	writeLE32(bytes, 0, sorted.length);
	let at = 4;
	for (let index = 0; index < sorted.length; ++index) {
		const entry = sorted[index], name = names[index];
		writeLE32(bytes, at, entry.kind); writeLE32(bytes, at + 4, name.length);
		writeLE32(bytes, at + 8, entry.contractBytes.length); writeLE32(bytes, at + 12, entry.ownerDomain);
		bytes.set(name, at + 16); bytes.set(entry.contractBytes, at + 16 + align(name.length));
		at += 16 + align(name.length) + align(entry.contractBytes.length);
	}
	return bytes;
}

for (const optLevel of [0, 3] as const) test(`guest array imports retain element and private schema closures (O${optLevel})`, async t => {
	const linked = linkManagedTestSystem(source, optLevel), base = writeTestBlua32Rom(linked);
	const systemAddress = linked.layout.address, start = ((base.length + 7) & ~7) - systemAddress;
	const system = metadata(systemTypes, systemAddress, start);
	const systemRom = new Uint8Array(systemAddress + system.bytes.length);
	systemRom.set(base); systemRom.set(system.bytes.subarray(start), systemAddress + start);
	writeLE32(systemRom, systemAddress + 4, system.bytes.length);
	systemRom.set(system.bytes.subarray(92, 116), systemAddress + 92);
	const imports = systemTypes.slice(0, 4).map(type => ({ type, address: system.plan.addresses.get(type.name)!, contractBytes: encodeBlua32TypeContract(type) }));
	const candidate = metadata([], CART_ROM_BASE + imageOffset, 116, imports);
	const entries: Blua32ContractEntry[] = imports.map(entry => ({ kind: 4, ownerDomain: 0, name: entry.type.name, contractBytes: entry.contractBytes }));
	const orphan: Blua32ContractEntry = { kind: 4, ownerDomain: 0, name: systemTypes[4].name, contractBytes: encodeBlua32TypeContract(systemTypes[4]) };
	const alteredContract = entries[0].contractBytes.slice(); alteredContract[4] ^= 4;
	const cases: readonly [string, readonly Blua32ContractEntry[], boolean, number?][] = [
		['complete public/private closure', entries, true],
		['missing private record element dependency', entries.filter(entry => entry.name !== systemTypes[0].name), false],
		['missing private inline element dependency', entries.filter(entry => entry.name !== systemTypes[1].name), false],
		['missing array descriptor dependency', entries.filter(entry => entry.name !== systemTypes[2].name), false],
		['private-only imports', entries.filter(entry => entry.name !== systemTypes[3].name), false],
		['unrelated private import', [...entries, orphan], false],
		['different private contract', [{ ...entries[0], contractBytes: alteredContract }, ...entries.slice(1)], false],
		['foreign owner domain', [{ ...entries[0], ownerDomain: 1 }, ...entries.slice(1)], false],
		['unknown nominal name', [{ ...entries[0], name: 'closure.unknown' }, ...entries.slice(1)], false],
		['duplicate import', [...entries, entries[2]], false],
		['public TypeId constant', entries, true, imports[3].address],
		['reachable private array TypeId constant', entries, true, imports[2].address],
		['reachable private element TypeId constant', entries, true, imports[1].address],
		['unbound private array TypeId constant', entries, false, system.plan.addresses.get(systemTypes[4].name)!],
	];
	const machine = bootManagedTestSystem(linked, 'main', cartridgeSlots(new Uint8Array(256), new Uint8Array(256)));
	assert.equal(runCpuWithinBudget(machine.cpu, 2_000_000), RunResult.Halted);
	machine.memory.installSystemRom(systemRom);
	machine.cpu.replaceExecutionImages([machine.executionAddressSpace.resolveSystemDomain()]);
	function query(header: number, extent: number, slot: number, expected: boolean) {
		[header, extent, slot, systemRom.length].forEach((value, i) => machine.memory.writeRamRecordWord(mailbox + i * 4, value));
		machine.cpu.clearHaltUntilIrq();
		assert.equal(runCpuWithinBudget(machine.cpu, 4_000_000), RunResult.Halted);
		assert.equal(machine.cpu.captureRuntimeState().hardHalted, false);
		assert.equal(machine.cpu.captureRuntimeState().exceptionActive, false);
		assert.equal(machine.memory.readRamRecordWord(mailbox + 16), expected ? 1 : 0);
		assert.deepEqual([20, 24, 28].map(offset => machine.memory.readRamRecordWord(mailbox + offset)), [0, 0, 0]);
	}
	query(systemAddress, systemRom.length, -1, true);
	for (const slot of [0, 1]) for (const [label, manifest, expected, constant] of cases) await t.test(`${label}, socket ${slot}`, () => {
		const encoded = encodeEntries(manifest), offset = (candidate.bytes.length + 3) & ~3;
		const constantOffset = offset + encoded.length;
		const bytes = new Uint8Array(constantOffset + (constant === undefined ? 0 : 8));
		bytes.set(candidate.bytes); bytes.set(encoded, offset);
		const qualified = (value: number) => (value | CART_READ_QUALIFIER | (slot << 31)) >>> 0;
		writeLE32(bytes, 4, bytes.length);
		writeLE32(bytes, 108, qualified(CART_ROM_BASE + imageOffset + offset)); writeLE32(bytes, 112, encoded.length);
		if (constant !== undefined) {
			writeLE32(bytes, 20, CART_ROM_BASE + imageOffset + constantOffset); writeLE32(bytes, 24, 1);
			writeLE32(bytes, constantOffset, constant); writeLE32(bytes, constantOffset + 4, 13);
		}
		const rom = new Uint8Array(imageOffset + bytes.length); rom.set(bytes, imageOffset);
		machine.memory.cartridgeController.installRom(slot, rom);
		query(qualified(CART_ROM_BASE + imageOffset), rom.length, slot, expected);
	});
});
