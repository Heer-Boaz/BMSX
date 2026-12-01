import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { OffscreenMachine } from '../../hosts/common/offscreen_machine';
import { TestRun } from '../../ide/testing/run';
import type { TestInput } from '../../ide/testing/input';
import { ScenarioResultService } from '../../ide/testing/scenario/result_service';
import { ScenarioTestCollection } from '../../ide/testing/scenario/test_collection';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { loadRomToolingMedia } from '../../toolchain/ts/rompack/media';
import { COROUTINE_FIRMWARE_MODULES } from '../helpers/firmware_modules';
import { createLoadedTestRuntimeSourceState, TEST_CARTRIDGE_CONTEXT_IDS, TEST_SYSTEM_CONTEXT_ID } from '../helpers/runtime_sources';
import { buildScenarioMediaFixture, SCENARIO_FIXTURE_TEST_SOURCE_PATH } from '../helpers/scenario_media';
import { afterTest } from '../helpers/test_cleanup';

test('completed cases publish their counters before the reused machine reboots', async t => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-case-completion-'));
	afterTest(t, () => rm(directory, { recursive: true, force: true }));
	const source = `return { kind = 'integration', tests = {
 first = function(t) t:wait_ticks(1) end,
 second = function(t) t:wait_ticks(2) end,
} }`;
	const media = await buildScenarioMediaFixture(directory, [{ path: SCENARIO_FIXTURE_TEST_SOURCE_PATH, source }], {
		systemSource: "module<entry>\nrequire('base')\ncoroutine = require('coroutine')", launchCartridge: true,
		systemModules: [
			{ path: 'base', source: "local raise<const> = require('kernel/raise')\nassert = function(value, message) if not value then raise(message) end return value end\nerror = raise\nsetmetatable = require('kernel/set_metatable')" },
			...COROUTINE_FIRMWARE_MODULES,
		],
		cartSource: `module<entry>
function irq(flags) mem[0x08000004] = flags end
mem[0x08000008] = 4
while true do halt_until_irq end`,
	});
	const loaded = await loadRomToolingMedia(media.systemRom, [media.cartRom, null]);
	const sources = createLoadedTestRuntimeSourceState(loaded.system, loaded.cartridgeSlots);
	afterTest(t, () => sources.catalog.dispose());
	const collection = new ScenarioTestCollection(sources.catalog);
	const module = collection.findModuleBySourcePath(TEST_CARTRIDGE_CONTEXT_IDS[0], SCENARIO_FIXTURE_TEST_SOURCE_PATH);
	const cases = collection.resolveNode(module);
	const results = new ScenarioResultService();
	const result = results.beginRun(module.id, cases.map(test => ({ test, source, sourceRevision: 0 })));
	const targets: OffscreenMachine<TestInput>[] = [];
	const completed: { name: string; cycles: number; ticks: number }[] = [];
	const run = new TestRun(result, {
		systemRom: media.systemRom, cartridgeSlots: [media.cartRom, null], sourceSelection: { kind: 'packaged' },
		sourceContexts: [TEST_SYSTEM_CONTEXT_ID, TEST_CARTRIDGE_CONTEXT_IDS[0], null], machineModel: PSX_MACHINE_SPEC, optLevel: 3,
	}, results, (system, carts, model, input) => {
		const target = new OffscreenMachine(system, carts, model, input); targets.push(target); return target;
	}, () => {}, undefined, undefined, undefined, execution => {
		assert.equal(execution.result.state, 'passed', JSON.stringify(execution.result.failures));
		const cycles = execution.target.runtime.machine.scheduler.nowCycles;
		const ticks = execution.target.runtime.frameScheduler.lastTickSequence;
		assert.ok(cycles > execution.bootCycles);
		assert.equal(ticks, execution.result.endTick);
		completed.push({ name: execution.result.test.caseName, cycles, ticks });
	});
	afterTest(t, () => run.dispose());
	await run.prepare();
	for (let grants = 0; run.active && grants < 10000; grants++) { run.advance(); await setImmediate(); }
	assert.equal(run.active, false);
	assert.equal(result.state, 'passed', JSON.stringify(result.items.map(item => item.failures)));
	assert.equal(targets.length, 1, 'both cases use the same physical machine');
	assert.deepEqual(completed.map(item => ({ name: item.name, ticks: item.ticks })), [
		{ name: 'first', ticks: 1 }, { name: 'second', ticks: 2 },
	]);
	assert.ok(completed[1].cycles > completed[0].cycles);
});
