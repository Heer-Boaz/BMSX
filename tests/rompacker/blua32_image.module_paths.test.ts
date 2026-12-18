import { valueInteger } from '../../machine/ts/machine/cpu/values/value';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
	GX_DISPLAY_PRESET_MODULE_PATH,
	GX_DISPLAY_PRESET_SOURCE_PATH,
	GX_REGISTER_MODULE_PATH,
	GX_REGISTER_SOURCE_PATH,
} from '../../toolchain/ts/rompack/generated_modules';
import { GX_DISPLAY_PRESET_MODULE_SOURCE } from '../../toolchain/ts/rompack/gx_display_preset_module';
import { GX_REGISTER_MODULE_SOURCE } from '../../toolchain/ts/rompack/gx_register_module';
import { buildBlua32Image } from '../../toolchain/ts/rompack/blua32_image_builder';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET } from '../../machine/ts/spec/bmsx/rom_header';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { createTestBlua32PairCpu, writeTestBlua32Rom } from '../helpers/blua32';
import { materializeCpuCompletionValues, parseLuaChunk, runGuestToHalt } from '../helpers/cpu_test_harness';
import { resolveLuaEntryModuleIndex } from '../../toolchain/ts/lua/entry_module';

for (const optLevel of [3] as const) {
	test(`public BIOS exports root their module dependencies without an entry require (O${optLevel})`, () => {
		const systemSources = [
			['entry', `module<entry>
cop0.exec = mem[${CART_ROM_BASE + BMSX_ROM_HEADER_BLUA32_STARTUP_FUNCTION_ADDRESS_OFFSET}]`],
			['public', `module<const>
local delta<const> = require('dependency')
return function(value) return value + delta.amount end`],
			['dependency', 'module<const>\nreturn { amount = 7 }'],
			['unused', 'module<const>\nreturn function() return 999 end'],
		];
		const system = buildBlua32Image({
			luaModules: systemSources.map(([path, source]) => ({
				path, displayPath: `${path}.lua`, source, chunk: parseLuaChunk(source, path),
			})),
			generatedLuaModules: [],
			ramByteCount: PSX_MACHINE_SPEC.ramBytes,
			optLevel,
			traceStatements: 'erase',
			domain: 'system',
			dataObjects: [],
			publicModules: ['public'],
		});
		assert.deepEqual(system.linked.symbols.metadata.compiledModulePaths, ['entry', 'dependency', 'public']);
		assert.equal(system.linked.symbols.moduleFunctions.some(module => module.path === 'dependency'), false,
			'a const input remains recorded even though it emits no module function');
		assert.deepEqual([...system.diagnosticSources.keys()], ['entry', 'public', 'dependency']);
		const cartSource = `module<entry>
local operation<const> = require('public')
return operation(35)`;
		const cart = buildBlua32Image({
			luaModules: [{ path: 'entry', displayPath: 'entry.lua', source: cartSource, chunk: parseLuaChunk(cartSource, 'entry') }],
			generatedLuaModules: [],
			loadAddress: CART_ROM_BASE + 0x100,
			ramByteCount: PSX_MACHINE_SPEC.ramBytes,
			optLevel,
			traceStatements: 'erase',
			domain: 'cart',
			biosImports: system.linked.biosImports,
			dataObjects: [],
		});
		const { cpu } = createTestBlua32PairCpu({
			systemRomBytes: writeTestBlua32Rom(system.linked),
			cartRomBytes: writeTestBlua32Rom(cart.linked),
		});
		runGuestToHalt(cpu, 100_000);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(42)]);
	});
}

test('explicit program entry selects a module without rewriting the project entry declaration', () => {
	const modules = [
		{ chunk: parseLuaChunk('module<entry>\nreturn 1', 'game') },
		{ chunk: parseLuaChunk('return 2', 'experiments/actor') },
	];
	assert.equal(resolveLuaEntryModuleIndex(modules), 0);
	assert.equal(resolveLuaEntryModuleIndex(modules, 'experiments/actor'), 1);
	assert.equal(resolveLuaEntryModuleIndex(modules), 0);
	assert.throws(() => resolveLuaEntryModuleIndex(modules, 'missing'), /not in the program/);
});

for (const generated of [
	{
		path: GX_DISPLAY_PRESET_MODULE_PATH,
		sourcePath: GX_DISPLAY_PRESET_SOURCE_PATH,
		source: GX_DISPLAY_PRESET_MODULE_SOURCE,
	},
	{
		path: GX_REGISTER_MODULE_PATH,
		sourcePath: GX_REGISTER_SOURCE_PATH,
		source: GX_REGISTER_MODULE_SOURCE,
	},
] as const) {
	test(`BLua32 image rejects a cart Lua module that collides with generated ${generated.path}`, () => {
		const entrySource = 'module<entry>\nreturn true';
		const cartGeneratedSource = 'module<const>\nreturn { conflicting_word = 0 }';
		assert.throws(
			() => buildBlua32Image({
				luaModules: [
					{ path: 'cart', displayPath: 'cart.lua', source: entrySource, chunk: parseLuaChunk(entrySource, 'cart') },
					{ path: generated.path, displayPath: generated.sourcePath, source: cartGeneratedSource, chunk: parseLuaChunk(cartGeneratedSource, generated.path) },
				],
				generatedLuaModules: [{ path: generated.path, source: generated.source }],
				optLevel: 3,
				traceStatements: 'erase',
				domain: 'system',
				dataObjects: [],
				ramByteCount: 0x00400000,
				publicModules: [],
			}),
			new RegExp(`Generated Lua module '${generated.path}' conflicts with a program source`),
		);
	});
}
