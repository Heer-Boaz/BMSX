import { saveLuaResourceSource } from '../../ide/workspace/workspace';
import { VirtualHeadlessClock } from '../../hosts/node/headless/clock';
import { TEST_CARTRIDGE_CONTEXT_ID } from '../helpers/runtime_sources';
import { createLoadedTestRuntimeSourceState } from '../helpers/runtime_sources';
import { beforeEach, afterEach } from 'node:test';
import { openWorkspaceRecords, closeWorkspaceRecords } from '../../ide/workspace/records';
import { MemoryWorkspaceFiles } from '../helpers/workspace_files';
import { IO_CART_STATUS } from '../../machine/ts/spec/bmsx/io';
import { createScenarioTestSourceRecord } from '../helpers/scenario_sources';
import { registerLuaSourceRecord } from '../../ide/runtime/source_registry';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { buildScenarioMediaFixture, SCENARIO_FIXTURE_TEST_SOURCE_PATH } from '../helpers/scenario_media';
import { enterCartridgeSources } from '../../ide/runtime/sources';
import { EditorTextModelService, editorTextModelService } from '../../ide/editor/model/model_service';
import { ScenarioRunService } from '../../ide/workbench/services/testing/scenario_runs';
import { OffscreenMachine } from '../../hosts/common/offscreen_machine';
import { TestInput } from '../../ide/testing/input';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { captureRuntimeMachineState } from '../../machine/ts/machine/runtime/machine_state';
import { workspaceDirtyRecords } from '../../ide/workbench/workspace/state';
import { buildWorkspaceDirtyEntryPath } from '../../ide/workspace/files';
import { afterTest } from '../helpers/test_cleanup';

test('Studio reboots a suite target, retains a failed machine and leaves the authoring machine untouched', async t => {
	afterTest(t, () => { workspaceDirtyRecords.clear(); editorTextModelService.clear(); });
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-isolation-'));
	try {
		const source = `local fixture = require('cartlib/testing/fixture')
bss scratch: word[1]
return { kind = 'unit', tests = {
 first = function() assert(fixture == 'edited helper'); isolated = 9; scratch[0] = 42 end,
 second = function() assert(isolated == nil and scratch[0] == 0, 'reset did not reinitialize the program'); error('retained failure') end,
 third = function() assert(isolated == nil); carried = 17 end,
} }`;
		const other = {
			path: 'tests/carts/example/second_assert.lua',
			source: "return { kind = 'unit', tests = { different_image = function() assert(getglobal('carried') == nil, 'previous suite leaked state') end } }",
		};
		const fixture = await buildScenarioMediaFixture(directory, [{ path: SCENARIO_FIXTURE_TEST_SOURCE_PATH, source }, other], {
			systemSource: `module<entry>\nrequire('base')\ncoroutine = require('coroutine')\ncop0.exec = mem[0x10000028]`,
			systemModules: [
				{ path: 'base', source: `local raise<const> = __bmsx_error\nassert = function(value, message) if not value then raise(message) end return value end\nerror = raise\nsetmetatable = __bmsx_setmetatable\ngetglobal = __bmsx_getglobal` },
			],
			cartSource: `module<entry>\nerror('do not run the game for unit cases')`,
		});
		const media = fixture.tooling;
		const sources = createLoadedTestRuntimeSourceState(media.system, media.cartridge);
		const authoring = new OffscreenMachine(fixture.systemRom, fixture.cartRom, PSX_MACHINE_SPEC, new TestInput());

		const targets: OffscreenMachine<TestInput>[] = [];
		const disposed = new Set<OffscreenMachine<TestInput>>();
		let constructionFailure: Error | undefined;
		const models = new EditorTextModelService();
		const runs = new ScenarioRunService(models, sources, new Map(), PSX_MACHINE_SPEC,
			(systemRom, cartridges, model, input) => {
				if (constructionFailure) throw constructionFailure;
				const target = new OffscreenMachine(systemRom, cartridges, model, input);
				assert.notEqual(input, authoring.input);
				const dispose = target.dispose.bind(target);
				target.dispose = () => { assert.equal(disposed.has(target), false); disposed.add(target); dispose(); };
				targets.push(target);
				return target;
			});
		const collection = runs.collection;
		const module = collection.findModuleBySourcePath(TEST_CARTRIDGE_CONTEXT_ID, SCENARIO_FIXTURE_TEST_SOURCE_PATH);
		// A saved source-only helper does not dirty the gameplay image. Test compilation
		// still consumes it, independently of unsaved editor models.
		const helper = sources.catalog.getContext(TEST_CARTRIDGE_CONTEXT_ID).luaSources.module2lua['cartlib/testing/fixture'];
		helper.src = helper.base_src = `return 'edited helper'`;
		workspaceDirtyRecords.set(buildWorkspaceDirtyEntryPath(sources.catalog.getContext(TEST_CARTRIDGE_CONTEXT_ID).projectRootPath, TEST_CARTRIDGE_CONTEXT_ID, helper.source_path),
			{ contents: 'return "foreign helper"', updatedAt: helper.update_timestamp + 1 });
		const suite = models.retain(sources.catalog.luaResources.find(resource => resource.path === SCENARIO_FIXTURE_TEST_SOURCE_PATH)!, 'lua', source);
		suite.pushEditOperations([{ offset: source.indexOf('first ='), deleteLength: 5, text: 'captured' }]);
		const capturedVersion = suite.version;
		const capturedSource = suite.buffer.getText();
		editorTextModelService.retain(suite.resource, 'lua', 'end end -- foreign document');
		const helperModel = models.retain(sources.catalog.luaResources.find(resource => resource.path === helper.source_path)!, 'lua', helper.src);
		const originalState = captureRuntimeMachineState(authoring.runtime);
		const originalMedia = sources.currentBlua32Media;
		const originalSource = sources.catalog.getContext(TEST_CARTRIDGE_CONTEXT_ID).luaSources.module2lua['cartlib/testing/fixture'].src;
		const accepted = runs.start(module.parentId);
		let completed = false;
		const completion = runs.wait(accepted).then(run => { completed = true; return run; });
		suite.pushEditOperations([{ offset: 0, deleteLength: suite.buffer.length, text: 'end end -- later typing' }]);
		helperModel.pushEditOperations([{ offset: 0, deleteLength: helperModel.buffer.length, text: 'return "later helper"' }]);
		for (let preparation = 0; runs.active && runs.session?.execution == null && preparation < 10000; preparation++) await setImmediate();
		assert.equal(completed, false, 'preparation is not test completion');
		for (let grants = 0; runs.active && grants < 10000; grants += 1) {
			runs.advance();
			await setImmediate();
		}
		assert.equal(runs.active, false);
		assert.equal(await completion, accepted);
		assert.equal(completed, true);
		assert.deepEqual(runs.results.runs[0].items.map(item => item.state), ['passed', 'failed', 'passed', 'passed'],
			JSON.stringify(runs.results.runs[0].items.map(item => item.failures)));
		assert.equal(runs.results.runs[0].items[3].test.caseName, 'different_image');
		assert.equal(runs.results.runs[0].items[0].test.caseName, 'captured');
		assert.equal(runs.results.runs[0].items[0].sourceRevision, capturedVersion);
		const recorded = runs.results.runs[0].items[0];
		assert.equal(recorded.source, capturedSource);
		suite.undo(); helperModel.undo();
		assert.equal(targets.length, 2, 'cases reboot on the same machine, even with a new fixture ROM; only retention needs another machine');
		assert.deepEqual([...disposed], [targets[1]], 'only the failed machine remains retained');
		assert.equal(runs.session!.failedExecution!.target, targets[0]);
		assert.equal(runs.session!.failedExecution!.result.test.caseName, 'second');
		assert.equal(runs.session!.failedExecution!.result.failures[0].message, 'retained failure');
		assert.notEqual(runs.session!.failedExecution!.target.runtime, authoring.runtime);
		assert.deepEqual(captureRuntimeMachineState(authoring.runtime), originalState);
		assert.equal(sources.currentBlua32Media, originalMedia);
		assert.equal(sources.catalog.getContext(TEST_CARTRIDGE_CONTEXT_ID).luaSources.module2lua['cartlib/testing/fixture'].src, originalSource);
		assert.equal(sources.cartridgeBlua32MediaDirty, false);
		const addedSource = "local helper = require('cartlib/testing/fixture')\nreturn { kind = 'unit', tests = { added = function() assert(helper == 'edited helper') end } }";
		const added = createScenarioTestSourceRecord('tests/carts/example/new_assert.lua', 99, addedSource);
		registerLuaSourceRecord(sources.catalog.getContext(TEST_CARTRIDGE_CONTEXT_ID).luaSources, added);
		sources.cartridgeBlua32MediaDirty = true; // The workspace admission owner marks this build input.
		collection.refresh();
		const addedModule = collection.findModuleBySourcePath(TEST_CARTRIDGE_CONTEXT_ID, added.source_path);
		runs.start(addedModule.id);
		assert.equal(disposed.has(targets[0]), true, 'a new run releases the previous failed machine');
		for (let grant = 0; runs.active && grant < 10000; grant++) { runs.advance(); await setImmediate(); }
		assert.equal(runs.active, false);
		assert.equal(runs.results.runs[0].state, 'passed', JSON.stringify(runs.results.runs[0].items[0].failures));
		assert.deepEqual(captureRuntimeMachineState(authoring.runtime), originalState);
		assert.equal(sources.currentBlua32Media, originalMedia);
		assert.equal(added.src, addedSource);
		constructionFailure = new Error('offscreen machine could not be constructed');
		await runs.wait(runs.start(addedModule.id));
		assert.equal(runs.active, false);
		assert.equal(runs.results.runs[0].items[0].failures[0].phase, 'prepare');
		assert.equal(runs.results.runs[0].items[0].failures[0].message, constructionFailure.message);
		assert.deepEqual(captureRuntimeMachineState(authoring.runtime), originalState);
		constructionFailure = undefined;
		const targetCount = targets.length;
		const restoring = runs.start(addedModule.id);
		models.clear(); // Autosave restoration replaces models without replacing the workbench.
		await runs.wait(restoring);
		await setImmediate();
		assert.equal(runs.results.runs[0].state, 'cancelled');
		assert.equal(runs.active, false); assert.equal(runs.session, null);
		assert.equal(targets.length, targetCount, 'retired preparation cannot construct a target');
		runs.start(addedModule.id);
		for (let grant = 0; runs.active && grant < 10000; grant++) { runs.advance(); await setImmediate(); }
		assert.equal(runs.results.runs[0].state, 'passed', 'rehydrated workspace can run again');
		const shuttingDown = runs.start(addedModule.id);
		runs.dispose();
		await runs.wait(shuttingDown);
		await setImmediate();
		assert.equal(runs.results.runs[0].state, 'cancelled');
		assert.equal(targets.length, targetCount + 1, 'shutdown cannot publish a pending target');
		assert.throws(() => runs.start(addedModule.id), /closed/);
		models.clear(); editorTextModelService.clear();
		assert.equal(recorded.source, capturedSource, 'target and document disposal cannot rewrite recorded suite evidence');
		assert.equal(disposed.size, targets.length);
		authoring.dispose();
	} finally { await rm(directory, { recursive: true, force: true }); }
});

test('Scenario compilation reads saved test-only libraries without dirtying or rebuilding the gameplay image', async t => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-test-library-'));
	afterTest(t, () => rm(directory, { recursive: true, force: true }));
	const source = `local helper = require('cartlib/scenario_helper')
return { kind = 'unit', tests = { saved = function() assert(helper == 37) end } }`;
	const fixture = await buildScenarioMediaFixture(directory, [{ path: SCENARIO_FIXTURE_TEST_SOURCE_PATH, source }], {
		systemSource: `module<entry>\nrequire('base')\ncoroutine = require('coroutine')\ncop0.exec = mem[0x10000028]`,
		systemModules: [
			{ path: 'base', source: `local raise<const> = __bmsx_error\nassert = function(value) if not value then raise('old library source') end return value end\nsetmetatable = __bmsx_setmetatable` },
		],
		cartSource: 'module<entry>\nreturn',
		cartAssets: [{ resid: 'cartlib/scenario_helper', type: 'lua', program_module: false,
			source_path: 'cartlib/scenario_helper.lua', normalized_source_path: 'cartlib/scenario_helper.lua', buffer: Buffer.from('return 1') }],
	});
	const media = fixture.tooling;
	const sources = createLoadedTestRuntimeSourceState(media.system, media.cartridge);
	const cartridge = sources.cartridge!;
	const helper = sources.catalog.getContext(cartridge.contextId).luaSources.module2lua['cartlib/scenario_helper'];
	assert.equal(helper.sourceKind, 'library');
	assert.equal(cartridge.installedBlua32Sources.has(helper.module_path), false);
	await saveLuaResourceSource(new VirtualHeadlessClock(), sources.catalog, { contextId: cartridge.contextId, path: helper.source_path }, 'return 37');
	const models = new EditorTextModelService();
	const runs = new ScenarioRunService(models, sources, new Map(), PSX_MACHINE_SPEC,
		(systemRom, cartridges, model, input) => new OffscreenMachine(systemRom, cartridges, model, input));
	afterTest(t, () => { runs.dispose(); models.clear(); });
	const entry = sources.catalog.resolveResource({ contextId: cartridge.contextId, path: 'entry.lua' })!;
	models.retain(entry, 'lua', 'end end -- an unrelated gameplay draft must not enter a unit fixture');
	const installed = sources.currentBlua32Media;
	const module = runs.collection.findModuleBySourcePath(TEST_CARTRIDGE_CONTEXT_ID, SCENARIO_FIXTURE_TEST_SOURCE_PATH);
	const run = runs.start(module.id);
	for (let grant = 0; runs.active && grant < 10000; grant++) { runs.advance(); await setImmediate(); }
	await runs.wait(run);
	assert.equal(run.state, 'passed', JSON.stringify(run.items[0].failures));
	assert.equal(cartridge.rom.bytes, fixture.cartRom);
	assert.equal(sources.currentBlua32Media, installed);
	assert.equal(sources.cartridgeBlua32MediaDirty, false);
});

test('cartridge test runs keep their ROM data and source identity; runner errors stop the run', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-test-cartridge-'));
	try {
		const source = `return { kind = 'integration', tests = {
 cartridge = function(t)
  t:wait_ticks(1)
  assert(mem[${IO_CART_STATUS}] & 1 == 1)
  assert(mem[0x10000000] ~= 0)
 end,
 location = function() error('source identity') end,
 after = function() end,
} }`;
		const fixture = await buildScenarioMediaFixture(directory, [{ path: SCENARIO_FIXTURE_TEST_SOURCE_PATH, source }], {
			systemSource: `module<entry>\nrequire('base')\ncoroutine = require('coroutine')\ncop0.exec = mem[0x10000028]`,
			systemModules: [
				{ path: 'base', source: `local raise<const> = __bmsx_error\nassert = function(value, message) if not value then raise(message) end return value end\nerror = raise\nsetmetatable = __bmsx_setmetatable` },
			], cartSource: `module<entry>\nwhile true do halt_until_irq end`,
		});
		const media = fixture.tooling;
		const sources = createLoadedTestRuntimeSourceState(media.system, media.cartridge);
		const authoring = new OffscreenMachine(fixture.systemRom, fixture.cartRom, PSX_MACHINE_SPEC, new TestInput());

		const models = new EditorTextModelService();
		const runs = new ScenarioRunService(models, sources, new Map(), PSX_MACHINE_SPEC,
			(systemRom, cartridge, model, input) => new OffscreenMachine(systemRom, cartridge, model, input));
		const collection = runs.collection;
		enterCartridgeSources(sources);
		assert.equal(collection.refresh(), false, 'execution-domain changes do not change authored discovery');
		assert.equal(collection.roots.some(root => root.contextId === TEST_CARTRIDGE_CONTEXT_ID), true);
		assert.equal(collection.refresh(), false);
		const module = collection.findModuleBySourcePath(TEST_CARTRIDGE_CONTEXT_ID, SCENARIO_FIXTURE_TEST_SOURCE_PATH);
		runs.start(module.id, 'run');
		for (let grant = 0; runs.active && grant < 10000; grant++) { runs.advance(); await setImmediate(); }
		assert.equal(runs.active, false);
		assert.deepEqual(runs.results.runs[0].items.map(item => item.state), ['passed', 'failed', 'passed']);
		assert.equal(runs.results.runs[0].items[1].failures[0].location!.resource.contextId, TEST_CARTRIDGE_CONTEXT_ID);
		assert.equal(runs.results.runs[0].items[1].failures[0].location!.resource.path, SCENARIO_FIXTURE_TEST_SOURCE_PATH);
		runs.start(module.id, 'run');
		for (let preparation = 0; runs.active && runs.session?.execution == null && preparation < 10000; preparation++) await setImmediate();
		runs.session!.execution!.advance = () => { throw new Error('infrastructure failure'); };
		runs.advance();
		assert.equal(runs.active, false);
		assert.deepEqual(runs.results.runs[0].items.map(item => item.state), ['failed', 'skipped', 'skipped']);
		assert.equal(runs.results.runs[0].items[0].failures[0].phase, 'runner');
		runs.dispose(); models.clear(); editorTextModelService.clear(); authoring.dispose();
	} finally { await rm(directory, { recursive: true, force: true }); }
});

// Source-refresh operations use a real workspace owner, separate from recovery.
beforeEach(() => openWorkspaceRecords(new MemoryWorkspaceFiles()));
afterEach(() => closeWorkspaceRecords());

test('A refused test source fails its run where the refusal is written, without a stack', async t => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-refused-test-'));
	afterTest(t, () => rm(directory, { recursive: true, force: true }));
	const fixture = await buildScenarioMediaFixture(directory, [{ path: SCENARIO_FIXTURE_TEST_SOURCE_PATH, source: "return { kind = 'unit', tests = {} }" }], {
		systemSource: `module<entry>\nrequire('base')\ncoroutine = require('coroutine')\ncop0.exec = mem[0x10000028]`,
		systemModules: [{ path: 'base', source: `assert = function(value) return value end\nsetmetatable = __bmsx_setmetatable` }],
		cartSource: 'module<entry>\nreturn',
	});
	const sources = createLoadedTestRuntimeSourceState(fixture.tooling.system, fixture.tooling.cartridge);
	const models = new EditorTextModelService();
	const runs = new ScenarioRunService(models, sources, new Map(), PSX_MACHINE_SPEC,
		(systemRom, cartridges, model, input) => new OffscreenMachine(systemRom, cartridges, model, input));
	afterTest(t, () => { runs.dispose(); models.clear(); });
	const module = runs.collection.findModuleBySourcePath(TEST_CARTRIDGE_CONTEXT_ID, SCENARIO_FIXTURE_TEST_SOURCE_PATH);
	const resource = sources.catalog.resolveResource({ contextId: TEST_CARTRIDGE_CONTEXT_ID, path: SCENARIO_FIXTURE_TEST_SOURCE_PATH })!;
	models.retain(resource, 'lua', "return { kind = 'unit', tests = {\n refused = function() return missing end,\n} }");
	const run = runs.start(module.id);
	await runs.wait(run);
	const failure = run.items[0].failures[0];
	assert.equal(run.state, 'failed');
	assert.equal(failure.phase, 'prepare');
	assert.deepEqual(failure.location, { resource: { contextId: TEST_CARTRIDGE_CONTEXT_ID, path: SCENARIO_FIXTURE_TEST_SOURCE_PATH }, line: 2, column: 30 });
	assert.equal(failure.stackTrace, undefined);
});
