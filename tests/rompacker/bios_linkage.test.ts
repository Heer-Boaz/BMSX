import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as v from '../../machine/ts/machine/cpu/value';
import { BiosFunction, BIOS_FUNCTION_MODULE_PATHS } from '../../machine/ts/spec/bmsx/bios';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { BLUA32_FUNCTION_RECORD_SIZE } from '../../machine/ts/spec/blua32/image_format';
import { readBlua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import { buildBlua32Image } from '../../toolchain/ts/rompack/blua32_image_builder';
import { createTestBlua32PairCpu, createTestSystemCpu, writeTestBlua32Rom } from '../helpers/blua32';
import { buildPublicBiosFixture, PUBLIC_BIOS_PROBE_SOURCE } from '../helpers/bios_linkage';
import { materializeCpuCompletionValues, parseLuaChunk, runGuestToHalt } from '../helpers/cpu_test_harness';

test('published BIOS slots derive addresses and RAM occupancy from the ROM header', () => {
	assert.deepEqual(BIOS_FUNCTION_MODULE_PATHS, ['math/sin', 'string/float/decode', 'gpu/system_vram_region']);
	assert.equal(BiosFunction.TurnPhaseSine, 0);
	assert.equal(BiosFunction.DecodeFloat, 1);
	assert.equal(BiosFunction.SystemVramRegion, 2);
	const system = buildPublicBiosFixture(`module<entry>
bss firmware_buffer: word[13]
cop0.exec = mem32le[0x10000028]`, 3);
	const { header } = system.linked.layout;
	const imports = readBlua32BiosImports(system.rom);
	assert.equal(imports.cartridgeStaticRamBase, header.bssAddress + header.bssByteCount);
	assert.deepEqual(imports.functions, BIOS_FUNCTION_MODULE_PATHS.map((path, slot) => ({
		path, exportPathKey: '', functionAddress: header.functionTableAddress + slot * BLUA32_FUNCTION_RECORD_SIZE,
	})));
});

for (const optLevel of [3] as const) {
	test(`guest locates all BIOS functions without tooling metadata (O${optLevel})`, () => {
		const fixture = buildPublicBiosFixture(PUBLIC_BIOS_PROBE_SOURCE, optLevel);
		const { cpu } = createTestSystemCpu({ romBytes: fixture.rom });
		runGuestToHalt(cpu, 100_000);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [v.valueBool(true), v.valueBool(true)]);
	});

	test(`cartridge linker uses the same raw BIOS bytes as guest calls (O${optLevel})`, () => {
		const system = buildPublicBiosFixture(`module<entry>
data firmware_value: word = 11
bss firmware_buffer: word[7]
cop0.exec = mem32le[0x10000028]`, optLevel);
		const imports = readBlua32BiosImports(system.rom), linked = system.linked.biosImports;
		assert.equal(imports.cartridgeStaticRamBase, linked.cartridgeStaticRamBase);
		assert.deepEqual(imports.functions, linked.functions);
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
		runGuestToHalt(cpu, 100_000);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [v.valueInteger(65536), v.valueFloat(1.25), v.valueInteger(0x02d002c0), v.valueInteger(0x00fc0140), v.valueInteger(17)]);
	});
}
