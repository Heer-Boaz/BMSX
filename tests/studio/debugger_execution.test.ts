import { StockThreadField, ThreadStatus } from '../../toolchain/ts/firmware/stock_thread';
import { readStockGlobalValue } from '../../toolchain/ts/firmware/stock_global_bank';
import { asClosure, asThread } from '../helpers/native_heap/gc_heap';
import { nativeHeapReference } from '../helpers/native_heap/reference';
import { TEST_SYSTEM_CONTEXT_ID, TEST_CARTRIDGE_CONTEXT_IDS } from '../helpers/runtime_sources';
import { SUPERVISOR_FAULT_MODULE, runToSupervisorFault } from '../helpers/supervisor_fault';
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { HostExecutionIntent, HostPauseReason } from '../../hosts/common/execution_control';
import { RuntimeTaskKind } from '../../hosts/common/runtime_task_queue';
import { runtimeDebuggerExecutionIntent, runtimeDebuggerExecutionRequested, resetRuntimeDebuggerExecution, resumeRuntimeDebugger, applyRuntimeDebuggerHotResume, RuntimeDebuggerResumeMode } from '../../ide/runtime/debugger_state';
import type { SourceExecutionOperation } from '../../ide/runtime/debugger_execution';
import { RuntimeDebuggerPlanResult } from '../../ide/runtime/debugger_plans';
import { createBlua32SystemSourceImage } from '../../ide/runtime/sources';
import { recordSupervisorFault } from '../../ide/runtime/fault_state';
import { captureInstalledLuaSources, registerLuaSourceRecord, type LuaSourceRegistry } from '../../ide/runtime/source_registry';
import { WorkspaceRuntimeTools } from '../../ide/workbench/services/assistant/runtime_tools';
import { DebuggerSourceContext } from '../../ide/workbench/services/assistant/debugger_sources';
import { decodeDebuggerToolRequest } from '../../ide/workbench/services/assistant/debugger_tool_protocol';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { valueInteger, valueNil } from '../../machine/ts/machine/cpu/value';
import { RuntimeDebuggerStopReason } from '../../ide/runtime/source_debugger';
import { blua32SourceRangeAtPc } from '../../toolchain/ts/rompack/blua32_symbols';
import { abortFixtureCompletionCall, runCpuWithinBudget } from '../helpers/cpu_execution';
import { writeTestBlua32Rom } from '../helpers/blua32';
import { linkManagedTestSystem } from '../helpers/managed_system';
import { COROUTINE_FIRMWARE_MODULES } from '../helpers/firmware_modules';
import { createTestRuntime, createTestSystemImageRuntimeSourceState } from '../helpers/runtime_sources';
import { createRuntimeInspectionFixture } from '../helpers/runtime_inspection';
import { afterTest } from '../helpers/test_cleanup';

const RESOURCE = { contextId: TEST_SYSTEM_CONTEXT_ID, path: 'debugger_probe.lua' };
const SOURCE = `local output = {}
local child<const> = function(value)
	output[1] = value
	output[2] = value + 1
	return output[2]
end
local parent<const> = function(value)
	output[3] = value
	local result = child(value)
	output[4] = result
	return output[4]
end
local answer = parent(41)
return answer, output`;
function fixture(t: TestContext, source = SOURCE, optLevel: 0 | 3 = 0, modules: readonly { path: string; source: string }[] = []) {
	const linked = linkManagedTestSystem('module<entry>; ' + source, optLevel, modules, [], 'debugger_probe');
	// These operations debug the authored program, not the ROM's firmware.
	const { metadata } = linked.symbols;
	metadata.statementPointsByFunction = metadata.statementPointsByFunction.map(points =>
		points.filter(point => point.range.path === 'debugger_probe'));
	const image = { image: linked.layout, symbols: linked.symbols, biosImports: linked.biosImports, romBytes: writeTestBlua32Rom(linked) };
	const runtime = createTestRuntime(image.romBytes);
	runtime.boot();
	const { cpu } = runtime.machine;
	const startup = linked.symbols.functionAddresses[linked.symbols.metadata.functionIds.indexOf('module:debugger_probe/startup')];
	let bootBudget = 1_000_000;
	for (let grant = 0; grant < 32 && cpu.readFrameFunctionAddress(0) !== startup && bootBudget > 0; ++grant) {
		assert.equal(cpu.runUntilDepth(0, bootBudget), RunResult.Yielded);
		bootBudget = cpu.instructionBudgetRemaining;
	}
	assert.equal(cpu.readFrameFunctionAddress(0), startup);
	const registry: LuaSourceRegistry = { records: [], path2lua: {}, module2lua: {}, entrySourcePath: RESOURCE.path, projectRootPath: '', can_boot_from_source: true, revision: 0 };
	registerLuaSourceRecord(registry, { resid: RESOURCE.path, type: 'lua', src: source, base_src: source,
		source_path: RESOURCE.path, normalized_source_path: RESOURCE.path, module_path: 'debugger_probe',
		update_timestamp: 0, base_update_timestamp: 0, generated: false, sourceKind: 'project', program_module: true });
	const sources = createTestSystemImageRuntimeSourceState(image.romBytes, registry);
	sources.systemInstalledBlua32Sources = new Map([['debugger_probe', source]]);
	sources.currentBlua32Media = { system: createBlua32SystemSourceImage(image.image, image.symbols, image.biosImports, captureInstalledLuaSources(registry, image.symbols!.metadata.compiledModulePaths), TEST_SYSTEM_CONTEXT_ID), cartridgeSlots: [null, null] };
	const f = createRuntimeInspectionFixture(runtime, sources);
	const state = f.debuggerState, owner = f.debuggerExecution;
	f.execution.setPauseReason(HostPauseReason.Workbench, true);
	afterTest(t, () => { owner.dispose(); f.presenter.dispose(); });
	const execute = () => {
		owner.beforeHostFrame();
		if (!f.execution.executionBlocked(runtimeDebuggerExecutionIntent(state)) && !state.plans.controlSuspended) runCpuWithinBudget(cpu, 100_000);
		owner.afterHostFrame();
	};
	const line = () => blua32SourceRangeAtPc(image.symbols!, image.image.header.textAddress, state.source.stop!.pc)!.start.line;
	const stopped = () => { state.breakpoints.set(RESOURCE, [8]); assert.equal(runCpuWithinBudget(cpu, 100_000), RunResult.ExecutionStopped); };
	return { ...f, state, owner, cpu, execute, stopped, line, image };
}

for (const level of [3] as const) test(`O${level}: shared source operations await actual into/out/over stops and expire borrows`, async t => {
	const f = fixture(t, SOURCE, level);
	assert.equal(f.owner.canResume('into'), false);
	f.state.breakpoints.set(RESOURCE, [8]);
	let op = f.owner.resume('continue', 'workbench');
	assert.equal(op.result, undefined); assert.equal(f.inspection.canInspect, false); assert.equal(f.luaEvaluation.canEvaluate, false);
	assert.throws(() => f.owner.resume('continue', 'workbench'), /unavailable/);
	f.execute();
	assert.equal((await op.completion).reason, 'breakpoint'); assert.equal(f.line(), 8); assert.equal(f.execution.userPaused, true);
	const inspection = f.inspection.open(), frame = inspection.readStack(0, 1).frames[0];
	op = f.owner.resume('into', 'workbench');
	assert.throws(() => inspection.frameScopes(frame.reference), /expired/);
	f.execute(); await op.completion;
	assert.equal(f.line(), 3);
	const metadata = f.image.symbols!.metadata, points = metadata.statementPointsByFunction;
	let pointReads = 0;
	Object.defineProperty(metadata, 'statementPointsByFunction', { get() { pointReads++; return points; } });
	op = f.owner.resume('out', 'workbench'); f.execute();
	assert.equal((await op.completion).reason, 'step'); assert.equal(f.line(), 10);
	op = f.owner.resume('over', 'workbench'); f.execute(); await op.completion;
	assert.equal(f.line(), 11); assert.equal(pointReads, 0, 'same installed image reuses step PCs');
	assert.equal(runtimeDebuggerExecutionRequested(f.state), false);
});

test('game-context Continue retires at the authoring hold before another instruction', async t => {
	const f = fixture(t); f.stopped();
	f.execution.setPauseReason(HostPauseReason.Workbench, false);
	const pc = f.cpu.readFramePc(f.cpu.getFrameDepth() - 1), cycles = f.runtime.machine.scheduler.currentNowCycles();
	const operation = f.owner.resume('continue', 'game');
	assert.equal(runtimeDebuggerExecutionIntent(f.state), HostExecutionIntent.Game);
	f.execution.setPauseReason(HostPauseReason.Workbench, true);
	f.execute();
	assert.equal((await operation.completion).reason, 'host-paused');
	assert.equal(f.cpu.readFramePc(f.cpu.getFrameDepth() - 1), pc);
	assert.equal(f.runtime.machine.scheduler.currentNowCycles(), cycles);
	assert.equal(runtimeDebuggerExecutionIntent(f.state), HostExecutionIntent.None);
	assert.equal(f.execution.executionBlocked(), true);
});

test('retiring a suppressed activation releases instrumentation even while its frame node is retained', t => {
	const f = fixture(t); f.stopped();
	const thread = f.cpu.activeThread, retired = thread.currentFrame!, depth = thread.frameDepth;
	resumeRuntimeDebugger(f.state, RuntimeDebuggerResumeMode.Continue);
	f.state.breakpoints.set(RESOURCE, []);
	assert.notEqual(f.state.source.domainMask, 0, 'the stopped instruction owns resume suppression');
	abortFixtureCompletionCall(f.cpu, depth - 1);
	assert.equal(thread.acquireFrame(), retired, 'the retired activation remains a reusable node');
	f.state.source.didExecute();
	assert.equal(f.state.source.domainMask, 0, 'only active frames retain the instrumentation borrow');
});

test('workbench execution remains admitted intent while a mandatory host hold blocks its physical target', async t => {
	const f = fixture(t); f.stopped(); f.state.breakpoints.set(RESOURCE, [3]);
	const operation = f.owner.resume('continue', 'workbench');
	const pc = f.cpu.readFramePc(f.cpu.getFrameDepth() - 1);
	assert.equal(runtimeDebuggerExecutionIntent(f.state), HostExecutionIntent.Workbench);
	f.execution.setPauseReason(HostPauseReason.HostSuspended, true);
	f.execute();
	assert.equal(operation.result, undefined);
	assert.equal(f.cpu.readFramePc(f.cpu.getFrameDepth() - 1), pc);
	f.execution.setPauseReason(HostPauseReason.HostSuspended, false);
	f.execute();
	assert.equal((await operation.completion).reason, 'breakpoint');
	assert.equal(f.line(), 3);
	assert.equal(f.execution.userPaused, true);
	assert.equal(f.execution.executionBlocked(), true);
});

test('breakpoints have real bindings, deterministic persistence and shared change events, never a nearest-line fallback', t => {
	const f = fixture(t), model = f.state.breakpoints;
	let changed = 0; const detach = model.onDidChange(() => changed++);
	model.set(RESOURCE, [8, 6]);
	assert.deepEqual(model.read(RESOURCE).map(point => [point.line, point.status]), [[6, 'no-statement'], [8, 'bound']]);
	assert.ok(model.read(RESOURCE)[1].locations.length > 0);
	const bindings = model.bindings;
	model.set(RESOURCE, [6, 8]); assert.equal(model.bindings, bindings); assert.equal(changed, 1, 'same set does not rebind or autosave');
	model.set({ contextId: TEST_CARTRIDGE_CONTEXT_IDS[1], path: 'absent.lua' }, [2]);
	assert.equal(model.read({ contextId: TEST_CARTRIDGE_CONTEXT_IDS[1], path: 'absent.lua' })[0].status, 'image-unavailable');
	const saved = model.serialize(); model.restore(saved); assert.deepEqual(model.serialize(), saved);
	assert.equal(model.toggle(RESOURCE, 8), false); assert.deepEqual([...model.get(RESOURCE)], [6]);
	assert.equal(changed, 3); detach();
});

test('installed debug-source handles never read dirty source and expire with code installation', t => {
	const f = fixture(t), sources = new DebuggerSourceContext(f.state);
	f.sources.catalog.getContext(TEST_SYSTEM_CONTEXT_ID).luaSources.records[0].src = '-- dirty\n' + SOURCE;
	f.sources.catalog.getContext(TEST_SYSTEM_CONTEXT_ID).luaSources.records[0].source_path = 'renamed.lua';
	const handle = sources.list()[0].source;
	assert.equal(sources.read(handle).text, SOURCE);
	assert.equal(sources.read(handle).path, RESOURCE.path);
	assert.equal(sources.setBreakpoints(handle, [8]).breakpoints[0].status, 'bound');
	f.sources.currentBlua32Media = { ...f.sources.currentBlua32Media, system: createBlua32SystemSourceImage(f.image.image, f.image.symbols, f.image.biosImports, f.sources.currentBlua32Media.system!.sources, TEST_SYSTEM_CONTEXT_ID) };
	f.state.breakpoints.rebind();
	assert.throws(() => sources.read(handle), /expired/); assert.throws(() => sources.setBreakpoints(handle, []), /expired/);
	assert.deepEqual(f.state.breakpoints.readInstallation(RESOURCE, -1), [], 'compiled requests retire with the old image');
	assert.deepEqual([...f.state.breakpoints.get(RESOURCE)], [], 'an installed handle does not write authored gutter requests');
	sources.dispose(); assert.throws(() => sources.read(handle), /does not belong/);
});

test('cancellation pauses owned continuation and a source step before its first instruction', async t => {
	for (const mode of ['continue', 'into'] as const) {
		const f = fixture(t); f.stopped();
		const before = f.cpu.readFramePc(f.cpu.getFrameDepth() - 1), abort = new AbortController();
		const op = f.owner.resume(mode, 'workbench', abort.signal); abort.abort();
		assert.equal(runtimeDebuggerExecutionRequested(f.state), false); assert.equal(f.execution.userPaused, true);
		f.execute(); assert.equal((await op.completion).reason, 'cancelled');
		assert.equal(f.cpu.readFramePc(f.cpu.getFrameDepth() - 1), before);
	}
});

test('older cancellation releases only its own source intent, not a newer manual Continue', async t => {
	const f = fixture(t); f.stopped();
	const op = f.owner.resume('into', 'workbench');
	f.execution.requestExecution(true);
	resumeRuntimeDebugger(f.state, RuntimeDebuggerResumeMode.Continue, 'game');
	const revision = f.state.executionRevision;
	f.owner.cancel(op);
	assert.equal((await op.completion).reason, 'superseded');
	assert.equal(f.state.executionRevision, revision); assert.equal(f.state.executionContext, 'game'); assert.equal(f.execution.userPaused, false);
});

test('manual pause retires an old step before the next CPU slice, without replacing the pause', async t => {
	const f = fixture(t); f.stopped();
	const pc = f.state.source.stop!.pc, op = f.owner.resume('into', 'workbench');
	f.execution.setPauseReason(HostPauseReason.Requested, true); f.execute();
	assert.equal((await op.completion).reason, 'superseded'); assert.equal(f.execution.userPaused, true);
	assert.equal(f.cpu.readFramePc(f.cpu.getFrameDepth() - 1), pc); assert.equal(runtimeDebuggerExecutionRequested(f.state), false);
});

test('a resumed guest-call plan is retained; its boundary stops source execution before gameplay', async t => {
	const f = fixture(t); f.stopped();
	let discards = 0;
	const plan = { honorUserStops: true, executionDomainMask: 0, preMaskableInterruptDomainMask: 0,
		shouldStop: () => false, willExecute() {}, didExecute: () => RuntimeDebuggerPlanResult.Complete,
		didFault: () => RuntimeDebuggerPlanResult.Complete, discard: () => { discards++; } };
	f.state.plans.pushControlPlan(plan, 'workbench'); f.state.plans.setControlSuspended(true);
	const op = f.owner.resume('out', 'workbench');
	assert.equal(f.state.plans.activeControlPlan, plan); assert.equal(discards, 0);
	f.state.plans.didExecute(); f.owner.afterHostFrame();
	assert.equal((await op.completion).reason, 'control-boundary'); assert.equal(f.execution.userPaused, true);
	assert.equal(runtimeDebuggerExecutionRequested(f.state), false); assert.equal(discards, 0);
});

test('cancelling a resumed Terminal call pauses its plan instead of discarding its stack', async t => {
	const f = fixture(t); f.stopped();
	f.state.plans.pushControlPlan({ honorUserStops: true, executionDomainMask: 0, preMaskableInterruptDomainMask: 0,
		shouldStop: () => false, willExecute() {}, didExecute: () => RuntimeDebuggerPlanResult.Active,
		didFault: () => RuntimeDebuggerPlanResult.Active, discard: () => assert.fail('never discard the call on Stop') }, 'workbench');
	f.state.plans.setControlSuspended(true);
	const op = f.owner.resume('continue', 'workbench'); f.owner.cancel(op); f.owner.afterHostFrame();
	assert.equal((await op.completion).reason, 'cancelled'); assert.equal(f.state.plans.controlSuspended, true);
});

test('a source-stop receipt waits for outstanding history work without running further instructions', async t => {
	const f = fixture(t); f.stopped();
	const hold = Promise.withResolvers<void>();
	const op = f.owner.resume('into', 'workbench');
	f.tasks.schedule(() => hold.promise, assert.fail, RuntimeTaskKind.History);
	f.execute(); assert.equal(f.state.source.stop !== undefined, true); assert.equal(op.result, undefined);
	assert.equal(runtimeDebuggerExecutionRequested(f.state), false);
	hold.resolve(); await f.tasks.join(); f.owner.afterHostFrame();
	assert.equal((await op.completion).reason, 'step'); assert.equal(f.inspection.canInspect, true);
});

test('fault, physical reset and target shutdown each settle pending operations honestly', async t => {
	for (const event of ['fault', 'host-fault', 'reset', 'close'] as const) {
		const f = event === 'fault' ? fixture(t, "require('supervisor_fault'); raise_fault('probe fault')", 0, [SUPERVISOR_FAULT_MODULE]) : fixture(t);
		const op = f.owner.resume('continue', 'workbench');
		if (event === 'fault') { runToSupervisorFault(f.runtime); recordSupervisorFault(f.fault, f.sources, f.runtime, f.guest); f.owner.afterHostFrame(); }
		else if (event === 'host-fault') { f.fault.hostFrameFailure = new TypeError('host failure').stack; f.owner.afterHostFrame(); }
		else if (event === 'reset') { f.cpu.reset(); f.owner.didReset(); resetRuntimeDebuggerExecution(f.state); }
		else f.owner.dispose();
		const result = await op.completion;
		assert.equal(result.status, event === 'fault' ? 'stopped' : event === 'host-fault' ? 'failed' : event === 'reset' ? 'replaced' : 'interrupted');
		assert.equal(runtimeDebuggerExecutionRequested(f.state), false);
	}
});

test('conversation lifecycle cancels its own execution and keeps persistent breakpoints', async t => {
	const f = fixture(t), lifetime = new AbortController();
	const tools = new WorkspaceRuntimeTools(f.inspection, f.frameNavigation, f.gameCapture, f.luaEvaluation, f.owner, f.actorExecution, f.boots, f.hotResumes, f.events, f.gteHistory, f.gpuHistory, lifetime.signal);
	const catalog = await tools.execute('studio_list_debug_sources', { target: f.inspection.target });
	const source = (catalog.data as { source: string }[])[0].source;
	await tools.execute('studio_set_breakpoints', { source, lines: [8] });
	const pending = tools.execute('studio_resume_debugger', { target: f.inspection.target, mode: 'continue' });
	lifetime.abort(); f.owner.afterHostFrame();
	assert.equal(((await pending).data as Awaited<SourceExecutionOperation['completion']>).reason, 'cancelled');
	assert.deepEqual(f.state.breakpoints.readInstallation(RESOURCE, -1).map(point => point.line), [8]); assert.equal(f.execution.userPaused, true);
	assert.throws(() => decodeDebuggerToolRequest('studio_set_breakpoints', { source, lines: [1, 1] }), /distinct/);
	assert.throws(() => decodeDebuggerToolRequest('studio_resume_debugger', { target: 'x', mode: 'instruction' }), /continue\/into\/over\/out/);
});

const THREAD_PRIMITIVES = [...COROUTINE_FIRMWARE_MODULES, { path: 'thread_primitives', source: `
local entries<const> = require('bmsx/startup')
create_co = require('coroutine').create
resume_co = blua32.closure(entries.coroutine_resume)
raise_error = require([[kernel/raise]])
return true` }];

for (const optLevel of [3] as const) {
	for (const mode of ['into', 'over'] as const) test(`O${optLevel}: ${mode} follows its thread, not an equal-depth resumed coroutine`, async t => {
		const f = fixture(t, `require('thread_primitives'); child = create_co(function()
 child_value = 1
 child_value = 2
end)
local resume<const> = resume_co
resume(child)
root_value = 3`, optLevel, THREAD_PRIMITIVES);
		f.state.breakpoints.set(RESOURCE, [6]);
		assert.equal(runCpuWithinBudget(f.cpu, 100_000), RunResult.ExecutionStopped); assert.equal(f.line(), 6);
		const parent = f.cpu.activeThread.address;
		const operation = f.owner.resume(mode, 'workbench'); f.execute();
		assert.equal((await operation.completion).reason, 'step'); assert.equal(f.line(), 7);
		assert.equal(f.state.source.stop!.thread, parent);
		assert.equal(readStockGlobalValue(f.cpu.memory, nativeHeapReference(f.cpu).stringPool.intern('child_value')), valueInteger(2));
	});
	for (const failure of [false, true]) for (const mode of ['over', 'out'] as const)
	test(`O${optLevel}: selected thread ${failure ? 'failure' : 'return'} completes ${mode} before resumer code`, async t => {
		const f = fixture(t, `require('thread_primitives'); child = create_co(function()
 child_value = 1
 ${failure ? "raise_error('failure')" : 'return 42'}
end)
resume_co(child)
root_value = 3`, optLevel, THREAD_PRIMITIVES);
		f.state.breakpoints.set(RESOURCE, [3]);
		assert.equal(runCpuWithinBudget(f.cpu, 100_000), RunResult.ExecutionStopped);
		const child = f.cpu.activeThread.address;
		assert.notEqual(child, f.cpu.rootThread.address);
		assert.equal(f.cpu.getFrameDepth(), 2, 'the ordinary coroutine body executes above its guest entry frame');
		assert.equal(f.owner.canResume(mode), true);
		const operation = f.owner.resume(mode, 'workbench'); f.execute();
		assert.equal((await operation.completion).reason, 'thread-completed');
		assert.equal(f.cpu.memory.readRamRecordWord(child + StockThreadField.Status), failure ? ThreadStatus.Failed : ThreadStatus.Dead);
		assert.equal(f.cpu.activeThread.address, f.cpu.rootThread.address);
		assert.equal(readStockGlobalValue(f.cpu.memory, nativeHeapReference(f.cpu).stringPool.intern('root_value')), valueNil(), 'the operation never runs its resumer');
		assert.equal(runtimeDebuggerExecutionRequested(f.state), false);
	});
	test(`O${optLevel}: a selected-thread step still honors other coroutine breakpoints`, async t => {
		const f = fixture(t, `require('thread_primitives'); child = create_co(function()
 child_value = 1
end)
resume_co(child)
root_value = 3`, optLevel, THREAD_PRIMITIVES);
		f.state.breakpoints.set(RESOURCE, [2, 4]);
		assert.equal(runCpuWithinBudget(f.cpu, 100_000), RunResult.ExecutionStopped); assert.equal(f.line(), 4);
		const operation = f.owner.resume('over', 'workbench'); f.execute();
		assert.equal((await operation.completion).reason, 'breakpoint'); assert.equal(f.line(), 2);
		assert.equal(f.state.source.stop!.reason, RuntimeDebuggerStopReason.Breakpoint);
		assert.equal(f.state.source.stop!.thread, asThread(readStockGlobalValue(f.cpu.memory, nativeHeapReference(f.cpu).stringPool.intern('child')), nativeHeapReference(f.cpu).gc));
	});
	for (const recompile of [false, true]) test(`O${optLevel}: another thread cannot consume resume suppression at the same depth (Hot Resume ${recompile})`, t => {
		const f = fixture(t, `require('thread_primitives'); other = function()
 child_value = 1
end
child = create_co(function() other(); child_done = true end)
invoke = function() resume_co(child) end
write_parent = function()
 root_value = 0
 root_value = 1
end
write_parent()`, optLevel, THREAD_PRIMITIVES);
		f.state.breakpoints.set(RESOURCE, [2, 7]);
		assert.equal(runCpuWithinBudget(f.cpu, 100_000), RunResult.ExecutionStopped); assert.equal(f.line(), 7);
		const depth = f.cpu.getFrameDepth();
		resumeRuntimeDebugger(f.state, RuntimeDebuggerResumeMode.Continue);
		f.cpu.beginCompletionCall(asClosure(readStockGlobalValue(f.cpu.memory, nativeHeapReference(f.cpu).stringPool.intern('invoke')), nativeHeapReference(f.cpu).gc));
		assert.equal(runCpuWithinBudget(f.cpu, 100_000, depth), RunResult.ExecutionStopped);
		assert.equal(f.line(), 2); assert.equal(f.cpu.getFrameDepth(), depth);
		assert.notEqual(f.state.source.stop!.thread, f.cpu.rootThread.address);
		if (recompile) applyRuntimeDebuggerHotResume(f.state, f.state.breakpoints.compile(f.sources.currentBlua32Media));
		f.state.breakpoints.set(RESOURCE, recompile ? [7] : []);
		resumeRuntimeDebugger(f.state, RuntimeDebuggerResumeMode.Continue);
		runCpuWithinBudget(f.cpu, 100_000, depth);
		assert.notEqual(f.state.source.domainMask, 0, 'the parked parent still owns resume suppression');
		runCpuWithinBudget(f.cpu, 100_000);
		assert.equal(readStockGlobalValue(f.cpu.memory, nativeHeapReference(f.cpu).stringPool.intern('root_value')), valueInteger(1));
		f.state.breakpoints.set(RESOURCE, []);
		assert.equal(f.state.source.domainMask, 0, 'the last suppression releases the instrumented path');
	});
	test(`O${optLevel}: discarding an aborted activation releases only its instrumentation borrow`, t => {
		const f = fixture(t, `require('thread_primitives'); child = create_co(function()
 child_value = 1
end)
resume_co(child)`, optLevel, THREAD_PRIMITIVES);
		f.state.breakpoints.set(RESOURCE, [2]);
		assert.equal(runCpuWithinBudget(f.cpu, 100_000), RunResult.ExecutionStopped);
		const child = f.cpu.activeThread.address;
		resumeRuntimeDebugger(f.state, RuntimeDebuggerResumeMode.Continue);
		// This models the owning completion batch aborting before its resumed instruction.
		f.state.source.discardFrames(child, 0);
		f.state.breakpoints.set(RESOURCE, []);
		assert.equal(f.state.source.domainMask, 0);
	});
}
