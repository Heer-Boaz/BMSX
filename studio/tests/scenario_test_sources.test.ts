import { TEST_CARTRIDGE_CONTEXT_ID } from './helpers/runtime_sources';
import { createLoadedTestRuntimeSourceState } from './helpers/runtime_sources';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { scenarioTestAssetId } from 'bmsx/toolchain/ts/rompack/scenario_test';
import { prepareCartLink } from 'bmsx/scripts/rompacker/build';
import { prepareBiosBuild } from 'bmsx/scripts/rompacker/bios_build';
import type { PreparedRomArtifact } from 'bmsx/scripts/rompacker/artifacts';
import { RomArtifactStore } from 'bmsx/scripts/rompacker/artifacts';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { romCompanion } from 'bmsx/toolchain/ts/rompack/build_manifest';
import { join } from 'node:path';
import { parseCartridgeIndex } from 'cartlib/tools/loader';
import { loadRomToolingMedia } from 'cartlib/tools/media';

import { createTextResource } from '../workspace/workspace';
import { openWorkspaceRecords, closeWorkspaceRecords } from '../workspace/records';
import { MemoryWorkspaceFiles } from './helpers/workspace_files';
import { VirtualHeadlessClock } from 'bmsx-hosts/node/headless/clock';
import { EditorTextModelService } from '../editor/model/model_service';
import { ScenarioRunService } from '../workbench/services/testing/scenario_runs';
import { OffscreenMachine } from '../common/offscreen_machine';
import { TestInput } from '../testing/input';
import { PSX_MACHINE_SPEC } from 'bmsx-spec/bmsx/model';
import { setImmediate } from 'node:timers/promises';


test('a debug cart with no packed tests can execute its first workspace-created suite; rebuild preserves source-only membership', async t => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-first-scenario-'));
	t.after(() => rm(directory, { recursive: true, force: true }));
	const resources = join(directory, 'res');
	const store = new RomArtifactStore(join(directory, 'store'));
	await mkdir(resources);
	await writeFile(join(resources, 'manifest.rommanifest'), 'title: First scenario\nhardware:\n  - type: rom\n');
	await writeFile(join(directory, 'entry.lua'), 'module<entry>\nwhile true do halt_until_irq end');
	let build = 0;
	const stageBuild = async (prepare: (stage: string) => Promise<PreparedRomArtifact>) => {
		const stage = store.staging(`scenario-${build++}`);
		const result = await prepare(stage);
		await store.publishBuild(stage, result);
		return result.artifact;
	};
	// A cart links against the BIOS build exported from its store.
	const exportBios = async (debug: boolean) => {
		const artifact = await stageBuild(stage => prepareBiosBuild({ debug, optLevel: 0, force: false }, store, stage, () => {}));
		const output = join(directory, 'bios');
		await store.export(artifact, output);
		await store.recordExport(artifact, output);
		return join(output, artifact.rom.file);
	};
	const compile = (debug: boolean) => store.withSharedAccess(async () => {
		const systemRom = await exportBios(debug);
		return stageBuild(stage => prepareCartLink({ target: 'fresh', projectRoot: directory, manifest: join(resources, 'manifest.rommanifest'), attachments: [],
			debug, optLevel: 0, force: false, systemRom, inputAccess: { kind: 'filesystem' } }, store, stage, () => {}));
	});
	const receipt = await compile(true);
	const first = store.directory(receipt.id), bios = store.directory(receipt.systemId!);
	const system = await readFile(join(bios, 'system/bmsx-bios.debug.rom'));
	const cartridge = await readFile(join(first, 'fresh.debug.rom'));
	const media = await loadRomToolingMedia(system, cartridge, {
		system: await readFile(join(bios, 'system/bmsx-bios.debug/index.bin')),
		cartridge: await readFile(join(first, 'fresh.debug/index.bin')),
		resources: null,
	});
	const index = media.cartridge!.index;
	assert.equal(index.entries.some(entry => entry.source_path?.endsWith('_assert.lua')), false);
	assert.ok(!index.entries.some(entry => entry.source_path?.startsWith('cartlib/')));
	const sources = createLoadedTestRuntimeSourceState(media.system, media.cartridge);
	const authoring = new OffscreenMachine(system, cartridge, PSX_MACHINE_SPEC, new TestInput());
	const models = new EditorTextModelService();
	await openWorkspaceRecords(new MemoryWorkspaceFiles());
	t.after(async () => { models.clear(); authoring.dispose(); await closeWorkspaceRecords(); });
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
	t.after(() => runs.dispose());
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
		const rebuilt = await parseCartridgeIndex(await readFile(filename), await readFile(join(romCompanion(filename), 'index.bin')), null);
		for (const path of ['first_assert.lua', 'res/second_assert.lua']) {
			const suite = rebuilt.entries.find(entry => entry.source_path === path);
			if (debug) { assert.ok(suite, path); assert.equal(suite.resid, scenarioTestAssetId(path)); assert.equal(suite.program_module, false); }
			else assert.equal(suite, undefined, 'release media omits test sources');
		}
	}
});
