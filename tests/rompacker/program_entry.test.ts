import { createLoadedTestRuntimeSourceState } from '../helpers/runtime_sources';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Input } from '../../hosts/common/input/manager';
import { initializeMachineRuntime } from '../../hosts/common/machine_runtime';
import { VirtualHeadlessClock } from '../../hosts/node/headless/clock';
import { HeadlessInputHub } from '../../hosts/node/headless/input';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';

import { registerLuaSourceRecord } from '../../ide/runtime/source_registry';
import { createRuntimeSourceState } from '../../ide/runtime/sources';
import { installBlua32Media, prepareBlua32MediaBoot } from '../../ide/runtime/lua_pipeline';
import { loadRomToolingMedia } from '../../toolchain/ts/rompack/media';
import { readBlua32CompiledSource } from '../../toolchain/ts/rompack/blua32_sources';
import { buildScenarioMediaFixture } from '../helpers/scenario_media';
import { afterTest } from '../helpers/test_cleanup';

test('program entry selection is prepared without mutation and survives admission', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-program-entry-'));
	afterTest(t, () => rm(root, { recursive: true, force: true }));
	const fixture = await buildScenarioMediaFixture(root, []);
	const media = await loadRomToolingMedia(fixture.systemRom, fixture.cartRom);
	const sources = createLoadedTestRuntimeSourceState(media.system, media.cartridge);
	const input = new Input(new VirtualHeadlessClock(), new HeadlessInputHub(), -1);
	afterTest(t, () => input.dispose());
	const runtime = initializeMachineRuntime(fixture.systemRom, fixture.cartRom, PSX_MACHINE_SPEC, input);

	const cartridge = sources.cartridge!;
	const registry = sources.catalog.getContext(cartridge.contextId).luaSources;
	registerLuaSourceRecord(registry, {
		resid: 'actor', type: 'lua', source_path: 'experiments/actor.lua',
		normalized_source_path: 'carts/example/experiments/actor.lua', module_path: 'experiments/actor',
		src: 'local init<const> = function() end\ninit()\nreturn 42', base_src: '', base_update_timestamp: 0, update_timestamp: 0,
		generated: false, sourceKind: 'project', program_module: true,
	});
	const originalRom = cartridge.rom;
	const prepared = prepareBlua32MediaBoot(sources, runtime, false, { sourcePath: 'experiments/actor.lua' });
	assert.equal(cartridge.rom, originalRom, 'preparation does not install');
	assert.equal(registry.entrySourcePath, 'entry.lua');
	assert.equal(prepared!.rebuilt.cartridge!.entrySourcePath, 'experiments/actor.lua');
	assert.equal(prepared!.systemLayer, null);
	installBlua32Media(sources, runtime, prepared!);
	assert.equal(registry.entrySourcePath, 'entry.lua', 'installing an entry selection does not change source-context build configuration');
	assert.equal(sources.currentBlua32Media.cartridge!.symbols!.metadata.compiledModulePaths[0], 'experiments/actor');

	const reloaded = await loadRomToolingMedia(fixture.systemRom, sources.cartridge!.rom.bytes);
	const reattached = createRuntimeSourceState(reloaded.system, reloaded.cartridge, {
		catalog: sources.catalog, systemContextId: sources.systemContextId, cartridgeContextId: sources.cartridge!.contextId,
	});
	assert.equal(reattached.catalog.getContext(cartridge.contextId).luaSources, registry,
		'loading the selected physical generation retains the admitted authoring context');
	assert.equal(registry.entrySourcePath, 'entry.lua');
	const reloadedImage = reattached.currentBlua32Media.cartridge!;
	assert.equal(reloadedImage.symbols!.metadata.compiledModulePaths[0], 'experiments/actor');
	assert.equal(readBlua32CompiledSource(reloadedImage.sources.get('experiments/actor')!), registry.path2lua['experiments/actor.lua'].src);
	assert.equal(registry.path2lua['entry.lua'].src.startsWith('module<entry>'), true);

	sources.cartridgeBlua32MediaDirty = true;
	const rebuild = prepareBlua32MediaBoot(sources, runtime, true);
	assert.equal(rebuild!.rebuilt.cartridge!.entrySourcePath, 'experiments/actor.lua',
		'a later rebuild keeps the root of the installed generation, not the catalog boot default');
	assert.equal(sources.currentBlua32Media.cartridge!.symbols!.metadata.compiledModulePaths[0], 'experiments/actor',
		'preparing the rebuild does not replace the installed generation');
	const installedRom = cartridge.rom;
	registry.path2lua['experiments/actor.lua'].src = '@';
	assert.throws(() => prepareBlua32MediaBoot(sources, runtime, true));
	assert.equal(cartridge.rom, installedRom);
	assert.equal(registry.entrySourcePath, 'entry.lua', 'installing an entry selection does not change source-context build configuration');
	registry.path2lua['experiments/actor.lua'].src = 'return 43';
	const project = prepareBlua32MediaBoot(sources, runtime, true, {});
	installBlua32Media(sources, runtime, project!);
	assert.equal(registry.entrySourcePath, 'entry.lua');
	assert.equal(sources.currentBlua32Media.cartridge!.symbols!.metadata.compiledModulePaths[0], 'entry');
});
