import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { EditorTextModelService } from '../../ide/editor/model/model_service';
import { ScenarioRunService } from '../../ide/workbench/services/testing/scenario_runs';
import { closeWorkspaceRecords, openWorkspaceRecords } from '../../ide/workspace/records';
import { OffscreenMachine } from '../../hosts/common/offscreen_machine';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { loadRomToolingMedia } from '../../toolchain/ts/rompack/media';
import { COROUTINE_FIRMWARE_MODULES } from '../helpers/firmware_modules';
import { createLoadedTestRuntimeSourceState, TEST_CARTRIDGE_CONTEXT_IDS } from '../helpers/runtime_sources';
import { buildScenarioMediaFixture, SCENARIO_FIXTURE_TEST_SOURCE_PATH } from '../helpers/scenario_media';
import { afterTest } from '../helpers/test_cleanup';
import { MemoryWorkspaceFiles } from '../helpers/workspace_files';

test('integration Play releases the original statement when IRQ probes interrupt its waiting driver', async t => {
	openWorkspaceRecords(new MemoryWorkspaceFiles());
	afterTest(t, closeWorkspaceRecords);
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-integration-irq-'));
	afterTest(t, () => rm(directory, { recursive: true, force: true }));
	const source = `local game<const> = require('game')
return { kind = 'integration', tests = {
 resumes = function(t)
  t:wait_until('entry after IRQ delivery', function() return game.ready end, 16)
  t:wait_until('ordinary IRQ handler', function() return game.interrupts > 0 end, 16)
  local before = game.updates
  t:wait_ticks(3)
  assert(game.updates > before, 'Play did not resume the original game statement')
 end,
} }`;
	const media = await buildScenarioMediaFixture(directory, [{ path: SCENARIO_FIXTURE_TEST_SOURCE_PATH, source }], {
		systemSource: "module<entry>\nrequire('base')\ncoroutine = require('coroutine')", launchCartridge: true,
		systemModules: [
			{ path: 'base', source: "local raise<const> = require('kernel/raise')\nassert = function(value, message) if not value then raise(message) end return value end\nerror = raise\nsetmetatable = require('kernel/set_metatable')" },
			...COROUTINE_FIRMWARE_MODULES,
		],
		cartSource: `module<entry>
require('interrupts')
local game<const> = require('game')
game.ready = true
while true do
 game.updates = game.updates + 1
 halt_until_irq
end`,
		cartModules: [
			{ path: 'game', source: 'return { ready = false, updates = 0, interrupts = 0 }' },
			{ path: 'interrupts', source: `local game<const> = require('game')
function irq(flags)
 game.interrupts = game.interrupts + 1
 mem[0x08000004] = flags
end
-- Module initialization unmasks IRQs before the entry statement probe, as
-- production cartlib subsystems do.
mem[0x08000008] = 4
return true` },
		],
	});
	const loaded = await loadRomToolingMedia(media.systemRom, [media.cartRom, null]);
	const sources = createLoadedTestRuntimeSourceState(loaded.system, loaded.cartridgeSlots);
	const models = new EditorTextModelService();
	const runs = new ScenarioRunService(models, sources, new Map(), PSX_MACHINE_SPEC,
		(system, carts, model, input) => new OffscreenMachine(system, carts, model, input));
	afterTest(t, () => { runs.dispose(); models.clear(); });
	const module = runs.collection.findModuleBySourcePath(TEST_CARTRIDGE_CONTEXT_IDS[0], SCENARIO_FIXTURE_TEST_SOURCE_PATH);
	const run = runs.start(module.id);
	for (let grant = 0; runs.active && grant < 10000; grant++) { runs.advance(); await setImmediate(); }
	assert.equal(runs.active, false, 'the bounded runner must finish');
	assert.equal(run.state, 'passed', JSON.stringify(run.items[0].failures));
});
