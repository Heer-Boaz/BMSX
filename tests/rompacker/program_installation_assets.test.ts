import { TEST_CARTRIDGE_CONTEXT_ID, TEST_SYSTEM_CONTEXT_ID, createLoadedTestRuntimeSourceState } from '../helpers/runtime_sources';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScenarioMediaFixture } from '../helpers/scenario_media';
import { MemoryWorkspaceFiles } from '../helpers/workspace_files';
import { loadRomToolingMedia } from '../../toolchain/ts/rompack/media';
import { BIOS_FUNCTION_EXPORTS } from '../../toolchain/ts/rompack/system';
import { encodeBinary } from '../../machine/ts/common/serializer/binencoder';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { OffscreenMachine } from '../../hosts/common/offscreen_machine';
import { Input } from '../../hosts/common/input/manager';
import { HeadlessInputHub } from '../../hosts/node/headless/input';
import { VirtualHeadlessClock } from '../../hosts/node/headless/clock';
import { installBlua32Media, prepareBlua32MediaBoot } from '../../ide/runtime/lua_pipeline';
import { EditorTextModelService } from '../../ide/editor/model/model_service';
import { getTextFileRuntimeSourceStatus } from '../../ide/workbench/services/working_copy/runtime_source_status';
import { openWorkspaceRecords, closeWorkspaceRecords } from '../../ide/workspace/records';
import { saveLuaResourceSource } from '../../ide/workspace/workspace';
import { clearWorkspaceSourceCaches } from '../../ide/workspace/cache';
import { afterTest } from '../helpers/test_cleanup';

test('program installation rebinds authored data to its installed asset without acknowledging a pending edit', async t => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-program-installation-assets-'));
	await openWorkspaceRecords(new MemoryWorkspaceFiles());
	afterTest(t, async () => { await closeWorkspaceRecords(); clearWorkspaceSourceCaches(); await rm(directory, { recursive: true, force: true }); });
	const mapSource = '# authored map\r\nx: 3\r\n', mapBytes = encodeBinary({ x: 3 });
	const mapAsset = { resid: 'map', type: 'data' as const, buffer: mapBytes, source_path: 'map.yaml', sourcemeta: { text: mapSource } };
	const systemSource = 'module<entry>\ncop0.exec = mem[0x10000028]';
	const cartSource = 'module<entry>\nwhile true do halt_until_irq end';
	const media = await buildScenarioMediaFixture(directory, [], {
		systemSource,
		systemModules: BIOS_FUNCTION_EXPORTS.map(exported => ({ path: exported.path, source: 'module<const>\nreturn function(value) return value end' })),
		cartSource, systemAssets: [mapAsset], cartAssets: [mapAsset],
	});
	const loaded = await loadRomToolingMedia(media.systemRom, media.cartRom);
	const sources = createLoadedTestRuntimeSourceState(loaded.system, loaded.cartridge);
	const models = new EditorTextModelService();
	afterTest(t, () => models.clear());
	const maps = ([-1, 0] as const).map(domain => {
		const contextId = domain === -1 ? TEST_SYSTEM_CONTEXT_ID : TEST_CARTRIDGE_CONTEXT_ID;
		const resource = sources.catalog.resources.find(resource => resource.contextId === contextId && resource.path === 'map.yaml')!;
		const model = models.retain(resource, 'yaml', resource.source.sourcemeta!.text);
		assert.equal(getTextFileRuntimeSourceStatus(sources, model), 'applied');
		model.pushEditOperations([{ offset: 0, deleteLength: 0, text: '# pending authored edit\r\n' }]);
		assert.equal(getTextFileRuntimeSourceStatus(sources, model), 'pending');
		return model;
	});
	const clock = new VirtualHeadlessClock();
	const target = new OffscreenMachine(media.systemRom, media.cartRom, PSX_MACHINE_SPEC,
		new Input(clock, new HeadlessInputHub(), -1));
	afterTest(t, () => target.dispose());
	for (const domain of [-1, 0] as const) {
		await saveLuaResourceSource(clock, sources.catalog, { contextId: domain === -1 ? TEST_SYSTEM_CONTEXT_ID : TEST_CARTRIDGE_CONTEXT_ID, path: 'entry.lua' },
			`${domain === -1 ? systemSource : cartSource}\n-- accepted source revision`);
	}
	installBlua32Media(sources, target.runtime, prepareBlua32MediaBoot(sources, target.runtime, true)!);
	for (const model of maps) {
		const resource = sources.catalog.resources.find(resource => resource.contextId === model.identity.contextId && resource.path === model.identity.path)!;
		assert.equal(model.resource, resource, 'program installation rebinds the existing resource to its installed asset');
		assert.equal(resource.source.sourcemeta!.text, mapSource);
		for (const layer of [sources.systemRom, sources.cartridge!.rom]) {
			const asset = layer.index.entries.find(asset => asset.type === 'data' && asset.resid === resource.source.resid)!;
			assert.deepEqual(layer.bytes.subarray(asset.start, asset.end), mapBytes);
		}
		assert.equal(getTextFileRuntimeSourceStatus(sources, model), 'pending', 'program-only installation preserves the original map provenance');
		model.undo();
		assert.equal(getTextFileRuntimeSourceStatus(sources, model), 'applied');
	}
});
