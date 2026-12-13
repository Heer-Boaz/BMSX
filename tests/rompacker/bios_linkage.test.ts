import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as v from '../../machine/ts/machine/cpu/values/value';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { BLUA32_FUNCTION_RECORD_SIZE } from '../../machine/ts/spec/blua32/image_format';
import type { StaticValue } from '../../toolchain/ts/lua/compiler/static_value';
import { readBlua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import { buildBlua32Image } from '../../toolchain/ts/rompack/blua32_image_builder';
import { BIOS_PUBLIC_MODULES } from '../../toolchain/ts/rompack/system';
import { createTestBlua32PairCpu, createTestSystemCpu, writeTestBlua32Rom } from '../helpers/blua32';
import { buildPublicBiosFixture, PUBLIC_BIOS_PROBE_SOURCE } from '../helpers/bios_linkage';
import { materializeCpuCompletionValues, parseLuaChunk, runGuestToHalt } from '../helpers/cpu_test_harness';

// A public module is its module function, or the ROM table its const module exports.
const moduleIdentity = (value: StaticValue | undefined) =>
	value?.kind === 'table' && value.table.kind === 'system' ? { kind: 'system_table', address: value.table.address } : value;

test('the ROM header publishes the public BIOS modules and the RAM occupancy', () => {
	const system = buildPublicBiosFixture(`module<entry>
bss firmware_buffer: word[13]
cop0.exec = mem32le[0x10000028]`, 3);
	const { header } = system.linked.layout;
	const imports = readBlua32BiosImports(system.rom);
	assert.equal(imports.cartridgeStaticRamBase, header.bssAddress + header.bssByteCount);
	for (const path of BIOS_PUBLIC_MODULES) {
		const value = imports.system.module(path);
		if (value?.kind === 'table') {
			assert.ok(value.table.kind === 'system' && value.table.address >= system.linked.layout.address
				&& value.table.address < system.linked.layout.address + system.linked.layout.bytes.byteLength, path);
			continue;
		}
		assert.ok(value?.kind === 'function' && value.value.kind === 'system_function', path);
		assert.ok(value.value.address >= header.functionTableAddress && value.value.address < header.functionTableAddress + header.functionCount * BLUA32_FUNCTION_RECORD_SIZE, path);
	}
	assert.equal(imports.system.module('tty/layout'), undefined, 'a module outside the public list is not visible to carts');
});

for (const optLevel of [3] as const) {
	test(`public BIOS modules run from a ROM without tooling metadata (O${optLevel})`, () => {
		const fixture = buildPublicBiosFixture(PUBLIC_BIOS_PROBE_SOURCE, optLevel);
		const { cpu } = createTestSystemCpu({ romBytes: fixture.rom });
		runGuestToHalt(cpu, 1_000_000);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [v.valueBool(true), v.valueBool(true)]);
	});

	test(`cartridge linker uses the same raw BIOS bytes as guest calls (O${optLevel})`, () => {
		const system = buildPublicBiosFixture(`module<entry>
data firmware_value: word = 11
bss firmware_buffer: word[7]
cop0.exec = mem32le[0x10000028]`, optLevel);
		const imports = readBlua32BiosImports(system.rom), linked = system.linked.biosImports;
		assert.equal(imports.cartridgeStaticRamBase, linked.cartridgeStaticRamBase);
		assert.deepEqual(BIOS_PUBLIC_MODULES.map(path => moduleIdentity(imports.system.module(path))),
			BIOS_PUBLIC_MODULES.map(path => moduleIdentity(linked.system.module(path))));
		assert.deepEqual(imports.base.globalNames, linked.base.globalNames);
		assert.deepEqual(imports.base.systemGlobalNames, linked.base.systemGlobalNames);
		const source = `module<entry>
data cartridge_value: word = 17
local sine<const> = require('math/sin')
local decode<const> = require('string/float/decode')
local region<const> = require('gpu/system_vram_region')
local origin<const>, extent<const> = region()
return sine(0x40000000), decode(0x3fa00000, 0, 4), origin, extent, *cartridge_value`;
		const cart = buildBlua32Image({
			domain: 'cart',
			luaModules: [{ path: 'entry', displayPath: 'entry.lua', source, chunk: parseLuaChunk(source, 'entry') }],
			generatedLuaModules: [],
			loadAddress: CART_ROM_BASE + 0x100,
			ramByteCount: PSX_MACHINE_SPEC.ramBytes,
			optLevel,
			traceStatements: 'erase',
			biosImports: imports,
		});
		assert.equal(cart.linked.layout.header.dataAddress,
			system.linked.layout.header.bssAddress + system.linked.layout.header.bssByteCount);
		const { cpu } = createTestBlua32PairCpu({ systemRomBytes: system.rom, cartRomBytes: writeTestBlua32Rom(cart.linked) });
		runGuestToHalt(cpu, 1_000_000);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [v.valueInteger(65536), v.valueFloat(1.25), v.valueInteger(0x02d002c0), v.valueInteger(0x00fc0140), v.valueInteger(17)]);
	});
}
