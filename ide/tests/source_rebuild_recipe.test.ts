import { buildCartridgeToolingLayer, buildSystemToolingLayer } from '../../toolchain/ts/rompack/loader';
import { parseCartridgePackage, parseSystemRomImage } from '../../machine/ts/rompack/image';
import { ROM_ASSET_SYMBOL_MODULE_PATH, ROM_ASSET_SYMBOL_SOURCE_PATH, SYSTEM_ASSET_SYMBOL_MODULE_PATH, SYSTEM_ASSET_SYMBOL_SOURCE_PATH } from '../../toolchain/ts/rompack/generated_modules';
import { createRuntimeSourceState } from '../runtime/sources';
import { TEST_SYSTEM_CONTEXT_ID, TEST_CARTRIDGE_CONTEXT_ID } from '../../tests/helpers/runtime_sources';
import { createLoadedTestRuntimeSourceState } from '../../tests/helpers/runtime_sources';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildScenarioMediaFixture } from '../../tests/helpers/scenario_media';

import { buildBlua32Media, layoutBlua32MediaInstallation } from '../runtime/lua_pipeline';
import { openWorkspaceRecords, closeWorkspaceRecords } from '../workspace/records';
import { MemoryWorkspaceFiles } from './helpers/workspace_files';
import { afterTest } from '../../tests/helpers/test_cleanup';

for (const [system, cartridge] of [[2, 0], [1, 3]] as const) {
	test(`source rebuild retains each image recipe: BIOS O${system}, cartridge O${cartridge}`, async t => {
		const root = await mkdtemp(join(tmpdir(), 'bmsx-image-recipe-'));
		openWorkspaceRecords(new MemoryWorkspaceFiles());
		afterTest(t, async () => { closeWorkspaceRecords(); await rm(root, { recursive: true, force: true }); });
		const options = {
			systemOptLevel: system,
			systemSource: 'module<entry>\nreturn 1',
			systemModules: [],
			cartSource: 'module<entry>\nlocal value = 2\nreturn value ^ 0.5',
		};
		const media = await buildScenarioMediaFixture(root, [], { ...options, cartOptLevel: cartridge });
		const loaded = media.tooling;
		const sources = createLoadedTestRuntimeSourceState(loaded.system, loaded.cartridge);
		const rebuilt = buildBlua32Media(sources, 0x00400000, { system: 'workspace', cartridge: 'workspace' });
		assert.deepEqual([rebuilt.system!, rebuilt.cartridge!].map(image => image.linked.symbols.metadata.optLevel), [system, cartridge]);
		const published = layoutBlua32MediaInstallation(sources, rebuilt);
		const reloaded = {
			system: buildSystemToolingLayer(parseSystemRomImage(published.systemLayer!.bytes), published.systemLayer!.index),
			cartridge: buildCartridgeToolingLayer(parseCartridgePackage(published.cartridgeLayer!.bytes), published.cartridgeLayer!.index),
		};
		const next = createLoadedTestRuntimeSourceState(reloaded.system, reloaded.cartridge).currentBlua32Media;
		assert.deepEqual([next.system!, next.cartridge!].map(image => image.symbols!.metadata.optLevel), [system, cartridge]);
	});
}

test('BIOS-only relinking consumes the installed cartridge generation, not its authored context', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-installed-generation-'));
	await openWorkspaceRecords(new MemoryWorkspaceFiles());
	afterTest(t, async () => { await closeWorkspaceRecords(); await rm(root, { recursive: true, force: true }); });
	const system = { systemSource: 'module<entry>\nreturn 1', systemModules: [] };
	const sourceA = "module<entry>\nlocal dependency<const> = require('generation_a')\nreturn dependency";
	const sourceB = "module<entry>\nlocal dependency<const> = require('generation_b')\nreturn dependency";
	const a = await buildScenarioMediaFixture(join(root, 'a'), [], { ...system, cartSource: sourceA,
		cartModules: [{ path: 'generation_a', source: 'return 17' }] });
	const b = await buildScenarioMediaFixture(join(root, 'b'), [], { ...system, cartSource: sourceB,
		cartModules: [{ path: 'generation_b', source: 'return 29' }] });
	const authored = a.tooling;
	const installed = { system: a.tooling.system, cartridge: b.tooling.cartridge };
	const seed = createLoadedTestRuntimeSourceState(authored.system, authored.cartridge);
	const sources = createRuntimeSourceState(installed.system, installed.cartridge, { catalog: seed.catalog,
		systemContextId: TEST_SYSTEM_CONTEXT_ID, cartridgeContextId: TEST_CARTRIDGE_CONTEXT_ID });
	const context = sources.catalog.getContext(TEST_CARTRIDGE_CONTEXT_ID);
	assert.equal(context.luaSources.module2lua.generation_b, undefined, 'the authored namespace remains generation A, not the installed image');
	assert.equal(sources.currentBlua32Media.system!.symbols!.metadata.compiledModulePaths.includes(SYSTEM_ASSET_SYMBOL_MODULE_PATH), true);
	const image = sources.currentBlua32Media.cartridge!;
	assert.equal(image.symbols!.metadata.compiledModulePaths.includes(ROM_ASSET_SYMBOL_MODULE_PATH), false);
	assert.equal(image.sources.has(ROM_ASSET_SYMBOL_MODULE_PATH), false, 'source capture does not invent a compiler input absent from the installed manifest');
	const rebuilt = buildBlua32Media(sources, 0x00400000, { system: 'workspace', cartridge: null });
	assert.equal(rebuilt.cartridge!.sourceSelection, 'installed');
	assert.equal(rebuilt.cartridge!.sources.get('entry'), sourceB);
	assert.equal(rebuilt.cartridge!.sources.get('generation_b'), 'return 29');
	assert.equal(rebuilt.cartridge!.sources.has('generation_a'), false);
	assert.equal(rebuilt.system!.linked.symbols.metadata.compiledModulePaths.includes(SYSTEM_ASSET_SYMBOL_MODULE_PATH), true);
	assert.equal(rebuilt.system!.diagnosticSources.get(SYSTEM_ASSET_SYMBOL_MODULE_PATH)!.displayPath, SYSTEM_ASSET_SYMBOL_SOURCE_PATH);
	assert.equal(rebuilt.cartridge!.linked.symbols.metadata.compiledModulePaths.includes(ROM_ASSET_SYMBOL_MODULE_PATH), true);
	assert.equal(rebuilt.cartridge!.diagnosticSources.get(ROM_ASSET_SYMBOL_MODULE_PATH)!.displayPath, ROM_ASSET_SYMBOL_SOURCE_PATH);
	assert.equal(sources.currentBlua32Media.cartridge!.sources.has(ROM_ASSET_SYMBOL_MODULE_PATH), false, 'a candidate build does not rewrite prior installation provenance');
	assert.equal(context.luaSources.module2lua.generation_b, undefined, 'relinking does not admit installed-generation members into authored source');
});
