import { TEST_CARTRIDGE_CONTEXT_ID } from './helpers/runtime_sources';
import { createLoadedTestRuntimeSourceState } from './helpers/runtime_sources';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildScenarioTestSourceAssets, collectScenarioTestSourceFiles } from '../../scripts/rompacker/scenario_test_sources';
import { prepareRomInputs } from '../../scripts/rompacker/build_inputs';
import { scenarioTestAssetId } from '../../toolchain/ts/rompack/scenario_test';
import { prepareMediaBuild, type MediaBuildOptions } from '../../scripts/rompacker/build';
import { RomArtifactStore } from '../../scripts/rompacker/artifacts';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCartridgeIndex } from '../../toolchain/ts/rompack/loader';
import { loadRomToolingMedia } from '../../toolchain/ts/rompack/media';

import { createTextResource } from '../workspace/workspace';
import { openWorkspaceRecords, closeWorkspaceRecords } from '../workspace/records';
import { MemoryWorkspaceFiles } from './helpers/workspace_files';
import { VirtualHeadlessClock } from '../../hosts/node/headless/clock';
import { EditorTextModelService } from '../editor/model/model_service';
import { ScenarioRunService } from '../workbench/services/testing/scenario_runs';
import { OffscreenMachine } from '../common/offscreen_machine';
import { TestInput } from '../testing/input';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { setImmediate } from 'node:timers/promises';
import { afterTest } from '../../tests/helpers/test_cleanup';

const STUDIO_SCENARIO_PATH = 'carts/studio_test/tests/studio_assert.lua';

test('debug scenario discovery packages each authored assertion as one source-only Lua asset', async () => {
	const sourceFiles = collectScenarioTestSourceFiles('carts/studio_test');
	const inputs = await prepareRomInputs([], sourceFiles, { kind: 'filesystem' });
	const collected = { sourceFiles, assets: buildScenarioTestSourceAssets(sourceFiles.map(file => inputs.files.get(file)!)) };
	const sourceIndex = collected.assets.findIndex(
		asset => asset.source_path === STUDIO_SCENARIO_PATH,
	);
	assert.notEqual(sourceIndex, -1);
	const asset = collected.assets[sourceIndex];
	assert.equal(collected.sourceFiles[sourceIndex].endsWith(STUDIO_SCENARIO_PATH), true);
	assert.equal(asset.resid, scenarioTestAssetId(STUDIO_SCENARIO_PATH));
	assert.equal(asset.type, 'lua');
	assert.equal(asset.normalized_source_path, STUDIO_SCENARIO_PATH);
	assert.equal(asset.program_module, false);
	assert.match(Buffer.from(asset.buffer!).toString('utf8'), /\bboot = function\(t\)/);
});

test('a debug cart with no packed tests can execute its first workspace-created suite; rebuild preserves source-only membership', async t => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-first-scenario-'));
	afterTest(t, () => rm(directory, { recursive: true, force: true }));
	const resources = join(directory, 'res');
	const store = new RomArtifactStore(join(directory, 'store'));
	await mkdir(resources);
	await writeFile(join(resources, 'manifest.rommanifest'), 'title: First scenario\nhardware:\n  - type: rom\n');
	await writeFile(join(directory, 'entry.lua'), 'module<entry>\nwhile true do halt_until_irq end');
	let build = 0;
	const stageBuild = async (options: MediaBuildOptions) => {
		const stage = store.staging(`scenario-${build++}`);
		const result = await prepareMediaBuild(options, store, stage, () => {});
		await store.publishBuild(stage, result);
		return result.artifact;
	};
	// A cart links against the BIOS build exported from its store.
	const exportBios = async (debug: boolean) => {
		const artifact = await stageBuild({ domain: 'system', debug, optLevel: 0, force: false, inputAccess: { kind: 'filesystem' } });
		const output = join(directory, 'bios');
		await store.export(artifact, output);
		await store.recordExport(artifact, output);
		return join(output, artifact.outputs.find(file => file.file.endsWith('.rom'))!.file);
	};
	const compile = (debug: boolean) => store.withSharedAccess(async () => stageBuild({
		domain: 'cart', target: 'fresh', debug, optLevel: 0, force: false, respath: resources, systemRom: await exportBios(debug), inputAccess: { kind: 'filesystem' },
	}));
	const receipt = await compile(true);
	const first = store.directory(receipt.id), bios = store.directory(receipt.systemId!);
	const system = await readFile(join(bios, 'system/bmsx-bios.debug.rom'));
	const cartridge = await readFile(join(first, 'fresh.debug.rom'));
	const media = await loadRomToolingMedia(system, cartridge, {
		system: await readFile(join(bios, 'system/index.bin')),
		cartridge: await readFile(join(first, 'index.bin')),
	});
	const index = media.cartridge!.index;
	assert.equal(index.entries.some(entry => entry.source_path?.endsWith('_assert.lua')), false);
	assert.equal(index.entries.find(entry => entry.source_path === 'tests/guest/execution.lua')!.program_module, false);
	assert.ok(!index.entries.some(entry => entry.source_path?.startsWith('cartlib/')));
	const sources = createLoadedTestRuntimeSourceState(media.system, media.cartridge);
	const authoring = new OffscreenMachine(system, cartridge, PSX_MACHINE_SPEC, new TestInput());
	const models = new EditorTextModelService();
	await openWorkspaceRecords(new MemoryWorkspaceFiles());
	afterTest(t, async () => { models.clear(); authoring.dispose(); await closeWorkspaceRecords(); });
	const source = "return { kind = 'unit', tests = { first = function() assert(2 + 2 == 4) end } }";
	await createTextResource(new VirtualHeadlessClock(), sources.catalog, { contextId: TEST_CARTRIDGE_CONTEXT_ID, relativePath: 'first_assert.lua', contents: source });
	models.retain(sources.catalog.resolveResource({ contextId: TEST_CARTRIDGE_CONTEXT_ID, path: 'entry.lua' })!, 'lua',
		'end end -- unit compilation must not rebuild an unrelated gameplay entry');
	const installed = sources.currentBlua32Media;
	let published: Uint8Array | null = null;
	const runs = new ScenarioRunService(models, sources, new Map(), PSX_MACHINE_SPEC, (system, cartridge, model, input) => {
		published = cartridge;
		return new OffscreenMachine(system, cartridge, model, input);
	});
	afterTest(t, () => runs.dispose());
	const run = runs.start(runs.collection.findModuleBySourcePath(TEST_CARTRIDGE_CONTEXT_ID, 'first_assert.lua').id);
	for (let grant = 0; runs.active && grant < 10000; grant++) { runs.advance(); await setImmediate(); }
	assert.equal(run.state, 'passed', JSON.stringify(run.items[0].failures));
	assert.equal(authoring.runtime.machine.scheduler.currentNowCycles(), 0, 'the authoring machine did not execute');
	assert.equal(sources.currentBlua32Media, installed);
	assert.equal(sources.cartridge!.rom.bytes, cartridge);
	assert.equal(Buffer.from(published!).includes(source), false, 'derived test ROM contains no source text');
	await writeFile(join(directory, 'first_assert.lua'), source);
	// res/ is also a resource-scan root: assertions there must not become gameplay code.
	await writeFile(join(resources, 'second_assert.lua'), source);
	for (const debug of [true, false]) {
		const output = store.directory((await compile(debug)).id);
		const filename = join(output, debug ? 'fresh.debug.rom' : 'fresh.rom');
		const rebuilt = await parseCartridgeIndex(await readFile(filename), await readFile(join(output, 'index.bin')));
		for (const path of ['first_assert.lua', 'res/second_assert.lua']) {
			const suite = rebuilt.entries.find(entry => entry.source_path === path);
			if (debug) { assert.ok(suite, path); assert.equal(suite.resid, scenarioTestAssetId(path)); assert.equal(suite.program_module, false); }
			else assert.equal(suite, undefined, 'release media omits test sources');
		}
	}
});
