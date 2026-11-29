import { linkManagedTestSystem } from '../helpers/managed_system';
import { runGuestToHalt } from '../helpers/cpu_execution';
import { stockHeapLogicalBytes } from '../../ide/runtime/stock_heap_inspection';
import { readFileSync } from 'node:fs';
import { captureCpuCheckpoint, restoreCpuCheckpoint } from '../helpers/cpu_execution';
import { TEST_SYSTEM_CONTEXT_ID } from '../helpers/runtime_sources';
import { captureInstalledLuaSources } from '../../ide/runtime/source_registry';
import assert from 'node:assert/strict';
import test from 'node:test';
import { ValueTag, valuePayload } from '../../machine/ts/machine/cpu/value';
import { createBlua32SystemSourceImage } from '../../ide/runtime/sources';
import type { LuaSourceRegistry } from '../../ide/runtime/source_registry';
import { SuspendedGuestSession } from '../../ide/runtime/suspended_guest';
import { RuntimeTransport } from '../../ide/runtime/transport';
import { BehaviorRuntimeInspection } from '../../ide/workbench/contrib/behavior_lens/runtime_inspection';
import { readStateMachineInstances } from '../../ide/workbench/contrib/behavior_lens/state_machine_runtime';
import { writeTestBlua32Rom } from '../helpers/blua32';
import { createTestRuntime, createTestSystemImageRuntimeSourceState } from '../helpers/runtime_sources';
import type { HostRewind } from '../../hosts/common/rewind';
import { SuspendedValuePresentation } from '../../ide/runtime/value_presentation';
import { applyRuntimeSaveState, captureRuntimeSaveState, RuntimeRestoreOrigin } from '../../machine/ts/machine/runtime/save_state';
import { HistoryMode } from '../../machine/ts/machine/runtime/history/history';
import { afterTest } from '../helpers/test_cleanup';

const enum BehaviorEdit { ChangeState = 1, ChangeData, TrimNested, GrowDefinition, RemoveComponent, RestoreComponent }

/** The stored projection, isolated from lifecycle execution for history tests. */
function buildBehaviorProgram() {
	const modules = [
		{ path: 'cartlib/fsm/fsm_component', source: 'return {}' },
		{ path: 'cartlib/world/world', source: 'return { _objects = {} }' },
		{ path: 'cartlib/registry', source: readFileSync('cartlib/registry.lua', 'utf8') },
	];
	const source = `local world<const> = require('cartlib/world/world')
local registry<const> = require('cartlib/registry')
local type<const> = require('cartlib/fsm/fsm_component')
local state<const> = { id = 'root', localdef_id = 'test', current_id = 'a', states = {}, state_ids = {}, data = {
answer = 42, nested = { value = 7, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 }, [1] = 'numeric', ['1'] = 'string', [true] = 'boolean' },
definition = { def_id = 'root', on = {} } }
local owner<const> = { id = 2 }
local component<const> = { id = 1, owner = owner, enabled = true, _started = true,
_machines = { state }, _machines_by_id = { test = state } }
owner._components_by_class = { [type] = { component } }
world._objects[1] = owner
registry:register(component)
bss operation: word
while true do
	halt_until_irq
	local op<const> = *operation
	if op == ${BehaviorEdit.ChangeState} then state.current_id = 'b'
	elseif op == ${BehaviorEdit.ChangeData} then state.data.answer = 43; state.data.nested.value = 8; state.data.nested[2] = 11
	elseif op == ${BehaviorEdit.TrimNested} then state.data.nested[9] = nil; state.data.nested[10] = nil; state.data.nested.value = nil
	elseif op == ${BehaviorEdit.GrowDefinition} then state.definition.initial = 'a'
	elseif op == ${BehaviorEdit.RemoveComponent} then registry:deregister(component); world._objects[1] = nil
	elseif op == ${BehaviorEdit.RestoreComponent} then registry:register(component); world._objects[1] = owner end
end`;
	return linkManagedTestSystem(source, 0, modules);
}
const program = buildBehaviorProgram(), rom = writeTestBlua32Rom(program);
function fixture(historical = false) {
	const runtime = createTestRuntime(rom), cpu = runtime.machine.cpu;
	const registry: LuaSourceRegistry = { records: [], path2lua: {}, module2lua: {}, entrySourcePath: '', projectRootPath: '', can_boot_from_source: false, revision: 0 };
	const sources = createTestSystemImageRuntimeSourceState(rom, registry);
	sources.currentBlua32Media = { system: createBlua32SystemSourceImage(program.layout, program.symbols, program.biosImports, captureInstalledLuaSources(registry, program.symbols.metadata.compiledModulePaths), TEST_SYSTEM_CONTEXT_ID), cartridgeSlots: [null, null] };
	runtime.boot();
	const beforeBirth = captureCpuCheckpoint(cpu);
	runGuestToHalt(cpu, 3_000_000);
	const guest = new SuspendedGuestSession(runtime);
	runtime.history.onWillEndReview = () => guest.willEndHistoryReview();
	runtime.onStateRestored = origin => guest.invalidate(origin === RuntimeRestoreOrigin.HistorySeek ? 'history-restored' : 'heap-replaced');
	runtime.onStateReset = () => guest.invalidate('heap-replaced');
	const rewind = { active: historical, seeking: false, playing: false };
	const choice = readStateMachineInstances(sources, guest, -1).items[0];
	const transport = new RuntimeTransport(runtime, null!, rewind as HostRewind, null!, () => true);
	const componentHashId = guest.identityScalar(choice.component, ValueTag.Table), machineHashId = guest.identityScalar(choice.machine, ValueTag.Table);
	const machineObject = valuePayload(choice.machine);
	const inspection = new BehaviorRuntimeInspection(sources, guest, rewind as HostRewind, -1, sources.currentBlua32Media.system!,
		{ kind: 'state_machine', componentHashId, machineHashId, stateHashId: machineHashId }, transport);
	const command = program.symbols.metadata.staticScopes.declarations.find(d => d.name === 'operation')!;
	assert.ok('address' in command);
	const operationAddress = command.address;
	function perform(op: BehaviorEdit) {
		runtime.machine.memory.writeMappedWord(operationAddress, op);
		cpu.clearHaltUntilIrq();
		runGuestToHalt(cpu, 3_000_000);
	}
	return { runtime, cpu, guest, perform, sources, rewind, inspection, transport, beforeBirth, choice, componentHashId, machineHashId, machineObject };
}

test('visible behavior inspection compares completed observations, not paused refreshes, and reacquires history values', t => {
	const f = fixture(); afterTest(t, () => f.inspection.dispose());
	const document = f.inspection.refresh()!, before = document.map(row => row.value), alive = captureCpuCheckpoint(f.cpu);
	const current = document.find(row => row.value === 'a')!;
	assert.ok(document.every(row => row.valueChanged === false));
	let reads = 0;
	const read = f.guest.readStringMember.bind(f.guest), visit = f.guest.visitTableEntries.bind(f.guest);
	t.mock.method(f.guest, 'readStringMember', (...args: Parameters<typeof read>) => { reads++; return read(...args); });
	t.mock.method(f.guest, 'visitTableEntries', (...args: Parameters<typeof visit>) => { reads++; return visit(...args); });
	for (let paint = 0; paint < 1000; paint++) assert.equal(f.inspection.refresh(), undefined);
	assert.equal(reads, 0);
	f.guest.invalidate();
	f.perform(BehaviorEdit.ChangeState);
	assert.strictEqual(f.inspection.refresh(), document);
	assert.equal(current.value, 'b'); assert.equal(current.valueChanged, true);
	assert.ok(document.every(row => row.valueChanged === (row === current)));
	const observedReads = reads;
	assert.ok(observedReads > 0);
	for (let paint = 0; paint < 1000; paint++) assert.equal(f.inspection.refresh(), undefined);
	assert.equal(reads, observedReads); assert.equal(current.valueChanged, true);
	f.guest.invalidate();
	assert.strictEqual(f.inspection.refresh(), document);
	assert.equal(current.value, 'b'); assert.ok(document.every(row => row.valueChanged === false));
	assert.ok(reads > observedReads);
	restoreCpuCheckpoint(f.cpu, alive); f.guest.invalidate('history-restored');
	assert.equal(valuePayload(readStateMachineInstances(f.sources, f.guest, -1).items[0].machine), f.machineObject, 'history restores the machine record at its saved address');
	assert.strictEqual(f.inspection.refresh(), document);
	assert.deepEqual(document.map(row => row.value), before);
	assert.equal(current.valueChanged, true, 'restoring a previous value is a change from the last completed observation');
	assert.ok(document.every(row => row.valueChanged === (row === current)));
	f.inspection.interaction.running = true; f.guest.invalidate('heap-replaced');
	assert.equal(f.inspection.interaction.running, false);
	const retired = f.inspection.refresh()!;
	assert.ok(retired.every(row => row.warning && row.valueChanged === false));
	const retiredReads = reads;
	f.guest.invalidate();
	assert.equal(f.inspection.refresh(), undefined);
	assert.equal(reads, retiredReads, 'a retired inspection does not reacquire guest members');
});

test('live readback retains rows and skips warmed formatting while still reading authoritative mutable state', t => {
	const f = fixture(); afterTest(t, () => f.inspection.dispose());
	const document = f.inspection.refresh()!, rows = document.slice();
	let formatted = 0, reads = 0;
	const format = f.guest.formatStoredEntries.bind(f.guest), read = f.guest.readStringMember.bind(f.guest);
	t.mock.method(f.guest, 'formatStoredEntries', (value: Parameters<typeof format>[0]) => { formatted++; return format(value); });
	t.mock.method(f.guest, 'readStringMember', (...args: Parameters<typeof read>) => { reads++; return read(...args); });
	const before = [stockHeapLogicalBytes(f.cpu.memory), f.runtime.machine.scheduler.currentNowCycles()];
	for (let update = 0; update < 1000; update++) {
		f.guest.invalidate();
		assert.equal(f.inspection.refresh(), undefined);
	}
	assert.equal(formatted, 0);
	assert.ok(reads > 1000);
	assert.ok(document.every((row, index) => row === rows[index]));
	assert.deepEqual([stockHeapLogicalBytes(f.cpu.memory), f.runtime.machine.scheduler.currentNowCycles()], before);
	const previous = document.map(row => row.value);
	f.guest.invalidate(); f.perform(BehaviorEdit.ChangeData);
	assert.strictEqual(f.inspection.refresh(), document);
	assert.equal(document.filter((row, index) => row.value !== previous[index]).length, 1);
	assert.equal(formatted, 1, 'changed table text is reformatted, unchanged fields are not');
	const count = document.length;
	f.guest.invalidate(); f.perform(BehaviorEdit.GrowDefinition);
	assert.strictEqual(f.inspection.refresh(), document);
	assert.equal(document.length, count + 1, 'mutable definitions are not assumed to have immutable topology');
});

test('retained value presentation compares mutable entries, preserves preview semantics and reacquires restored string ids', t => {
	const f = fixture(); afterTest(t, () => f.inspection.dispose());
	const retained = new SuspendedValuePresentation(f.guest), alive = captureCpuCheckpoint(f.cpu);
	let data = f.guest.readStringMember(f.choice.machine, 'data');
	const original = retained.update(data);
	assert.equal(original, f.guest.formatStoredEntries(data));
	f.guest.invalidate(); f.perform(BehaviorEdit.ChangeData);
	assert.notEqual(retained.update(data), original);
	assert.equal(retained.update(data), f.guest.formatStoredEntries(data));
	const expanded = retained.update(data);
	f.guest.invalidate(); f.perform(BehaviorEdit.TrimNested);
	assert.notEqual(retained.update(data), expanded);
	assert.equal(retained.update(data), f.guest.formatStoredEntries(data));
	restoreCpuCheckpoint(f.cpu, alive); f.guest.invalidate('history-restored'); retained.invalidate();
	data = f.guest.readStringMember(readStateMachineInstances(f.sources, f.guest, -1).items[0].machine, 'data');
	assert.equal(retained.update(data), original);
});

test('an inspector opened during history review retains absent membership through forward replay', t => {
	const f = fixture(true); afterTest(t, () => f.inspection.dispose());
	const document = f.inspection.refresh()!, before = document.map(row => row.value);
	f.guest.invalidate(); f.perform(BehaviorEdit.RemoveComponent);
	assert.strictEqual(f.inspection.refresh(), document);
	assert.ok(document.every(row => row.warning && row.valueChanged === false));
	f.guest.invalidate(); f.perform(BehaviorEdit.RestoreComponent);
	assert.strictEqual(f.inspection.refresh(), document);
	assert.deepEqual(document.map(row => row.value), before);
	assert.ok(document.every(row => row.valueChanged === false));
});

test('historical absence preserves a behavior bookmark across replay and repeated retained-frame navigation', t => {
	const f = fixture(); afterTest(t, () => f.inspection.dispose());
	const document = f.inspection.refresh()!, before = document.map(row => row.value), alive = captureCpuCheckpoint(f.cpu);
	for (let visit = 0; visit < 2; visit++) {
		restoreCpuCheckpoint(f.cpu, f.beforeBirth); f.guest.invalidate('history-restored');
		f.rewind.seeking = true;
		assert.equal(f.inspection.refresh(), undefined);
		f.rewind.seeking = false;
		assert.strictEqual(f.inspection.refresh(), document);
		assert.ok(document.every(row => row.warning && row.valueChanged === false));
		f.guest.invalidate();
		assert.equal(f.inspection.refresh(), undefined, 'replay execution does not admit a live branch');
		restoreCpuCheckpoint(f.cpu, alive); f.guest.invalidate('history-restored');
		const restored = readStateMachineInstances(f.sources, f.guest, -1).items[0];
		assert.equal(f.guest.identityScalar(restored.component, ValueTag.Table), f.componentHashId);
		assert.equal(f.guest.identityScalar(restored.machine, ValueTag.Table), f.machineHashId);
		assert.equal(valuePayload(restored.machine), f.machineObject);
		assert.strictEqual(f.inspection.refresh(), document);
		assert.deepEqual(document.map(row => row.value), before);
		assert.ok(document.every(row => row.valueChanged === false), 'unavailable membership ends the previous comparison baseline');
	}
});

for (const observed of [false, true]) test(`live admission retires ${observed ? 'observed' : 'hidden'} historical absence before reused table ids`, t => {
	const f = fixture(); afterTest(t, () => f.inspection.dispose());
	const document = f.inspection.refresh()!;
	restoreCpuCheckpoint(f.cpu, f.beforeBirth); f.guest.invalidate('history-restored');
	f.rewind.seeking = true;
	assert.equal(f.inspection.refresh(), undefined);
	f.rewind.seeking = false;
	if (observed) assert.ok(f.inspection.refresh()!.every(row => row.warning && row.valueChanged === false));
	f.inspection.interaction.running = true;
	f.guest.willEndHistoryReview();
	assert.equal(f.inspection.interaction.running, false);
	assert.strictEqual(f.inspection.refresh(), document, 'admission publishes retirement before another execution invalidation');
	assert.ok(document.every(row => row.warning && row.valueChanged === false));
	f.guest.invalidate();
	runGuestToHalt(f.cpu, 3_000_000);
	const newChoice = readStateMachineInstances(f.sources, f.guest, -1).items[0];
	assert.equal(f.guest.identityScalar(newChoice.component, ValueTag.Table), f.componentHashId);
	assert.equal(f.guest.identityScalar(newChoice.machine, ValueTag.Table), f.machineHashId);
	assert.equal(f.inspection.refresh(), undefined, 'new allocation identities cannot reactivate the retired selection');
});

test('live admission keeps a restored behavior instance and later live removal retires it', t => {
	const f = fixture(); afterTest(t, () => f.inspection.dispose());
	const document = f.inspection.refresh()!, before = document.map(row => row.value), alive = captureCpuCheckpoint(f.cpu);
	restoreCpuCheckpoint(f.cpu, f.beforeBirth); f.guest.invalidate('history-restored');
	f.inspection.refresh();
	restoreCpuCheckpoint(f.cpu, alive); f.guest.invalidate('history-restored');
	f.inspection.interaction.running = true;
	f.guest.willEndHistoryReview();
	assert.equal(f.inspection.interaction.running, true, 'admission resolves current membership even before the pane observes it');
	assert.strictEqual(f.inspection.refresh(), document);
	assert.deepEqual(document.map(row => row.value), before);
	f.guest.invalidate(); f.perform(BehaviorEdit.RemoveComponent);
	assert.equal(readStateMachineInstances(f.sources, f.guest, -1).items.length, 0);
	assert.strictEqual(f.inspection.refresh(), document);
	assert.equal(f.inspection.interaction.running, false);
	assert.ok(document.every(row => row.warning && row.valueChanged === false));
	f.guest.invalidate(); f.perform(BehaviorEdit.RestoreComponent);
	assert.equal(f.guest.identityScalar(readStateMachineInstances(f.sources, f.guest, -1).items[0].component, ValueTag.Table), f.componentHashId);
	let reads = 0;
	const read = f.guest.readStringMember.bind(f.guest);
	t.mock.method(f.guest, 'readStringMember', (...args: Parameters<typeof read>) => { reads++; return read(...args); });
	assert.equal(f.inspection.refresh(), undefined);
	assert.equal(reads, 0, 'a retired live instance does not silently reattach');
});

test('ending review before a guest mutation retires subsequently missing membership', t => {
	const f = fixture(); afterTest(t, () => f.inspection.dispose());
	const document = f.inspection.refresh()!;
	const history = f.runtime.history;
	history.start({ checkpointCapacity: 2, inputCapacity: 8, checkpointIntervalCycles: 1000000 });
	history.captureCheckpoint();
	history.beginSeek(history.latestCycles);
	assert.equal(history.mode, HistoryMode.Reviewing);
	f.inspection.interaction.running = true;
	history.stop();
	f.guest.invalidate(); f.perform(BehaviorEdit.RemoveComponent);
	assert.equal(history.mode, HistoryMode.Disabled);
	assert.strictEqual(f.inspection.refresh(), document);
	assert.equal(f.inspection.interaction.running, false);
	assert.ok(document.every(row => row.warning && row.description.includes('SELECT A RUNTIME INSTANCE AGAIN')));
	f.guest.invalidate(); f.perform(BehaviorEdit.RestoreComponent);
	assert.equal(f.inspection.refresh(), undefined, 'ending recording must not leave the inspector in historical mode');
});

for (const observed of [false, true]) test(`discarding review retires ${observed ? 'observed' : 'hidden'} missing identities before reuse`, t => {
	const f = fixture(); afterTest(t, () => f.inspection.dispose());
	const document = f.inspection.refresh()!;
	const history = f.runtime.history;
	restoreCpuCheckpoint(f.cpu, f.beforeBirth);
	history.start({ checkpointCapacity: 2, inputCapacity: 8, checkpointIntervalCycles: 1000000 });
	history.captureCheckpoint();
	runGuestToHalt(f.cpu, 3_000_000);
	history.beginSeek(history.earliestCycles);
	if (observed) assert.ok(f.inspection.refresh()!.every(row => row.warning));
	f.inspection.interaction.running = true;
	history.stop();
	assert.equal(f.inspection.interaction.running, false, 'discard reconciles before another guest allocation');
	f.guest.invalidate(); runGuestToHalt(f.cpu, 3_000_000);
	const replacement = readStateMachineInstances(f.sources, f.guest, -1).items[0];
	assert.equal(f.guest.identityScalar(replacement.component, ValueTag.Table), f.componentHashId);
	assert.equal(f.guest.identityScalar(replacement.machine, ValueTag.Table), f.machineHashId);
	assert.strictEqual(f.inspection.refresh(), document);
	assert.ok(document.every(row => row.warning && row.description.includes('SELECT A RUNTIME INSTANCE AGAIN')));
});

for (const operation of ['reset', 'load'] as const) test(`${operation} ending review still retires the replaced guest heap`, t => {
	const f = fixture(); afterTest(t, () => f.inspection.dispose());
	f.inspection.refresh();
	const replacement = captureRuntimeSaveState(f.runtime);
	const history = f.runtime.history;
	history.start({ checkpointCapacity: 2, inputCapacity: 8, checkpointIntervalCycles: 1000000 });
	history.captureCheckpoint();
	history.beginSeek(history.latestCycles);
	if (operation === 'reset') f.runtime.rebootSystem();
	else applyRuntimeSaveState(f.runtime, replacement);
	const document = f.inspection.refresh()!;
	assert.ok(document.every(row => row.warning && row.value === 'THE GUEST HEAP WAS REPLACED.'));
});

test('heap replacement remains terminal across historical navigation and live admission', t => {
	const f = fixture(); afterTest(t, () => f.inspection.dispose());
	f.inspection.refresh();
	const alive = captureCpuCheckpoint(f.cpu);
	f.guest.invalidate('heap-replaced');
	const document = f.inspection.refresh()!, retired = document.map(row => row.value);
	restoreCpuCheckpoint(f.cpu, alive); f.guest.invalidate('history-restored');
	f.guest.willEndHistoryReview();
	assert.equal(f.inspection.refresh(), undefined);
	assert.deepEqual(document.map(row => row.value), retired, 'history admission does not replace the retirement reason');
});


test('behavior inspection owns its physical target before readback and retires only its own attachment', t => {
	const f = fixture(); afterTest(t, () => f.inspection.dispose());
	assert.equal(f.inspection.interaction.transport, f.transport);
	assert.equal(f.inspection.interaction.running, false);
	const observations: Array<[RuntimeTransport | null, boolean]> = [];
	afterTest(t, f.inspection.interaction.onDidChange(() => observations.push([f.inspection.interaction.transport, f.inspection.interaction.running])));
	f.inspection.interaction.running = true;
	f.guest.invalidate('heap-replaced');
	assert.deepEqual(observations, [[f.transport, true], [f.transport, false]]);
	assert.equal(f.inspection.interaction.transport, f.transport, 'a lost instance does not select a different physical target');
	f.inspection.dispose();
	assert.deepEqual(observations.at(-1), [null, false]);
});
