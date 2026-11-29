import { STOCK_CURRENT_THREAD_ADDRESS, STOCK_ROOT_THREAD_ADDRESS } from '../../toolchain/ts/firmware/stock_thread';
import { TEST_SYSTEM_CONTEXT_ID } from '../helpers/runtime_sources';
import { TEST_CARTRIDGE_CONTEXT_IDS } from '../helpers/runtime_sources';
import { COROUTINE_FIRMWARE_MODULES } from '../helpers/firmware_modules';
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OffscreenMachine } from '../../hosts/common/offscreen_machine';
import { TestInput } from '../../ide/testing/input';
import { DEFAULT_TEST_BUDGETS, TestExecution } from '../../ide/testing/execution';
import { RuntimeDebuggerResumeMode as Mode } from '../../ide/runtime/source_debugger';
import { ScenarioResultService } from '../../ide/testing/scenario/result_service';
import type { ScenarioTestItem } from '../../ide/testing/scenario/test_collection';
import { captureRuntimeMachineState } from '../../machine/ts/machine/runtime/machine_state';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { ALL_EXECUTION_DOMAINS_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { buildFixtureProgram } from '../../ide/testing/fixture_media';
import { blua32SourceRangeAtPc } from '../../toolchain/ts/rompack/blua32_symbols';
import { buildScenarioMediaFixture, SCENARIO_FIXTURE_TEST_SOURCE_PATH as PATH } from '../helpers/scenario_media';
import { TestTargetInspectionModel } from '../../ide/workbench/contrib/scenario_lab/target_inspection_model';
import { WorkbenchActionBarControl } from '../../ide/workbench/ui/action_bar_control';
import { layoutWorkbenchActionBar } from '../../ide/workbench/ui/action_bar';
import { InputFocusService } from '../../ide/input/focus';
import { PointerCaptureService } from '../../ide/input/pointer/capture';
import { PointerHoverService } from '../../ide/input/pointer/hover';
import type { EditorCommandId, EditorCommandRunner } from '../../ide/common/commands';
import { KeyInputEvent, KeyModifier } from '../../hosts/common/input/text';
import { afterTest } from '../helpers/test_cleanup';

async function fixture(t: TestContext, source: string, optLevel: 0 | 3, cartSource = "module<entry>\nerror('game entry must not run in a unit target')") {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-test-debugger-'));
	afterTest(t, () => rm(directory, { recursive: true, force: true }));
	const media = await buildScenarioMediaFixture(directory, [{ path: PATH, source }], {
		systemSource: "module<entry>\nrequire('base')\ncoroutine = require('coroutine')", launchCartridge: true,
		systemModules: [{ path: 'base', source: 'local raise<const> = require([[kernel/raise]])\nassert = function(value, message) if not value then raise(message) end return value end\nerror = raise\nsetmetatable = require([[kernel/set_metatable]])' },
			...COROUTINE_FIRMWARE_MODULES],
		cartSource, cartModules: [{ path: 'game', source: 'return { after_publication = 0 }' }],
	});
	const program = await buildFixtureProgram({ systemRom: media.systemRom, cartridgeSlots: [media.cartRom, null], sourceSelection: { kind: 'packaged' }, sourceContexts: [TEST_SYSTEM_CONTEXT_ID, TEST_CARTRIDGE_CONTEXT_IDS[1], null], machineModel: PSX_MACHINE_SPEC, optLevel: optLevel }, { sourcePath: PATH, source });
	const target = new OffscreenMachine(media.systemRom, [program.layer.bytes, null], PSX_MACHINE_SPEC, new TestInput());
	const results = new ScenarioResultService();
	const item: ScenarioTestItem = { kind: 'test', membership: Symbol(), id: 'scenario:1:debug-probe', parentId: 'scenario-module:1:debug', label: 'probe', caseName: 'probe',
		assetId: 'probe', sourceTimestamp: 0, resource: { contextId: TEST_CARTRIDGE_CONTEXT_IDS[1], path: PATH }, range: program.suite.tests[0].range };
	const run = results.beginRun(item.id, [{ test: item, source, sourceRevision: 0 }]), result = results.startItem(run, 0, 0);
	const execution = new TestExecution(target, program, results, result,
		{ ...DEFAULT_TEST_BUDGETS, phaseCycles: 100_000, quantumCycles: 2048 }, undefined, 'debug');
	afterTest(t, () => { execution.dispose(); target.dispose(); });
	const debug = execution.debugger!;
	const advance = () => {
		for (let grant = 0; execution.active && !debug.stopped && grant < 10000; grant++) execution.advance();
		assert.ok(!execution.active || debug.stopped, 'a bounded target reaches a real stop or terminal result');
	};
	const line = () => {
		const image = program.debugImages[debug.source.stop!.domain + 1]!.image;
		return blua32SourceRangeAtPc(image.symbols!, image.layout.header.textAddress, debug.source.stop!.pc)!.start.line;
	};
	return { media, program, target, result, execution, debug, advance, line };
}

test('inspection action membership follows the native entry, source stop and retained target rather than parent enablement', async t => {
	const source = `return { kind = 'unit', tests = { probe = function()
 test_value = 42
 error('authored failure')
end } }`;
	const f = await fixture(t, source, 0), { debug } = f;
	const focus = new InputFocusService(), capture = new PointerCaptureService(), hover = new PointerHoverService();
	const parent = focus.createTarget(), calls: EditorCommandId[] = [];
	let admitted = true;
	const commands: EditorCommandRunner = {
		isEnabled: command => {
			if (command === 'scenarioLab.details' || command === 'scenarioLab.closeTarget') return true;
			if (!admitted) return false;
			return command !== 'scenarioLab.stepOut' || debug.canResume(Mode.StepOut);
		},
		execute: command => { calls.push(command); },
	};
	const control = new WorkbenchActionBarControl(focus, capture, hover, commands, parent, () => parent.focus());
	afterTest(t, () => { control.dispose(); focus.setTarget(null); });
	const show = (model: TestTargetInspectionModel) => {
		layoutWorkbenchActionBar(model.actionBar, 1200, 0, 20, text => text.length * 5, null, 0);
		control.setInput(model.actionBar, parent);
		return model.actionBar.items.filter(item => item.visible).map(item => item.command);
	};

	f.advance();
	const entry = debug.inspect(), entryModel = new TestTargetInspectionModel(entry);
	assert.equal(entry.state.stop, undefined); assert.equal(entry.state.canStep, false);
	assert.deepEqual(show(entryModel), ['scenarioLab.continue', 'scenarioLab.breakpoints', 'scenarioLab.cancel',
		'scenarioLab.details', 'scenarioLab.closeTarget']);
	const compiled = debug.sources.catalog.find(entry => entry.path === PATH)!;
	assert.equal(debug.sources.setBreakpoints(compiled.source, [2])[0].status, 'bound');
	debug.resume(Mode.Continue); f.advance(); assert.equal(debug.reason, 'breakpoint');
	assert.equal(entry.available, false);
	t.mock.getter(debug.source, 'canStepOut', () => false);
	const stopped = debug.inspect(), stoppedModel = new TestTargetInspectionModel(stopped);
	assert.ok(stopped.state.stop !== undefined); assert.equal(stopped.state.canStep, true); assert.equal(stopped.state.canStepOut, false);
	const cycles = f.target.runtime.machine.scheduler.nowCycles;
	assert.deepEqual(show(stoppedModel), ['scenarioLab.continue', 'scenarioLab.stepInto', 'scenarioLab.stepOver', 'scenarioLab.stepOut',
		'scenarioLab.breakpoints', 'scenarioLab.cancel', 'scenarioLab.details', 'scenarioLab.closeTarget']);
	const stepOut = stoppedModel.actionBar.items.find(item => item.command === 'scenarioLab.stepOut')!;
	assert.equal(stepOut.visible, true); assert.equal(stepOut.enabled, false, 'an unavailable Step Out stays present for a source stop');
	control.focusTarget.focus();
	focus.handleKeyboard(new KeyInputEvent('Enter', KeyModifier.none));
	assert.equal(stoppedModel.actionBar.pressedCommand, 'scenarioLab.continue');
	admitted = false; control.update();
	focus.handleKeyboard(new KeyInputEvent('Enter', KeyModifier.none, false, false));
	assert.deepEqual(calls, [], 'ordinary command admission revokes an armed action without changing its membership');
	assert.ok(stoppedModel.actionBar.items.filter(item => item.visible && item.command !== 'scenarioLab.details'
		&& item.command !== 'scenarioLab.closeTarget').every(item => !item.enabled));
	assert.deepEqual(stoppedModel.actionBar.menu!.visibleItems.map(item => item.type === 'command' ? item.command : undefined),
		['scenarioLab.continue', 'scenarioLab.stepInto', 'scenarioLab.stepOver', 'scenarioLab.stepOut',
			'scenarioLab.breakpoints', 'scenarioLab.cancel', 'scenarioLab.details', 'scenarioLab.closeTarget']);
	assert.equal(f.target.runtime.machine.scheduler.nowCycles, cycles, 'menu and command presentation never grant the inspected target time');

	debug.sources.setBreakpoints(compiled.source, []);
	debug.resume(Mode.Continue); f.advance(); assert.equal(f.result.state, 'failed');
	assert.equal(stopped.available, false);
	const retained = f.execution.inspect(), retainedModel = new TestTargetInspectionModel(retained);
	afterTest(t, () => retained.dispose());
	admitted = true;
	assert.deepEqual(show(retainedModel), ['scenarioLab.details', 'scenarioLab.closeTarget']);
	assert.ok(retainedModel.actionBar.items.every(item => !item.visible || item.enabled));
});

for (const optLevel of [3] as const) {
	test(`O${optLevel}: isolated test debugging admits before bind, steps actual phase coroutines and leaves authoring untouched`, async t => {
		const source = `local shared = { value = 0 }
local child<const> = function(amount)
 shared.value = amount
 shared.value = shared.value + 1
 return shared.value
end
return { kind = 'unit',
 setup = function() shared.value = 10 end,
 teardown = function(t) t:log('cleanup') end,
 tests = { probe = function()
  local result = child(20)
  shared.value = result + 1
  assert(shared.value == 22)
 end },
}`;
		const f = await fixture(t, source, optLevel), { debug, target, execution } = f;
		const authoring = new OffscreenMachine(f.media.systemRom, [f.media.cartRom, null], PSX_MACHINE_SPEC, new TestInput());
		afterTest(t, () => authoring.dispose());
		let authoringStops = 0;
		authoring.runtime.machine.cpu.setExecutionHook(() => { authoringStops++; return true; }, ALL_EXECUTION_DOMAINS_MASK, 0);
		const original = captureRuntimeMachineState(authoring.runtime);
		const admitted = debug.wait(); f.advance(); assert.equal((await admitted).reason, 'entry');
		assert.equal(f.result.state, 'preparing'); assert.equal(debug.canResume(Mode.StepInto), false);
		assert.throws(() => debug.resume(Mode.StepInto), /cannot resume/);
		const paused = captureRuntimeMachineState(target.runtime);
		for (let frame = 0; frame < 32; frame++) execution.advance();
		assert.deepEqual(captureRuntimeMachineState(target.runtime), paused, 'a stopped test gets no guest time or grants');
		const compiled = debug.sources.catalog.find(entry => entry.path === PATH)!;
		assert.equal(compiled.domain, 0); assert.equal(compiled.sourceContextId, TEST_CARTRIDGE_CONTEXT_IDS[1]);
		assert.equal(debug.sources.read(compiled.source).text, source);
		const points = debug.sources.setBreakpoints(compiled.source, [11, 6]);
		assert.deepEqual(points.map(point => point.status), ['no-statement', 'bound']);
		assert.equal(debug.sources.setBreakpoints(compiled.source, [6, 11]), points, 'unchanged requests reuse exact bindings');
		debug.resume(Mode.Continue); const stopped = debug.wait(); f.advance();
		assert.equal((await stopped).reason, 'breakpoint'); assert.equal(f.line(), 11); assert.equal(debug.phase, 'body');
		const thread = target.runtime.machine.memory.readRamRecordWord(STOCK_CURRENT_THREAD_ADDRESS);
		assert.notEqual(thread, target.runtime.machine.memory.readRamRecordWord(STOCK_ROOT_THREAD_ADDRESS), 'the guest testlib owns a real phase coroutine');
		debug.resume(Mode.StepInto); f.advance();
		// A captured read can call real System ROM before the inlined child.
		while (debug.source.stop?.domain === -1) {
			assert.equal(debug.source.stop.thread, thread);
			debug.resume(Mode.StepInto); f.advance();
		}
		assert.equal(f.line(), 3); assert.equal(debug.source.stop!.thread, thread);
		debug.resume(Mode.StepOver); f.advance(); assert.equal(f.line(), 4);
		debug.resume(Mode.StepOut); f.advance(); assert.equal(f.line(), 12);
		debug.sources.setBreakpoints(compiled.source, []);
		debug.resume(Mode.Continue); const finished = debug.wait(); f.advance();
		assert.equal((await finished).status, 'finished'); assert.equal(execution.active, false);
		assert.equal(f.result.state, 'passed', JSON.stringify(f.result.failures)); assert.equal(f.result.logs.at(0).text, 'cleanup');
		assert.deepEqual(captureRuntimeMachineState(authoring.runtime), original);
		assert.equal(authoringStops, 0); assert.equal(authoring.runtime.machine.cpu.run(1000), RunResult.ExecutionStopped);
		assert.equal(authoringStops, 1, 'binding the test debugger never overwrites the authoring hook');
	});

	test(`O${optLevel}: source stepping preserves the runner's publication stop before gameplay continues`, async t => {
		const source = `local game<const> = require('game')
return { kind = 'integration', tests = { probe = function(t)
 local receipt = { reached = false }
 game.receipt = receipt
 t:at_boundary(receipt, 10)
 assert(game.after_publication == 0)
 t:wait_ticks(2)
 assert(game.after_publication == 1)
end } }`;
		const game = `module<entry>
local game<const> = require('game')
function irq(flags) mem[0x08000004] = flags end
mem[0x08000008] = 4
while true do
 if game.receipt ~= nil then
  game.receipt.reached = true
  game.after_publication = 1
  game.receipt = nil
 end
 halt_until_irq
end`;
		const f = await fixture(t, source, optLevel, game), { debug } = f;
		f.advance();
		assert.ok(f.execution.active, JSON.stringify(f.result.failures));
		const compiled = debug.sources.catalog.find(entry => entry.domain === 0 && entry.path === 'entry.lua')!;
		assert.equal(debug.sources.setBreakpoints(compiled.source, [7])[0].status, 'bound');
		debug.resume(Mode.Continue); f.advance(); assert.equal(debug.reason, 'breakpoint', JSON.stringify(f.result.failures)); assert.equal(f.line(), 7);
		debug.resume(Mode.StepOver); f.advance();
		assert.equal(debug.reason, 'test-boundary', 'publication wins before the next game statement or test resume');
		debug.resume(Mode.Continue); f.advance();
		assert.equal(f.result.state, 'passed', JSON.stringify(f.result.failures));
	});

	for (const cancelAt of ['body', 'teardown'] as const) test(`O${optLevel}: cancelling a ${cancelAt} stop preserves bounded cleanup policy`, async t => {
		const source = `return { kind = 'unit',
 teardown = function(t)
  t:log('cleanup')
 end,
 tests = { probe = function(t, fixture)
  fixture.value = 42
  assert(fixture.value == 42)
 end },
}`;
		const f = await fixture(t, source, optLevel), { debug, execution } = f;
		f.advance(); const compiled = debug.sources.catalog.find(entry => entry.path === PATH)!;
		assert.equal(debug.sources.setBreakpoints(compiled.source, [cancelAt === 'body' ? 6 : 3])[0].status, 'bound');
		debug.resume(Mode.Continue); f.advance(); assert.equal(debug.phase, cancelAt);
		const cpu = f.target.runtime.machine.cpu, pc = cpu.pc, backing = cpu.backingAddress, basis = cpu.registerBase;
		execution.cancel(); const completion = debug.wait();
		if (cancelAt === 'body') {
			assert.equal(execution.active, false); assert.equal(cpu.pc, pc); assert.equal(cpu.backingAddress, backing); assert.equal(cpu.registerBase, basis);
			assert.match(f.result.failures[0].message, /outside a cooperative phase boundary/);
		} else {
			assert.equal(debug.status, 'cancelling'); assert.equal(execution.active, true);
			assert.equal(debug.canResume(Mode.Continue), false);
			debug.pause(); assert.equal(debug.status, 'cancelling', 'UI pause cannot re-enable source stops during cleanup');
			f.advance(); assert.equal(f.result.logs.at(0).text, 'cleanup');
		}
		assert.equal((await completion).status, 'finished'); assert.equal(f.result.state, 'cancelled');
	});

	for (const failure of [false, true]) test(`O${optLevel}: stepping out of a phase ${failure ? 'failure' : 'return'} stops before the runner consumes it`, async t => {
		const source = `return { kind = 'unit', tests = { probe = function()
 test_value = 42
 ${failure ? "error('authored failure')" : 'return true'}
end } }`;
		const f = await fixture(t, source, optLevel), { debug } = f;
		f.advance(); const compiled = debug.sources.catalog.find(entry => entry.path === PATH)!;
		assert.equal(debug.sources.setBreakpoints(compiled.source, [3])[0].status, 'bound');
		debug.resume(Mode.Continue); f.advance(); assert.equal(debug.reason, 'breakpoint');
		debug.resume(Mode.StepOut); f.advance();
		assert.equal(debug.reason, 'thread-completed'); assert.equal(f.result.state, 'running');
		const completed = debug.inspect();
		assert.equal(completed.state.stack.status, failure ? 'available' : 'thread-closed');
		assert.equal(completed.state.thread, completed.state.stack.thread);
		if (failure) {
			const stack = completed.readStack(completed.state.stack.reference!, 0, 100);
			assert.equal(stack.origin, 'failed-thread');
			assert.ok(stack.frames.some(frame => frame.kind === 'source' && frame.workspacePath === PATH && frame.line === 3));
		}
		completed.dispose();
		assert.equal(f.result.failures.length, 0, 'the guest runner has not consumed the phase outcome yet');
		debug.resume(Mode.Continue); f.advance();
		assert.equal(f.result.state, failure ? 'failed' : 'passed');
		if (failure) {
			assert.equal(f.result.failures.length, 1); assert.equal(f.result.failures[0].message, 'authored failure');
			const retained = f.execution.inspect();
			assert.equal(retained.state.failures[0].origin, 'failed-thread');
			assert.ok(retained.readStack(retained.state.failures[0].reference!, 0, 10).frames.length > 0);
			retained.dispose();
		}
	});
}

test('a debug continuation still exhausts its ordinary phase budget and retains the quarantined target', async t => {
	const f = await fixture(t, `return { kind = 'unit', tests = { probe = function() while true do end end } }`, 0);
	f.advance(); f.debug.resume(Mode.Continue); const finished = f.debug.wait(); f.advance();
	assert.equal((await finished).status, 'finished'); assert.equal(f.result.state, 'failed');
	assert.match(f.result.failures[0].message, /Phase exceeded its cycle budget/);
	const retained = f.execution.inspect(); assert.equal(retained.state.failures[0].origin, 'quarantined-cpu'); retained.dispose();
});

test('an ordinary run allocates no debugger and an uninstrumented debug Continue preserves physical execution', async t => {
	const source = `return { kind = 'unit', tests = { probe = function(t)
 local value = 0
 for index = 1, 1000 do value = value + index end
 assert(value == 500500)
 t:log(value)
end } }`;
	const f = await fixture(t, source, 3);
	const target = new OffscreenMachine(f.media.systemRom, [f.program.layer.bytes, null], PSX_MACHINE_SPEC, new TestInput());
	const results = new ScenarioResultService(), run = results.beginRun(f.result.test.id, [{ test: f.result.test, source, sourceRevision: 0 }]);
	const normal = new TestExecution(target, f.program, results, results.startItem(run, 0, 0),
		{ ...DEFAULT_TEST_BUDGETS, phaseCycles: 100_000, quantumCycles: 2048 });
	afterTest(t, () => { normal.dispose(); target.dispose(); });
	assert.equal(normal.debugger, undefined);
	for (let grant = 0; normal.active && grant < 10000; grant++) normal.advance();
	assert.equal(normal.result.state, 'passed');
	f.advance(); f.debug.resume(Mode.Continue); f.advance(); assert.equal(f.result.state, 'passed');
	assert.equal(f.target.runtime.machine.scheduler.nowCycles, target.runtime.machine.scheduler.nowCycles);
	assert.deepEqual(captureRuntimeMachineState(f.target.runtime), captureRuntimeMachineState(target.runtime),
		'admission, control receipts and empty source policy neither execute Lua nor alter heap/devices/time');
});

test('test-debugger wait cancellation, pause, runner failure and disposal settle without polling or running a private loop', async t => {
	const f = await fixture(t, `return { kind = 'unit', tests = { probe = function() while true do end end } }`, 0), { debug, execution } = f;
	f.advance(); const cycles = f.target.runtime.machine.scheduler.nowCycles;
	debug.resume(Mode.Continue);
	const abort = new AbortController(), detached = debug.wait(abort.signal);
	abort.abort(new Error('detached')); await assert.rejects(detached, /detached/);
	assert.equal(debug.status, 'running'); assert.equal(f.target.runtime.machine.scheduler.nowCycles, cycles);
	const paused = debug.wait(); debug.pause(); assert.equal((await paused).reason, 'pause');
	debug.resume(Mode.Continue); const failed = debug.wait(); execution.failRunner(new Error('host target failed'));
	assert.equal((await failed).status, 'finished'); assert.equal(f.result.failures[0].phase, 'runner');
	assert.equal(f.result.state, 'failed'); assert.equal(execution.active, false);
	assert.equal(f.target.runtime.machine.scheduler.nowCycles, cycles);
	const source = debug.sources.catalog[0].source;
	debug.dispose(); assert.equal((await debug.wait()).status, 'closed');
	assert.throws(() => debug.sources.read(source), /does not belong/);
});
