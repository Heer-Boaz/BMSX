import { TEST_CARTRIDGE_CONTEXT_ID } from './helpers/runtime_sources';
import { createLoadedTestRuntimeSourceState } from './helpers/runtime_sources';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { captureCart } from 'bmsx-sdk/scripts/rompacker/build';
import { captureBios } from 'bmsx-sdk/scripts/rompacker/bios_build';
import { stageUnit } from 'bmsx-sdk/scripts/rompacker/stage';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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


test('a suite runs from the workspace without changing the game ROM or its index', async t => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-first-scenario-'));
	t.after(() => rm(directory, { recursive: true, force: true }));
	const resources = join(directory, 'res');
	await mkdir(resources);
	await writeFile(join(resources, 'manifest.rommanifest'), 'shortname: fresh\ntitle: First scenario\nbuttons: []\nhardware:\n  - type: rom\n');
	await writeFile(join(directory, 'entry.lua'), 'module<entry>\nwhile true do await interrupt end');
	const output = join(directory, 'dist');
	await stageUnit(await captureBios({ projectRoot: 'machine/bios', optLevel: 3 }, () => {}), output, () => {});
	const systemRom = join(output, 'system/bmsx-bios.rom');
	const compile = async () => stageUnit(await captureCart({ projectRoot: directory, manifest: join(resources, 'manifest.rommanifest'),
		libraries: [], attachments: [], optLevel: 3, systemRom, inputAccess: { kind: 'filesystem' } }, () => {}), output, () => {});
	await compile();
	const system = await readFile(systemRom);
	const cartridge = await readFile(join(output, 'fresh.rom'));
	const external = await readFile(join(output, 'fresh.d/index.bin'));
	const media = await loadRomToolingMedia(system, cartridge, {
		system: await readFile(join(output, 'system/bmsx-bios.d/index.bin')),
		cartridge: external,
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
	await writeFile(join(resources, 'second_assert.lua'), 'invalid syntax end');
	await compile();
	assert.deepEqual(await readFile(join(output, 'fresh.rom')), cartridge);
	assert.deepEqual(await readFile(join(output, 'fresh.d/index.bin')), external);
});
