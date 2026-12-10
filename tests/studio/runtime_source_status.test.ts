import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScenarioMediaFixture } from '../helpers/scenario_media';
import { createLoadedTestRuntimeSourceState, TEST_SYSTEM_CONTEXT_ID, TEST_CARTRIDGE_CONTEXT_ID } from '../helpers/runtime_sources';
import { MemoryWorkspaceFiles } from '../helpers/workspace_files';
import { loadRomToolingMedia } from '../../toolchain/ts/rompack/media';
import { encodeBinary } from '../../machine/ts/common/serializer/binencoder';
import { createRuntimeSourceState } from '../../ide/runtime/sources';
import { EditorTextModelService } from '../../ide/editor/model/model_service';
import { TextFileSaveService } from '../../ide/workbench/services/working_copy/text_file_save';
import { getTextFileRuntimeSourceInstallations, getTextFileRuntimeSourceStatus } from '../../ide/workbench/services/working_copy/runtime_source_status';
import { openWorkspaceRecords, closeWorkspaceRecords } from '../../ide/workspace/records';
import { clearWorkspaceSourceCaches } from '../../ide/workspace/cache';
import { VirtualHeadlessClock } from '../../hosts/node/headless/clock';
import { afterTest } from '../helpers/test_cleanup';

const SOURCE = 'module<entry>\nreturn 17';
const YAML = '# authored input\nvalue: 3\n';
const AEM = 'events: {}\n';

test('actual installed Lua/YAML/AEM input remains independent of edit, source Save and Undo', async t => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-source-status-'));
	await openWorkspaceRecords(new MemoryWorkspaceFiles());
	const media = await buildScenarioMediaFixture(directory, [], { systemSource: 'module<entry>\nreturn', systemModules: [], cartSource: SOURCE,
		cartAssets: [{ type: 'data', resid: 'map', source_path: 'map.yaml', sourcemeta: { text: YAML }, buffer: encodeBinary({ value: 3 }) },
			{ type: 'aem', resid: 'events', source_path: 'events.aem.yaml', sourcemeta: { text: AEM }, buffer: encodeBinary({}) }] });
	const loaded = await loadRomToolingMedia(media.systemRom, media.cartRom);
	const sources = createLoadedTestRuntimeSourceState(loaded.system, loaded.cartridge), models = new EditorTextModelService();
	const saves = new TextFileSaveService(models, new VirtualHeadlessClock(), sources.catalog);
	afterTest(t, async () => { await saves.shutdown(); models.clear(); await closeWorkspaceRecords(); clearWorkspaceSourceCaches(); await rm(directory, { recursive: true, force: true }); });
	const installed = sources.currentBlua32Media, bytes = sources.cartridge!.rom.bytes;
	for (const [path, mode, source] of [['entry.lua', 'lua', SOURCE], ['map.yaml', 'yaml', YAML], ['events.aem.yaml', 'aem', AEM]] as const) {
		const resource = sources.catalog.resolveResource({ contextId: TEST_CARTRIDGE_CONTEXT_ID, path })!;
		const model = models.retain(resource, mode, source, source, null);
		assert.equal(getTextFileRuntimeSourceStatus(sources, model), 'applied');
		model.pushEditOperations([{ offset: model.buffer.length, deleteLength: 0, text: mode === 'lua' ? '\n-- changed\n' : '# changed\n' }]);
		assert.equal(getTextFileRuntimeSourceStatus(sources, model), 'pending');
		const result = await saves.save(model).completion;
		assert.equal(result.status, 'saved'); assert.equal(model.dirty, false);
		assert.equal(getTextFileRuntimeSourceStatus(sources, model), 'pending', 'source persistence is not installation');
		model.undo();
		assert.equal(getTextFileRuntimeSourceStatus(sources, model), 'applied', 'byte correspondence is independent of persisted dirty state');
		assert.equal(model.dirty, true);
	}
	assert.equal(sources.currentBlua32Media, installed); assert.equal(sources.cartridge!.rom.bytes, bytes);
});

test('status reports the inserted installation of a context and none for an absent cartridge', async t => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-source-installations-'));
	afterTest(t, () => rm(directory, { recursive: true, force: true }));
	const options = { systemSource: 'module<entry>\nreturn', systemModules: [] };
	const a = await buildScenarioMediaFixture(join(directory, 'a'), [], { ...options, cartSource: SOURCE });
	const b = await buildScenarioMediaFixture(join(directory, 'b'), [], { ...options, cartSource: 'module<entry>\nreturn 29' });
	const loaded = await loadRomToolingMedia(a.systemRom, a.cartRom);
	const other = await loadRomToolingMedia(a.systemRom, b.cartRom);
	const seed = createLoadedTestRuntimeSourceState(loaded.system, loaded.cartridge);
	const bindings = { catalog: seed.catalog, systemContextId: TEST_SYSTEM_CONTEXT_ID, cartridgeContextId: TEST_CARTRIDGE_CONTEXT_ID };
	const sources = createRuntimeSourceState(loaded.system, loaded.cartridge, bindings);
	const models = new EditorTextModelService(); afterTest(t, () => models.clear());
	const model = models.retain(sources.catalog.resolveResource({ contextId: TEST_CARTRIDGE_CONTEXT_ID, path: 'entry.lua' })!, 'lua', SOURCE);
	assert.equal(getTextFileRuntimeSourceStatus(sources, model), 'applied');
	const installations = getTextFileRuntimeSourceInstallations(sources, model);
	assert.deepEqual(installations.map(({ domain, status }) => ({ domain, status })), [{ domain: 0, status: 'applied' }]);
	assert.equal(installations[0].image, sources.currentBlua32Media.cartridge);
	for (let query = 0; query < 1000; query++) assert.equal(getTextFileRuntimeSourceInstallations(sources, model), installations);
	const replaced = createRuntimeSourceState(other.system, other.cartridge, bindings);
	assert.deepEqual(getTextFileRuntimeSourceInstallations(replaced, model).map(({ domain, status }) => ({ domain, status })),
		[{ domain: 0, status: 'pending' }]);
	assert.equal(getTextFileRuntimeSourceStatus(replaced, model), 'pending');
	const absent = createRuntimeSourceState(loaded.system, null, { catalog: sources.catalog, systemContextId: TEST_SYSTEM_CONTEXT_ID, cartridgeContextId: null });
	assert.deepEqual(getTextFileRuntimeSourceInstallations(absent, model), []);
	assert.equal(getTextFileRuntimeSourceStatus(absent, model), 'pending');
	assert.equal(models.get(model.identity), model, 'execution attachment changes do not replace a working copy');
});

test('source status follows the installed cartridge generation, without hiding source-only members', async t => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-source-status-generation-'));
	afterTest(t, () => rm(directory, { recursive: true, force: true }));
	const modulePath = 'cartlib/status_library', moduleSource = 'return 17';
	const options = { systemSource: 'module<entry>\nreturn', systemModules: [], cartModules: [{ path: modulePath, source: moduleSource }] };
	const a = await buildScenarioMediaFixture(join(directory, 'a'), [], { ...options,
		cartSource: `module<entry>\nlocal value<const> = require('${modulePath}')\nreturn value` });
	const b = await buildScenarioMediaFixture(join(directory, 'b'), [], { ...options, cartSource: 'module<entry>\nreturn 29' });
	const loaded = await loadRomToolingMedia(a.systemRom, a.cartRom);
	const other = await loadRomToolingMedia(a.systemRom, b.cartRom);
	const seed = createLoadedTestRuntimeSourceState(loaded.system, loaded.cartridge);
	const bindings = { catalog: seed.catalog, systemContextId: TEST_SYSTEM_CONTEXT_ID, cartridgeContextId: TEST_CARTRIDGE_CONTEXT_ID };
	const models = new EditorTextModelService(); afterTest(t, () => models.clear());
	const resource = seed.catalog.resolveResource({ contextId: TEST_CARTRIDGE_CONTEXT_ID, path: `${modulePath}.lua` })!;
	const model = models.retain(resource, 'lua', moduleSource);
	const applied = createRuntimeSourceState(loaded.system, loaded.cartridge, bindings);
	assert.deepEqual(getTextFileRuntimeSourceInstallations(applied, model).map(({ domain, status }) => ({ domain, status })),
		[{ domain: 0, status: 'applied' }]);
	assert.equal(getTextFileRuntimeSourceStatus(applied, model), 'applied');
	const sourceOnly = createRuntimeSourceState(other.system, other.cartridge, bindings);
	assert.deepEqual(getTextFileRuntimeSourceInstallations(sourceOnly, model).map(({ domain, status }) => ({ domain, status })),
		[{ domain: 0, status: 'source_only' }]);
	assert.equal(getTextFileRuntimeSourceStatus(sourceOnly, model), 'source_only');
});
