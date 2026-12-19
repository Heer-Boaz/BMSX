import { buildCartridgeToolingLayer } from '../../cartlib/tools/loader';
import { parseCartridgePackage } from '../../machine/ts/rompack/image';
import { createLoadedTestRuntimeSourceState } from './helpers/runtime_sources';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildScenarioMediaFixture } from '../../cartlib/tests/helpers/scenario_media';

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
		const rebuilt = buildBlua32Media(sources, 0x00400000);
		assert.equal(rebuilt.linked.symbols.metadata.optLevel, cartridge);
		const published = layoutBlua32MediaInstallation(sources, rebuilt);
		const reloaded = {
			system: loaded.system,
			cartridge: buildCartridgeToolingLayer(parseCartridgePackage(published.cartridgeLayer.bytes), published.cartridgeLayer.index),
		};
		const next = createLoadedTestRuntimeSourceState(reloaded.system, reloaded.cartridge).currentBlua32Media;
		assert.deepEqual([next.system!, next.cartridge!].map(image => image.symbols!.metadata.optLevel), [system, cartridge]);
	});
}
