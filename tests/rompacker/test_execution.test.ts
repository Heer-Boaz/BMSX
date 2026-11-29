import { TEST_SYSTEM_CONTEXT_ID } from '../helpers/runtime_sources';
import { TEST_CARTRIDGE_CONTEXT_IDS } from '../helpers/runtime_sources';
import { COROUTINE_FIRMWARE_MODULES } from '../helpers/firmware_modules';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildScenarioMediaFixture, SCENARIO_FIXTURE_TEST_SOURCE_PATH } from '../helpers/scenario_media';
import { buildFixtureProgram } from '../../ide/testing/fixture_media';
import { OffscreenMachine } from '../../hosts/common/offscreen_machine';
import { TestInput } from '../../ide/testing/input';
import { TestExecution, DEFAULT_TEST_BUDGETS } from '../../ide/testing/execution';
import { ScenarioResultService } from '../../ide/testing/scenario/result_service';
import type { ScenarioTestItem } from '../../ide/testing/scenario/test_collection';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import {
	IO_GX_GPU_GP0, IO_GEO_CMD, IO_GEO_COUNT, IO_GEO_SRC0, IO_GEO_SRC1, IO_GEO_SRC2,
	IO_GEO_DST0, IO_GEO_DST1, IO_GEO_STRIDE0, IO_GEO_STRIDE1, IO_GEO_STRIDE2,
} from '../../machine/ts/spec/bmsx/io';
import {
	IO_CMD_GEO_XFORM2_BATCH, GEO_XFORM2_RECORD_BYTES, GEO_XFORM2_MATRIX_BYTES,
	GEO_VERTEX2_BYTES, GEO_XFORM2_RECORD_DST1_INDEX_OFFSET, GEO_INDEX_NONE,
} from '../../machine/ts/machine/devices/geometry/contracts';
import { GX_GPU_GP0_FILL_RECTANGLE } from '../../machine/ts/spec/gx/gp0';
import { HEAP_PAGE_SIZE, IO_WORD_SIZE } from '../../machine/ts/spec/bmsx/memory_map';
import { CPU_CAUSE_CODE_DATA_BUS_ERROR } from '../../machine/ts/spec/blua32/cop0';
import { readSupervisorFaultReport } from '../../ide/runtime/fault_state';
import { afterTest } from '../helpers/test_cleanup';

const source = `
return {
 kind = 'unit',
 phase_cycles = { long_budget = 20000000 },
 setup = function(t, fixture) fixture.count = 9 end,
 teardown = function(t, fixture) assert(fixture.count == 10); t:log('cleanup') end,
 tests = {
   success = function(t, fixture) fixture.count = fixture.count + 1; t:log('body'); return false end,
   failure = function(t, fixture) fixture.count = 10; error('authored failure') end,
   cleanup_failure = function(t, fixture) error('body failure') end,
   timeout = function(t, fixture) while true do fixture.count = 10 end end,
   unit_wait = function(t, fixture) fixture.count = 10; t:wait_ticks(1) end,
   short_budget = function(t, fixture) for i=1,5000 do fixture.count = 10 end end,
   long_budget = function(t, fixture) for i=1,5000 do fixture.count = 10 end end,
 },
}`;

for (const optLevel of [3] as const) {
for (const workload of ['GEO', 'GPU'] as const)
test(`O${optLevel}: a fixture drains a held ${workload} fault boundary with bounded device/backend service before reporting the physical fault`, async () => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-fixture-fault-drain-'));
	// One marker page, then separate GEO records, vertices, matrices and output.
	const workspaceWords = workload === 'GEO' ? 5 * HEAP_PAGE_SIZE / IO_WORD_SIZE : 1;
	try {
		const source = `bss phase_resumed: word
return { kind = 'integration', tests = {
 ready = function(t)
  t:log('ready')
${workload === 'GEO' ? `mem[${IO_GEO_CMD}] = ${IO_CMD_GEO_XFORM2_BATCH}` : `mem[${IO_GX_GPU_GP0}] = ${GX_GPU_GP0_FILL_RECTANGLE << 24}
mem[${IO_GX_GPU_GP0}] = 0
mem[${IO_GX_GPU_GP0}] = ${(512 << 16) | 1024}`}
local fault = mem[0x07000000]
  *phase_resumed = 1
 end,
} }`;
		const fixture = await buildScenarioMediaFixture(directory, [{ path: SCENARIO_FIXTURE_TEST_SOURCE_PATH, source }], {
			systemSource: `module<entry>
require('base')
coroutine = require('coroutine')
`, launchCartridge: true,
			systemModules: [
				{ path: 'base', source: `local raise<const> = require([[kernel/raise]])
assert = function(value, message) if not value then raise(message) end return value end
setmetatable = require([[kernel/set_metatable]])` },
				...COROUTINE_FIRMWARE_MODULES,
			],
			cartSource: `module<entry>
bss fault_workspace: word[${workspaceWords}]
fault_workspace[0] = 2`,
		});
		const program = await buildFixtureProgram({ systemRom: fixture.systemRom, cartridgeSlots: [fixture.cartRom, null],
			sourceSelection: { kind: 'packaged' }, sourceContexts: [TEST_SYSTEM_CONTEXT_ID, TEST_CARTRIDGE_CONTEXT_IDS[0], null],
			machineModel: PSX_MACHINE_SPEC, optLevel }, { sourcePath: SCENARIO_FIXTURE_TEST_SOURCE_PATH, source });
		const target = new OffscreenMachine(fixture.systemRom, [program.layer.bytes, null], PSX_MACHINE_SPEC, new TestInput());
		const results = new ScenarioResultService();
		const item: ScenarioTestItem = { kind: 'test', membership: Symbol(), id: 'scenario:0:fault', caseName: 'ready',
			parentId: 'scenario-module:0:fixture', label: 'ready', assetId: 'fixture', sourceTimestamp: 0,
			resource: { contextId: TEST_CARTRIDGE_CONTEXT_IDS[0], path: SCENARIO_FIXTURE_TEST_SOURCE_PATH }, range: program.suite.tests[0].range };
		const run = results.beginRun(item.id, [{ test: item, source, sourceRevision: 0 }]);
		const result = results.startItem(run, 0, 0);
		const quantumCycles = 128;
		const execution = new TestExecution(target, program, results, result, { ...DEFAULT_TEST_BUDGETS, quantumCycles });
		try {
			for (let grant = 0; execution.active && result.logs.length === 0 && grant < 20000; grant++) execution.advance();
			assert.equal(result.logs.length, 1, JSON.stringify(result.failures));
			const runtime = target.runtime, machine = runtime.machine, cpu = machine.cpu;
			const declarations = program.linked.symbols.metadata.staticScopes.declarations;
			const gameMarker = declarations.find(d => d.name === 'fault_workspace' && 'address' in d)!;
			const phaseMarker = declarations.find(d => d.name === 'phase_resumed' && 'address' in d)!;
			assert.ok('address' in gameMarker && 'address' in phaseMarker);
			if (workload === 'GEO') {
				const jobBase = gameMarker.address + HEAP_PAGE_SIZE;
				for (let record = 0; record < 64; record++) {
					for (let offset = 0; offset < GEO_XFORM2_RECORD_BYTES; offset += 4)
						machine.memory.writeMappedU32LE(jobBase + record * GEO_XFORM2_RECORD_BYTES + offset,
							offset === GEO_XFORM2_RECORD_DST1_INDEX_OFFSET ? GEO_INDEX_NONE : 0);
				}
				for (const [address, value] of [[IO_GEO_SRC0, jobBase], [IO_GEO_SRC1, jobBase + HEAP_PAGE_SIZE],
					[IO_GEO_SRC2, jobBase + 2 * HEAP_PAGE_SIZE], [IO_GEO_DST0, jobBase + 3 * HEAP_PAGE_SIZE], [IO_GEO_DST1, 0],
					[IO_GEO_COUNT, 64], [IO_GEO_STRIDE0, GEO_XFORM2_RECORD_BYTES],
					[IO_GEO_STRIDE1, GEO_VERTEX2_BYTES], [IO_GEO_STRIDE2, GEO_XFORM2_MATRIX_BYTES]])
					machine.memory.writeMappedU32LE(address, value);
			}
			// Run the guest coroutine into a data-bus fault. Accepted device work
			// must quiesce before the exception handler can publish the fault.
			for (let grant = 0; execution.active && !machine.systemController.cpuHeld() && grant < 1000; grant++) {
				target.serviceBackend();
				execution.advance();
			}
			assert.equal(machine.systemController.cpuHeld(), true, JSON.stringify(result.failures));
			assert.ok(cpu.fixedInterruptActive());
			assert.equal(readSupervisorFaultReport(runtime), undefined);
			const frameState = runtime.frameLoop.captureState(), pc = cpu.readCurrentInstructionPc();
			const gpuCommands = machine.gxGpu.readDeviceOutput().commandBuffer.executedCommandCount;
			let advanced = 0;
			for (let grant = 0; execution.active && machine.systemController.cpuHeld() && grant < 1000; grant++) {
				target.serviceBackend();
				if (!machine.systemController.cpuHeld()) break;
				const before = machine.scheduler.nowCycles, phaseBefore = execution.phaseCycles;
				execution.advance();
				const consumed = machine.scheduler.nowCycles - before;
				assert.ok(consumed >= 0 && consumed <= quantumCycles);
				assert.equal(execution.phaseCycles - phaseBefore, consumed);
				assert.equal(cpu.readCurrentInstructionPc(), pc, 'device grants never execute or admit a guest call');
				advanced += consumed;
			}
			assert.equal(machine.systemController.cpuHeld(), false, 'bounded device grants finish supervisor quiescence');
			if (workload === 'GEO') assert.ok(advanced > 0, 'unfinished geometry advances to its hardware deadline');
			else {
				assert.ok(gpuCommands > 0, 'completed GPU commands still await actual backend execution');
				assert.equal(machine.gxGpu.readDeviceOutput().commandBuffer.commandCount, 0, 'backend service retires the real command fence');
			}
			for (let grant = 0; execution.active && grant < 1000; grant++) execution.advance();
			assert.equal(execution.active, false);
			assert.equal(result.state, 'failed');
			assert.equal(result.failures.length, 1);
			assert.deepEqual(runtime.frameLoop.captureState(), frameState, 'device grants preserve the game frame owner');
			assert.equal(result.failures[0].message, readSupervisorFaultReport(runtime));
			assert.equal(cpu.readCauseWord(), CPU_CAUSE_CODE_DATA_BUS_ERROR);
			assert.equal(machine.memory.readMappedU32LE(phaseMarker.address), 0, 'the faulted phase never resumes');
			assert.equal(machine.memory.readMappedU32LE(gameMarker.address), 0, 'the game never runs past its probe');
		} finally { execution.dispose(); target.dispose(); }
	} finally { await rm(directory, { recursive: true, force: true }); }
});

test(`O${optLevel}: named cases preserve fixture hooks, failure inspection and budgets across reboots`, async t => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-test-runner-'));
	try {
		const testSource = { path: SCENARIO_FIXTURE_TEST_SOURCE_PATH, source };
		const fixture = await buildScenarioMediaFixture(directory, [testSource], {
			systemSource: `module<entry>\nrequire('base')\ncoroutine = require('coroutine')`, launchCartridge: true,
			systemModules: [
				{ path: 'base', source: `local raise<const> = require([[kernel/raise]])\nassert = function(value, message) if not value then raise(message) end return value end\nerror = raise\nsetmetatable = require([[kernel/set_metatable]])` },
				...COROUTINE_FIRMWARE_MODULES,
			],
			cartSource: `module<entry>\nerror('game entry must never run in a unit target')`,
		});
		const program = await buildFixtureProgram({ ...fixture, systemRom: fixture.systemRom, cartridgeSlots: [fixture.cartRom, null], sourceSelection: { kind: 'packaged' }, sourceContexts: [TEST_SYSTEM_CONTEXT_ID, TEST_CARTRIDGE_CONTEXT_IDS[0], null], machineModel: PSX_MACHINE_SPEC, optLevel: optLevel }, { sourcePath: testSource.path, source });
		const results = new ScenarioResultService();
		const items: ScenarioTestItem[] = program.suite.tests.map(test => ({
			kind: 'test', membership: Symbol(), id: `scenario:0:${test.name}`, parentId: 'scenario-module:0:fixture', label: test.name,
			caseName: test.name, resource: { contextId: TEST_CARTRIDGE_CONTEXT_IDS[0], path: testSource.path }, assetId: 'fixture', sourceTimestamp: 0, range: test.range,
		}));
		const run = results.beginRun('scenario-root:0', items.map(test => ({ test, source, sourceRevision: 0 })));
		const target = new OffscreenMachine(fixture.systemRom, [program.layer.bytes, null], PSX_MACHINE_SPEC, new TestInput());
		afterTest(t, () => target.dispose());
		Object.defineProperties(target, {
			backend: { get() { assert.fail('source-only unit cases must not initialize a renderer'); } },
			presenter: { get() { assert.fail('source-only unit cases must not initialize a presenter'); } },
		});
		for (let index = 0; index < items.length; index += 1) {
			if (index !== 0) target.reboot();
			const result = results.startItem(run, index, 0);
			const execution = new TestExecution(target, program, results, result, { ...DEFAULT_TEST_BUDGETS, phaseCycles: 150000 });
			for (let grant = 0; execution.active && grant < 10000; grant += 1) execution.advance();
			assert.equal(execution.active, false);
			assert.equal(target.runtime.frameScheduler.lastTickSequence, 0, 'unit execution requires no game ticks');
			if (index === 0 || index === 6) {
				assert.equal(result.state, 'passed', JSON.stringify(result.failures));
				if (index === 0) assert.deepEqual([result.logs.at(0).text, result.logs.at(1).text], ['body', 'cleanup']);
			} else {
				assert.equal(result.state, 'failed');
				assert.equal(result.failures[0].phase, 'body');
				assert.equal(result.failures[0].location?.resource.path, index === 4 ? 'testlib/context.lua' : testSource.path);
				assert.ok(result.failures[0].stackTrace!.includes(testSource.path));
				if (index === 1) {
					assert.equal(result.logs.at(0).text, 'cleanup');
					const inspection = execution.inspect();
					const failure = inspection.state.failures[0];
					assert.equal(failure.origin, 'failed-thread');
					assert.ok(inspection.readStack(failure.reference!, 0, 1).frames.length > 0);
					inspection.dispose();
				} else if (index === 2) assert.deepEqual(result.failures.map(failure => failure.phase), ['body', 'teardown']);
				else if (index === 3 || index === 5) {
					assert.match(result.failures[0].message, /cycle budget/);
					const inspection = execution.inspect();
					const failure = inspection.state.failures[0];
					assert.equal(failure.origin, 'quarantined-cpu');
					const frame = inspection.readStack(failure.reference!, 0, 1).frames[0];
					assert.equal(frame.pc, target.runtime.machine.cpu.pc, 'quarantine describes next/current PC, not a throw');
					const scopes = inspection.frameScopes(frame.reference).scopes;
					assert.ok(scopes.some(scope => scope.status === 'available'));
					inspection.dispose();
				}
				else assert.match(result.failures[0].message, /requires an integration test/);
			}
			execution.dispose();
		}
		results.completeRun(run);
		assert.equal(run.passedCount, 2);
		assert.equal(run.failedCount, 5);
		const setupSource = `return { kind = 'unit',
 setup = function(t, fixture) fixture.started = true; error('setup failed') end,
 teardown = function(t, fixture) assert(fixture.started); error('cleanup failed') end,
 tests = { never = function() error('body must not run') end }
}`;
		const setupProgram = await buildFixtureProgram({ systemRom: fixture.systemRom, cartridgeSlots: [fixture.cartRom, null], sourceSelection: { kind: 'packaged' }, sourceContexts: [TEST_SYSTEM_CONTEXT_ID, TEST_CARTRIDGE_CONTEXT_IDS[0], null], machineModel: PSX_MACHINE_SPEC, optLevel: optLevel }, { sourcePath: testSource.path, source: setupSource });
		const setupTarget = new OffscreenMachine(fixture.systemRom, [setupProgram.layer.bytes, null], PSX_MACHINE_SPEC, new TestInput());
		const setupItem = { ...items[0], caseName: 'never' };
		const setupRun = results.beginRun(setupItem.id, [{ test: setupItem, source: setupSource, sourceRevision: 1 }]);
		const setupResult = results.startItem(setupRun, 0, 0);
		const setupExecution = new TestExecution(setupTarget, setupProgram, results, setupResult);
		for (let grant = 0; setupExecution.active && grant < 1000; grant++) setupExecution.advance();
		assert.equal(setupExecution.active, false);
		assert.deepEqual(setupResult.failures.map(failure => [failure.phase, failure.message]),
			[['setup', 'setup failed'], ['teardown', 'cleanup failed']]);
		setupExecution.dispose();
		setupTarget.dispose();
	} finally { await rm(directory, { recursive: true, force: true }); }
});

test(`O${optLevel}: integration code waits sequentially, injects ICU samples, stops at publication and captures an accepted frame`, async () => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-integration-runner-'));
	try {
		const source = `local game<const> = require('game')
return { kind = 'integration', tests = {
 ['input and boundary 🧪\\0\\255'] = function(t)
  t:wait_until('game starts', function() return game.updates >= 2 end, 10)
  t:press('KeyA', 3)
  assert(game.down_samples == 3)
  assert(mem[0x0800006c] & 0x10 == 0)
  local receipt = { reached = false }
  game.receipt = receipt
  t:at_boundary(receipt, 10)
  assert(game.after_publication == 0)
  t:wait_ticks(2)
  assert(game.after_publication == 1)
  t:capture('accepted')
 end,
} }`;
		const fixture = await buildScenarioMediaFixture(directory, [{ path: SCENARIO_FIXTURE_TEST_SOURCE_PATH, source }], {
			systemSource: `module<entry>\nrequire('base')\ncoroutine = require('coroutine')`, launchCartridge: true,
			systemModules: [
				{ path: 'base', source: `local raise<const> = require([[kernel/raise]])\nassert = function(value, message) if not value then raise(message) end return value end\nerror = raise\nsetmetatable = require([[kernel/set_metatable]])` },
				...COROUTINE_FIRMWARE_MODULES,
			],
			cartModules: [{ path: 'game', source: `return { updates = 0, down_samples = 0, after_publication = 0 }` }],
			cartSource: `module<entry>
local game<const> = require('game')
function irq(flags)
 if mem[0x0800006c] & 0x10 ~= 0 then game.down_samples = game.down_samples + 1 end
 mem[0x08000064] = 1
 mem[0x08000004] = flags
end
mem[0x08000064] = 1
mem[0x08000008] = 4
while true do
 game.updates = game.updates + 1
 if game.receipt ~= nil then
  game.receipt.reached = true
  game.after_publication = 1
 end
 halt_until_irq
end`,
		});
		const program = await buildFixtureProgram({ systemRom: fixture.systemRom, cartridgeSlots: [fixture.cartRom, null], sourceSelection: { kind: 'packaged' }, sourceContexts: [TEST_SYSTEM_CONTEXT_ID, TEST_CARTRIDGE_CONTEXT_IDS[0], null], machineModel: PSX_MACHINE_SPEC, optLevel: optLevel }, { sourcePath: SCENARIO_FIXTURE_TEST_SOURCE_PATH, source });
		const target = new OffscreenMachine(fixture.systemRom, [program.layer.bytes, null], PSX_MACHINE_SPEC, new TestInput());
		const results = new ScenarioResultService();
		const { name: caseName, range } = program.suite.tests[0];
		const item: ScenarioTestItem = { kind: 'test', membership: Symbol(), id: 'scenario:0:integration', caseName,
			parentId: 'scenario-module:0:fixture', label: caseName, assetId: 'fixture', sourceTimestamp: 0,
			resource: { contextId: TEST_CARTRIDGE_CONTEXT_IDS[0], path: SCENARIO_FIXTURE_TEST_SOURCE_PATH }, range };
		const run = results.beginRun(item.id, [{ test: item, source, sourceRevision: 0 }]);
		const result = results.startItem(run, 0, 0);
		let captures = 0;
		const execution = new TestExecution(target, program, results, result, DEFAULT_TEST_BUDGETS, (captured, label) => {
			assert.equal(label, 'accepted');
			assert.ok(captured.backend.framebufferPixels.length > 0);
			captures += 1;
		});
		for (let grant = 0; execution.active && grant < 10000; grant += 1) execution.advance();
		assert.equal(execution.active, false);
		assert.equal(result.state, 'passed', JSON.stringify(result.failures));
		assert.equal(captures, 1);
		assert.ok(result.captures.at(0).presentedFrame! > 0);
		execution.dispose();
		target.dispose();
	} finally { await rm(directory, { recursive: true, force: true }); }
});

test(`O${optLevel}: cooperative and uncooperative cancellation have bounded, independent cleanup`, async () => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-cleanup-'));
	try {
		const source = `return { kind = 'integration',
 setup = function(t, fixture) fixture.started = true; t:log('setup') end,
 teardown = function(t, fixture)
  assert(fixture.started); t:log('cleanup'); t:wait_ticks(1)
  cleanup_receipt = { reached = false }
  t:at_boundary(cleanup_receipt, 10)
  assert(not after_cleanup_boundary)
 end,
 tests = {
  waiting = function(t) t:wait_ticks(100); error('cancelled body resumed') end,
  spinning = function() while true do end end,
 }
}`;
		const fixture = await buildScenarioMediaFixture(directory, [{ path: SCENARIO_FIXTURE_TEST_SOURCE_PATH, source }], {
			systemSource: `module<entry>\nrequire('base')\ncoroutine = require('coroutine')`, launchCartridge: true,
			systemModules: [
				{ path: 'base', source: `local raise<const> = require([[kernel/raise]])\nassert = function(value, message) if not value then raise(message) end return value end\nerror = raise\nsetmetatable = require([[kernel/set_metatable]])` },
				...COROUTINE_FIRMWARE_MODULES,
			], cartSource: `module<entry>
function irq(flags) mem[0x08000004] = flags end
mem[0x08000008] = 4
while true do
 if cleanup_receipt then cleanup_receipt.reached = true; after_cleanup_boundary = true end
 halt_until_irq
end`,
		});
		const program = await buildFixtureProgram({ systemRom: fixture.systemRom, cartridgeSlots: [fixture.cartRom, null], sourceSelection: { kind: 'packaged' }, sourceContexts: [TEST_SYSTEM_CONTEXT_ID, TEST_CARTRIDGE_CONTEXT_IDS[0], null], machineModel: PSX_MACHINE_SPEC, optLevel: optLevel }, { sourcePath: SCENARIO_FIXTURE_TEST_SOURCE_PATH, source });
		for (const caseName of ['waiting', 'spinning']) {
			const target = new OffscreenMachine(fixture.systemRom, [program.layer.bytes, null], PSX_MACHINE_SPEC, new TestInput());
			const results = new ScenarioResultService();
			const declaration = program.suite.tests.find(test => test.name === caseName)!;
			const item: ScenarioTestItem = { kind: 'test', membership: Symbol(), id: `scenario:0:${caseName}`, caseName,
				parentId: 'scenario-module:0:fixture', label: caseName, assetId: 'fixture', sourceTimestamp: 0,
				resource: { contextId: TEST_CARTRIDGE_CONTEXT_IDS[0], path: SCENARIO_FIXTURE_TEST_SOURCE_PATH }, range: declaration.range };
			const run = results.beginRun(item.id, [{ test: item, source, sourceRevision: 0 }]);
			const result = results.startItem(run, 0, 0);
			const execution = new TestExecution(target, program, results, result);
			// Setup's log yield, setup return, then a body yield or one busy CPU grant.
			for (let grant = 0; execution.active && result.logs.length === 0 && grant < 1000; grant++) execution.advance();
			execution.advance(); execution.advance();
			execution.cancel();
			for (let grant = 0; execution.active && grant < 1000; grant++) { execution.cancel(); execution.advance(); }
			assert.equal(execution.active, false);
			assert.equal(result.state, 'cancelled');
			assert.equal(result.logs.length, caseName === 'waiting' ? 2 : 1);
			if (caseName === 'waiting') {
				assert.equal(result.logs.at(1).text, 'cleanup');
				assert.deepEqual(result.failures, []);
			} else assert.match(result.failures[0].message, /Cleanup incomplete/);
			execution.dispose();
			target.dispose();
		}
	} finally { await rm(directory, { recursive: true, force: true }); }
});

}
