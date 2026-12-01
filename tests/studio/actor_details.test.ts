import { nativeHeapReference } from '../helpers/native_heap/reference';
import { captureCpuCheckpoint, restoreCpuCheckpoint } from '../helpers/cpu_execution';
import { TEST_SYSTEM_CONTEXT_ID } from '../helpers/runtime_sources';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { asStringId, valueInteger, valueString, ValueTag, valuePayload } from '../../machine/ts/machine/cpu/value';
import { linkManagedTestSystem } from '../helpers/managed_system';
import { createBlua32SystemSourceImage } from '../../ide/runtime/sources';
import { captureInstalledLuaSources, registerLuaSourceRecord, type LuaSourceRegistry } from '../../ide/runtime/source_registry';
import { SuspendedGuestSession, type GuestInvalidationReason } from '../../ide/runtime/suspended_guest';
import { ActorDetails, actorDetailsPropertiesEqual, actorDetailsPropertyMatchesSelection, captureActorDetailsSelection } from '../../ide/workbench/contrib/actor_lab/details';
import { inspectActorNode } from '../../ide/workbench/contrib/actor_lab/inspection';
import { ActorRuntimeTree, findRuntimeActor, runtimeWorld, type ActorNode } from '../../ide/workbench/contrib/actor_lab/runtime';
import { captureActorTarget, resolveActorPath } from '../../ide/workbench/contrib/actor_lab/target';
import { BehaviorRuntimeProperties, runtimePropertyIdentitiesEqual, type RuntimeInspectionProperty } from '../../ide/workbench/contrib/behavior_lens/runtime_properties';
import { runGuestToHalt } from '../helpers/cpu_test_harness';
import { writeTestBlua32Rom } from '../helpers/blua32';
import { createTestRuntime, createTestSystemImageRuntimeSourceState } from '../helpers/runtime_sources';
import { afterTest } from '../helpers/test_cleanup';

// The fixture now boots linked Table allocation and mutator firmware, not a rosterless image.
const WORLD_BOOT_CYCLE_LIMIT = 2_000_000;
const WORLD = `setmetatable = require([[kernel/set_metatable]])
local blackboard<const> = require('cartlib/behaviour_tree/blackboard')
local answer<const> = blackboard.key('answer', 0)
local board<const> = blackboard.new()
board:rebind(blackboard.compile({ answer, blackboard.key('unset') }), {})
board:set(answer, 42)
local fsm<const> = require('cartlib/fsm/fsm_component')
local bt<const> = require('cartlib/behaviour_tree/bt_component')
local timelines<const> = require('cartlib/timeline/timeline_component')
local effects<const> = require('cartlib/actioneffects/actioneffect_component')
local state<const> = { id = 'shared', definition = { on = {}, input_patterns = { 'first' }, input_transitions = { 'transition' } }, states = {}, state_ids = {}, data = { answer = 42 } }
local machine<const> = { localdef_id = 'main', definition = { on = {} }, states = { [1] = state, ['1'] = state }, state_ids = { 1, '1' }, current_id = 1 }
local fsm_component<const> = { id = 'fsm', enabled = true, _owner_component_index = 1, _started = true, _machines = { machine } }
local bt_component<const> = { id = 'bt', tree_id = 'tree', enabled = true, _owner_component_index = 2,
blackboard = board }
local timeline_component<const> = { id = 'timeline', enabled = true, _owner_component_index = 3,
_entries_by_id = { intro = { position_ms = 0, playing = true, program = { duration = 1000 } } } }
local effect_component<const> = { id = 'effects', enabled = true, _owner_component_index = 4,
effects = { pulse = { active_count = 1, definition = { cooldown_ms = 20 } } } }
local ordinary<const> = { id = 'ordinary', enabled = true, _owner_component_index = 5, value = 7, [1] = 'numeric', ['1'] = 'string', callback = function() return 1 end }
local actor<const> = { id = 1, definition_id = 'actor', active = true, health = 0, energy = 0, shield = 0,
data = { answer = 42, nested = { value = 7 } }, tags = {}, events = {},
_components = { fsm_component, bt_component, timeline_component, effect_component, ordinary },
_components_by_class = { [fsm] = { fsm_component }, [bt] = { bt_component }, [timelines] = { timeline_component }, [effects] = { effect_component } } }
local other<const> = { id = 2, definition_id = 'other', active = true, health = 20, energy = 30, shield = 40,
data = {}, tags = {}, events = {}, _components = {}, _components_by_class = {} }
local world<const> = { _objects = { actor, other }, gameplay_time_ms = 0 }
fsm_component.owner = actor; bt_component.owner = actor; timeline_component.owner = actor; effect_component.owner = actor
actor.world = world
function change_data() actor.data.answer = 43; actor.data.nested.value = 8 end
function fill_data() for i = 1, 12 do actor.data[i] = i end end
function change_data_tail() actor.data[12] = 120 end
function set_data_tail_text() actor.data[12] = 'tail' .. (actor.health + 100) end
function grow_component() ordinary.extra = { value = 9 } end
function remove_numeric() machine.states[1] = nil; machine.state_ids = { '1' } end
function advance_gameplay_state() actor.health = actor.health + 1; actor.energy = actor.energy + 2; other.health = other.health + 3 end
function change_keys() ordinary[1] = 'numeric changed'; ordinary['1'] = 'string changed' end
function remove_numeric_field() ordinary[1] = nil end
function remove_actor() world._objects = { other } end
function add_future_field() ordinary['future' .. actor.health] = 91 end
function replace_callback() ordinary.callback = 99 end
function change_input_pattern() state.definition.input_patterns[1] = 'second' end
function duplicate_blackboard_slots()
 local duplicate<const> = blackboard.key('answer', 1)
 board:rebind(blackboard.compile({ answer, duplicate }), {})
 board:set(duplicate, 43)
end
function reorder_duplicate_keys()
 board:rebind(blackboard.compile({ blackboard.key('speed', 10), answer, blackboard.key('answer', 1) }), {})
end
function bind_health_speed()
 board:rebind(blackboard.compile({ blackboard.key('health', 100), blackboard.key('speed', 10), blackboard.key('unset') }), {})
end
function reorder_blackboard_keys()
 board:rebind(blackboard.compile({ blackboard.key('speed', 20), blackboard.key('health', 200), blackboard.key('unset', 500) }), {})
end
function remove_health()
 board:rebind(blackboard.compile({ blackboard.key('speed', 20) }), {})
end
function readd_health()
 board:rebind(blackboard.compile({ blackboard.key('speed', 20), blackboard.key('health', 300) }), {})
end
return world`;

function fixture(worldSource = WORLD, extraOperations: string[] = []) {
	const operations = ['change_data', 'fill_data', 'change_data_tail', 'set_data_tail_text', 'grow_component', 'remove_numeric', 'advance_gameplay_state', 'change_keys', 'remove_numeric_field', 'remove_actor', 'add_future_field', 'replace_callback', 'change_input_pattern', 'duplicate_blackboard_slots', 'reorder_duplicate_keys', 'bind_health_speed', 'reorder_blackboard_keys', 'remove_health', 'readd_health', ...extraOperations];
	const entry = `bss operation: u32
require('cartlib/world/world')
while true do
 halt_until_irq
 ${operations.map((name, index) => (index ? 'elseif' : 'if') + ' *operation == ' + (index + 1) + ' then ' + name + '()').join('\n')}
 end
 *operation = 0
end`;
	const modules = [{ path: 'cartlib/world/world', source: worldSource },
		{ path: 'cartlib/behaviour_tree/blackboard', source: readFileSync('cartlib/behaviour_tree/blackboard.lua', 'utf8') },
		...['cartlib/fsm/fsm_component', 'cartlib/behaviour_tree/bt_component', 'cartlib/timeline/timeline_component', 'cartlib/actioneffects/actioneffect_component']
			.map(path => ({ path, source: 'return {}' }))];
	const image = linkManagedTestSystem(entry, 0, modules), rom = writeTestBlua32Rom(image);
	const command = image.symbols.metadata.staticScopes.declarations.find(item => item.name === 'operation');
	assert.ok(command && 'address' in command);
	const runtime = createTestRuntime(rom), cpu = runtime.machine.cpu;
	const registry: LuaSourceRegistry = { records: [], path2lua: {}, module2lua: {}, entrySourcePath: '', projectRootPath: '', can_boot_from_source: false, revision: 0 };
	for (const module of modules) registerLuaSourceRecord(registry, {
		resid: module.path, type: 'lua', src: module.source, base_src: module.source, base_update_timestamp: 0,
		source_path: `${module.path}.lua`, normalized_source_path: `${module.path}.lua`, module_path: module.path,
		update_timestamp: 0, generated: false, sourceKind: 'project', program_module: true,
	});
	const sources = createTestSystemImageRuntimeSourceState(rom, registry);
	sources.currentBlua32Media = { system: createBlua32SystemSourceImage(image.layout, image.symbols, image.biosImports, captureInstalledLuaSources(registry, image.symbols!.metadata.compiledModulePaths), TEST_SYSTEM_CONTEXT_ID), cartridgeSlots: [null, null] };
	cpu.reset(); const beforeBirth = captureCpuCheckpoint(cpu); runGuestToHalt(cpu, WORLD_BOOT_CYCLE_LIMIT);
	const guest = new SuspendedGuestSession(runtime), tree = new ActorRuntimeTree(), details = new ActorDetails(sources, guest);
	const world = runtimeWorld(sources, guest, -1)!;
	const objects = valuePayload(guest.readStringMember(world, '_objects'));
	const actorHashId = guest.identityScalar(nativeHeapReference(cpu).gc.tables.getInteger(objects, 1), ValueTag.Table), otherHashId = guest.identityScalar(nativeHeapReference(cpu).gc.tables.getInteger(objects, 2), ValueTag.Table);
	const update = (hashId = actorHashId) => tree.update(sources, guest, -1, findRuntimeActor(sources, guest, -1, hashId));
	update();
	const target = captureActorTarget(-1, guest.identityScalar(world, ValueTag.Table), tree.roots, tree.roots[0]);
	const invalidate = (reason: GuestInvalidationReason = 'execution') => { tree.release(); guest.invalidate(reason); details.invalidate(reason); };
	const execute = (name: string) => {
		const index = operations.indexOf(name); assert.notEqual(index, -1);
		invalidate(); cpu.memory.writeMappedWord(command.address, index + 1);
		cpu.clearHaltUntilIrq(); runGuestToHalt(cpu, WORLD_BOOT_CYCLE_LIMIT);
		assert.equal(cpu.memory.readMappedWord(command.address), 0); update();
	};
	return { cpu, runtime, sources, guest, tree, details, target, update, invalidate, execute, beforeBirth, actorHashId, otherHashId };
}

/** Detached document evidence excludes live UI disclosure commands, not the values they expose. */
function capturePropertyDocument(items: readonly RuntimeInspectionProperty[]) {
	return structuredClone(items.map(({ expansion, ...item }) => ({ ...item, expanded: expansion?.expanded })));
}

test('actor inspection shares one retained property sink across every runtime node kind', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	const kinds = new Set<ActorNode['kind']>();
	const visit = (nodes: readonly ActorNode[]) => {
		for (const node of nodes) {
			kinds.add(node.kind);
			const properties = new BehaviorRuntimeProperties(f.sources, f.guest);
			properties.begin();
			const document = inspectActorNode(f.sources, f.guest, node, properties), rows = document.slice();
			assert.deepEqual(document, inspectActorNode(f.sources, f.guest, node));
			properties.begin();
			assert.strictEqual(inspectActorNode(f.sources, f.guest, node, properties), document);
			assert.equal(properties.changed, false);
			assert.ok(document.every((row, index) => row === rows[index]));
			visit(node.children);
		}
	};
	visit(f.tree.roots);
	assert.deepEqual([...kinds].sort(), ['actor', 'component', 'effect', 'machine', 'state', 'timeline', 'tree']);
});

test('actor details reads only dirty suspensions and retains warmed property rows and formatting', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	const document = f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false)!;
	const data = document.find(item => item.label === 'Data')!;
	assert.match(data.value, /^Table #/);
	data.expansion!.setExpanded(true);
	assert.strictEqual(f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false), document);
	const rows = document.slice();
	let formatted = 0, reads = 0;
	const format = f.guest.formatStoredEntries.bind(f.guest), read = f.guest.readStringMember.bind(f.guest);
	t.mock.method(f.guest, 'formatStoredEntries', (value: Parameters<typeof format>[0]) => { formatted++; return format(value); });
	t.mock.method(f.guest, 'readStringMember', (...args: Parameters<typeof read>) => { reads++; return read(...args); });
	for (let frame = 0; frame < 1000; frame++) assert.equal(f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false), undefined);
	assert.equal(reads, 0);
	const before = [nativeHeapReference(f.cpu).luaHeap.usedBytes(), f.runtime.machine.scheduler.currentNowCycles()];
	for (let frame = 0; frame < 1000; frame++) {
		f.invalidate(); f.update();
		assert.equal(f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false), undefined);
	}
	assert.equal(formatted, 0);
	assert.ok(reads > 1000);
	assert.ok(document.every((row, index) => row === rows[index]));
	assert.deepEqual([nativeHeapReference(f.cpu).luaHeap.usedBytes(), f.runtime.machine.scheduler.currentNowCycles()], before);
	const previous = document.map(row => row.value);
	f.execute('change_data');
	assert.strictEqual(f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false), document);
	assert.equal(document.filter((row, index) => row.value !== previous[index]).length, 1);
	assert.equal(document.find(item => item.label === 'answer')!.value, '43');
	assert.equal(formatted, 0, 'expanded tables inspect child values, never serialize a display object graph');
});

test('locked Details owns an independent typed subject while tree navigation and playback continue', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	f.details.followSelection(-1, f.target.worldHashId, f.actorHashId, f.target.path, f.tree);
	f.details.refreshSubject(f.tree, -1, f.target.worldHashId, false);
	const subject = f.details.subject!, path = f.details.subjectPath;
	assert.equal(f.details.available, true);
	assert.match(path, /SYSTEM \/ 1$/);
	assert.equal(f.details.items.find(item => item.identity?.field === 'health')!.value, '0');
	f.details.setLocked(true);
	f.update(f.otherHashId);
	const other = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, f.tree.roots[0]);
	f.details.followSelection(-1, f.target.worldHashId, f.otherHashId, other.path, f.tree);
	f.details.refreshSubject(f.tree, -1, f.target.worldHashId, false);
	assert.equal(f.details.subject, subject);
	assert.equal(f.details.subjectPath, path);
	assert.equal(f.details.items.find(item => item.identity?.field === 'health')!.value, '0');
	f.execute('advance_gameplay_state'); f.update(f.otherHashId);
	f.details.refreshSubject(f.tree, -1, f.target.worldHashId, false);
	assert.equal(f.details.items.find(item => item.identity?.field === 'health')!.value, '1', 'locking fixes identity, not values or inspected time');
	assert.equal(f.tree.roots[0].hashId, f.otherHashId);
	f.details.setLocked(false);
	f.details.followSelection(-1, f.target.worldHashId, f.otherHashId, other.path, f.tree);
	assert.equal(f.details.subject!.actorHashId, f.otherHashId, 'unlock follows the current explicit selection immediately');
	f.details.refreshSubject(f.tree, -1, f.target.worldHashId, false);
	assert.equal(f.details.items.find(item => item.identity?.field === 'health')!.value, '23');
	f.details.followSelection(-1, f.target.worldHashId, f.otherHashId, undefined, f.tree);
	f.details.refreshSubject(f.tree, -1, f.target.worldHashId, false);
	assert.equal(f.details.subject, undefined);
	assert.equal(f.details.title, 'DETAILS — SELECT AN INSTANCE');
});

test('historical subject absence retains the path, but hidden live-branch admission retires discarded identities', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	f.details.followSelection(-1, f.target.worldHashId, f.actorHashId, f.target.path, f.tree);
	f.details.refreshSubject(f.tree, -1, f.target.worldHashId, false); f.details.setLocked(true);
	const live = captureCpuCheckpoint(f.cpu), path = f.details.subjectPath, subject = f.details.subject;
	f.execute('remove_actor');
	f.details.refreshSubject(f.tree, -1, f.target.worldHashId, true);
	assert.equal(f.details.available, false); assert.equal(f.details.retired, false);
	assert.equal(f.details.subjectPath, path); assert.match(f.details.title, /UNAVAILABLE$/);
	f.invalidate('history-restored'); restoreCpuCheckpoint(f.cpu, live); f.update();
	f.details.refreshSubject(f.tree, -1, f.target.worldHashId, true);
	assert.equal(f.details.subject, subject); assert.equal(f.details.available, true);
	f.invalidate('history-restored'); restoreCpuCheckpoint(f.cpu, f.beforeBirth); f.update();
	// This is the hidden identity-lifetime hook, without a property refresh.
	f.details.resumeHistory(f.tree, -1, undefined);
	assert.equal(f.details.retired, true); assert.equal(f.details.available, false);
	const title = f.details.title;
	runGuestToHalt(f.cpu, WORLD_BOOT_CYCLE_LIMIT); f.update();
	assert.equal(f.tree.roots[0].hashId, f.actorHashId, 'the new live branch actually reuses the old allocation identity');
	f.details.refreshSubject(f.tree, -1, f.target.worldHashId, false);
	assert.equal(f.details.retired, true); assert.equal(f.details.available, false); assert.equal(f.details.title, title);
	f.details.setLocked(false);
	const current = captureActorTarget(-1, f.guest.identityScalar(runtimeWorld(f.sources, f.guest, -1)!, ValueTag.Table), f.tree.roots, f.tree.roots[0]);
	f.details.followSelection(-1, current.worldHashId, f.actorHashId, current.path, f.tree);
	f.details.refreshSubject(f.tree, -1, current.worldHashId, false);
	assert.equal(f.details.retired, false); assert.equal(f.details.available, true, 'explicit unlock admits the now-selected new instance');
});

test('locked subject and cross-actor watches share resolved trees and warmed checks do no runtime enumeration', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	f.details.followSelection(-1, f.target.worldHashId, f.actorHashId, f.target.path, f.tree);
	f.details.refreshSubject(f.tree, -1, f.target.worldHashId, false);
	const property = f.details.items.find(item => item.identity?.field === 'health')!;
	f.details.watches.add(f.target, f.details.subjectPath, property);
	f.details.setLocked(true); f.update(f.otherHashId);
	const update = ActorRuntimeTree.prototype.update;
	const enumerations = t.mock.method(ActorRuntimeTree.prototype, 'update', function(this: ActorRuntimeTree, ...args: Parameters<typeof update>) {
		return update.apply(this, args);
	});
	f.details.refreshSubject(f.tree, -1, f.target.worldHashId, false);
	assert.equal(enumerations.mock.callCount(), 1, 'the locked subject tree is resolved once and reused by its pins');
	const subject = f.details.subject, title = f.details.title, items = f.details.items.slice();
	const reads = t.mock.method(f.guest, 'readStringMember'), formatting = t.mock.method(f.guest, 'formatStoredEntries');
	const before = [nativeHeapReference(f.cpu).luaHeap.usedBytes(), f.runtime.machine.scheduler.currentNowCycles()];
	for (let frame = 0; frame < 1000; frame++) {
		f.details.followSelection(-1, f.target.worldHashId, f.otherHashId, undefined, f.tree);
		assert.equal(f.details.refreshSubject(f.tree, -1, f.target.worldHashId, false), undefined);
	}
	assert.equal(f.details.subject, subject); assert.equal(f.details.title, title);
	assert.ok(items.every((item, index) => f.details.items[index] === item));
	assert.equal(enumerations.mock.callCount(), 1); assert.equal(reads.mock.callCount(), 0); assert.equal(formatting.mock.callCount(), 0);
	assert.deepEqual([nativeHeapReference(f.cpu).luaHeap.usedBytes(), f.runtime.machine.scheduler.currentNowCycles()], before);
});

test('explicit selection changes refresh details without execution and mutable members remain authoritative', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	const document = f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false)!;
	const component = f.tree.roots[0].children.find(node => node.name === 'ordinary')!;
	const target = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, component);
	assert.strictEqual(f.details.refresh(component, target.path, f.tree, -1, f.target.worldHashId, false), document);
	assert.deepEqual(capturePropertyDocument(document), capturePropertyDocument(inspectActorNode(f.sources, f.guest, component,
		new BehaviorRuntimeProperties(f.sources, f.guest, undefined, 'summary'))));
	const length = document.length;
	f.execute('grow_component');
	assert.strictEqual(f.details.refresh(resolveActorPath(f.tree.roots, target.path), target.path, f.tree, -1, f.target.worldHashId, false), document);
	assert.equal(document.length, length + 1);
	assert.deepEqual(capturePropertyDocument(document), capturePropertyDocument(inspectActorNode(f.sources, f.guest, resolveActorPath(f.tree.roots, target.path)!,
		new BehaviorRuntimeProperties(f.sources, f.guest, undefined, 'summary'))));
});

test('details clears missing typed membership instead of borrowing an alias and reacquires history values', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	const state = f.tree.roots[0].children[0].children[0].children.find(node => node.key === valueInteger(1))!;
	const target = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, state);
	const document = f.details.refresh(state, target.path, f.tree, -1, f.target.worldHashId, false)!, before = capturePropertyDocument(document), alive = captureCpuCheckpoint(f.cpu);
	const originalObject = valuePayload(state.value!);
	f.execute('remove_numeric');
	assert.equal(resolveActorPath(f.tree.roots, target.path), undefined);
	assert.strictEqual(f.details.refresh(undefined, target.path, f.tree, -1, f.target.worldHashId, false), document);
	assert.ok(document.every(property => property.warning));
	assert.ok(document.every(property => property.valueChanged === false));
	assert.equal(f.details.refresh(undefined, target.path, f.tree, -1, f.target.worldHashId, false), undefined);
	f.invalidate('history-restored'); restoreCpuCheckpoint(f.cpu, alive); f.update();
	const restored = resolveActorPath(f.tree.roots, target.path)!;
	assert.equal(valuePayload(restored.value!), originalObject);
	assert.strictEqual(f.details.refresh(restored, target.path, f.tree, -1, f.target.worldHashId, false), document);
	assert.deepEqual(capturePropertyDocument(document), before);
	f.invalidate('heap-replaced');
	assert.strictEqual(f.details.refresh(undefined, undefined, f.tree, -1, f.target.worldHashId, false), document);
	assert.ok(document.every(property => property.source === undefined));
	assert.equal(f.details.refresh(undefined, undefined, f.tree, -1, f.target.worldHashId, false), undefined);
});

test('history and heap replacement invalidate warmed value presentations even when raw identities match', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	let formatted = 0;
	const format = f.guest.formatValue.bind(f.guest);
	t.mock.method(f.guest, 'formatValue', (value: Parameters<typeof format>[0]) => { formatted++; return format(value); });
	f.details.invalidate();
	assert.equal(f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false), undefined);
	assert.equal(formatted, 0);
	f.details.invalidate('history-restored');
	assert.equal(f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false), undefined);
	const scalarCount = f.details.items.filter(item => item.expansion === undefined).length;
	assert.equal(formatted, scalarCount);
	f.details.invalidate('heap-replaced');
	assert.equal(f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false), undefined);
	assert.equal(formatted, 2 * scalarCount);
});

test('details marks changed displayed values across completed observations and rewind, not repaint or reselection', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	const document = f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false)!;
	const health = document.find(item => item.identity?.field === 'health')!, shield = document.find(item => item.identity?.field === 'shield')!;
	assert.ok(document.every(item => item.valueChanged === false));
	const initial = captureCpuCheckpoint(f.cpu);
	f.execute('advance_gameplay_state');
	const samePath = structuredClone(f.target.path);
	f.details.refresh(f.tree.roots[0], samePath, f.tree, -1, f.target.worldHashId, false);
	assert.equal(health.value, '1'); assert.equal(health.valueChanged, true); assert.equal(shield.valueChanged, false);
	assert.equal(f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false), undefined);
	assert.equal(health.valueChanged, true, 'a recreated equal navigation path does not clear the observation');
	f.invalidate('history-restored'); restoreCpuCheckpoint(f.cpu, initial); f.update();
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, true);
	assert.equal(health.value, '0'); assert.equal(health.valueChanged, true);
	f.invalidate(); f.update();
	assert.strictEqual(f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false), document);
	assert.equal(health.valueChanged, false, 'an unchanged observation publishes removal of the marker');
	f.execute('advance_gameplay_state');
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(health.valueChanged, true);
	f.update(f.otherHashId);
	const other = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, f.tree.roots[0]);
	f.details.refresh(f.tree.roots[0], other.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(health.value, '23'); assert.ok(document.every(item => item.valueChanged === false));
	f.execute('advance_gameplay_state'); f.update(f.otherHashId);
	f.details.refresh(f.tree.roots[0], other.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(health.valueChanged, true);
	f.invalidate('heap-replaced'); f.update(f.otherHashId);
	f.details.refresh(f.tree.roots[0], other.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(health.valueChanged, false, 'even matching replacement-heap IDs begin a new baseline');
});

test('details change comparison belongs to the full domain and world binding', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	f.execute('advance_gameplay_state');
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, 0, f.target.worldHashId, false);
	assert.ok(f.details.items.every(item => item.valueChanged === false));
	f.execute('advance_gameplay_state');
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, 0, f.target.worldHashId + 1, false);
	assert.ok(f.details.items.every(item => item.valueChanged === false));
});

test('pins own their change baseline across selection, membership edits and history observations', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	const pin = f.details.watches.add(f.target, 'actor', f.details.items.find(item => item.identity?.field === 'health')!);
	const initial = captureCpuCheckpoint(f.cpu);
	f.execute('advance_gameplay_state');
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.item.valueChanged, true);
	const extra = f.details.watches.add(f.target, 'actor', f.details.items.find(item => item.watch === undefined && item.identity?.field === 'energy')!);
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.item.valueChanged, true); assert.equal(extra.item.valueChanged, false, 'new pins start neutral');
	f.details.watches.remove(extra);
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.item.valueChanged, true, 'pin membership edits are not runtime observations');
	f.update(f.otherHashId);
	const other = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, f.tree.roots[0]);
	f.details.refresh(f.tree.roots[0], other.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.item.valueChanged, true);
	f.invalidate('history-restored'); restoreCpuCheckpoint(f.cpu, initial); f.update(f.otherHashId);
	f.details.refresh(f.tree.roots[0], other.path, f.tree, -1, f.target.worldHashId, true);
	assert.equal(pin.item.value, '0'); assert.equal(pin.item.valueChanged, true);
	f.invalidate(); f.update(f.otherHashId);
	f.details.refresh(f.tree.roots[0], other.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.item.valueChanged, false);
});

test('pins retain independent row identities and filter a shared projection of another selected node', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	const health = f.details.items.find(item => item.identity?.field === 'health')!, energy = f.details.items.find(item => item.identity?.field === 'energy')!;
	const healthPin = f.details.watches.add(f.target, 'actor', health), energyPin = f.details.watches.add(f.target, 'actor', energy);
	assert.notStrictEqual(healthPin.item, health);
	assert.equal(actorDetailsPropertiesEqual(healthPin.item, health), false);
	assert.equal(actorDetailsPropertyMatchesSelection(healthPin.item, captureActorDetailsSelection(healthPin.item)), true);
	assert.equal(actorDetailsPropertyMatchesSelection(health, captureActorDetailsSelection(healthPin.item)), false);
	assert.strictEqual(f.details.watches.find(f.target, health.identity!), healthPin);
	const component = f.tree.roots[0].children.find(node => node.name === 'ordinary')!;
	const componentTarget = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, component);
	const actorData = f.guest.readStringMember(f.tree.roots[0].value, 'data');
	let unpinnedFormats = 0;
	const format = f.guest.formatStoredEntries.bind(f.guest);
	t.mock.method(f.guest, 'formatStoredEntries', (value: Parameters<typeof format>[0]) => {
		if (value === actorData) unpinnedFormats++;
		return format(value);
	});
	f.details.refresh(component, componentTarget.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(unpinnedFormats, 0, 'a watched node does not format its unpinned data table');
	assert.deepEqual(f.details.items.slice(0, 2), [healthPin.item, energyPin.item]);
	const visit = t.mock.method(f.guest, 'visitTableEntries');
	f.execute('advance_gameplay_state');
	f.details.refresh(resolveActorPath(f.tree.roots, componentTarget.path), componentTarget.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(healthPin.item.value, '1'); assert.equal(energyPin.item.value, '2');
	assert.equal(visit.mock.calls.filter(call => call.arguments[0] === f.tree.roots[0].value).length, 1,
		'two same-node pins share one stored-field projection');
	f.details.watches.remove(healthPin);
	f.details.refresh(resolveActorPath(f.tree.roots, componentTarget.path), componentTarget.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(f.details.watches.find(f.target, health.identity!), undefined);
	assert.strictEqual(f.details.items[0], energyPin.item);
});

test('watch readback is idle while dirty but unrefreshed, clean reads do no work, and warmed reads do not execute the guest', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	f.details.watches.add(f.target, 'actor', f.details.items.find(item => item.identity?.field === 'health')!);
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	let reads = 0, formats = 0;
	const read = f.guest.readStringMember.bind(f.guest), format = f.guest.formatStoredEntries.bind(f.guest);
	t.mock.method(f.guest, 'readStringMember', (...args: Parameters<typeof read>) => { reads++; return read(...args); });
	t.mock.method(f.guest, 'formatStoredEntries', (value: Parameters<typeof format>[0]) => { formats++; return format(value); });
	const before = [nativeHeapReference(f.cpu).luaHeap.usedBytes(), f.runtime.machine.scheduler.currentNowCycles()];
	for (let frame = 0; frame < 1000; frame++) assert.equal(f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false), undefined);
	assert.equal(reads, 0); assert.equal(formats, 0);
	f.invalidate();
	assert.equal(reads, 0, 'invalidation does not enumerate or format a hidden document');
	for (let frame = 0; frame < 100; frame++) {
		f.update();
		assert.equal(f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false), undefined);
		f.invalidate();
	}
	assert.ok(reads > 0); assert.equal(formats, 0);
	assert.deepEqual([nativeHeapReference(f.cpu).luaHeap.usedBytes(), f.runtime.machine.scheduler.currentNowCycles()], before);
});

test('cross-actor pins keep their actor membership and reconcile one tree per watched actor, not per pin', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	const healthPin = f.details.watches.add(f.target, 'actor', f.details.items.find(item => item.identity?.field === 'health')!);
	const energyPin = f.details.watches.add(f.target, 'actor', f.details.items.find(item => item.identity?.field === 'energy')!);
	f.update(f.otherHashId);
	const otherTarget = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, f.tree.roots[0]);
	f.details.refresh(f.tree.roots[0], otherTarget.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(healthPin.item.value, '0'); assert.equal(energyPin.item.value, '0');
	assert.equal(f.details.items.find(item => item.watch === undefined && item.identity?.field === 'health')!.value, '20');
	f.execute('advance_gameplay_state'); f.update(f.otherHashId);
	const update = ActorRuntimeTree.prototype.update;
	let watchedUpdates = 0;
	t.mock.method(ActorRuntimeTree.prototype, 'update', function (this: ActorRuntimeTree, ...args: Parameters<typeof update>) {
		if (args[3] !== undefined && f.guest.identityScalar(args[3], ValueTag.Table) === f.actorHashId) watchedUpdates++;
		return update.apply(this, args);
	});
	f.details.refresh(f.tree.roots[0], otherTarget.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(watchedUpdates, 1);
	assert.equal(healthPin.item.value, '1'); assert.equal(energyPin.item.value, '2');
	assert.equal(f.details.items.find(item => item.watch === undefined && item.identity?.field === 'health')!.value, '23');
	assert.equal(f.details.refresh(f.tree.roots[0], otherTarget.path, f.tree, -1, f.target.worldHashId, false), undefined);
	assert.equal(watchedUpdates, 1);
});

test('cross-actor pinned tables reread mutable entries and format only after their contents change', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	const pin = f.details.watches.add(f.target, 'actor', f.details.items.find(item => item.label === 'Data')!);
	f.update(f.otherHashId);
	const otherTarget = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, f.tree.roots[0]);
	f.details.refresh(f.tree.roots[0], otherTarget.path, f.tree, -1, f.target.worldHashId, false);
	const original = pin.item.value;
	let formats = 0;
	const format = f.guest.previewValue.bind(f.guest);
	t.mock.method(f.guest, 'previewValue', (...args: Parameters<typeof format>) => { formats++; return format(...args); });
	f.invalidate(); f.update(f.otherHashId);
	assert.equal(f.details.refresh(f.tree.roots[0], otherTarget.path, f.tree, -1, f.target.worldHashId, false), undefined);
	assert.equal(formats, 0);
	f.execute('change_data'); f.update(f.otherHashId);
	f.details.refresh(f.tree.roots[0], otherTarget.path, f.tree, -1, f.target.worldHashId, false);
	assert.notEqual(pin.item.value, original);
	assert.equal(formats, 1);
	const actor = findRuntimeActor(f.sources, f.guest, -1, f.actorHashId)!;
	assert.equal(pin.item.value, format(f.guest.readStringMember(actor, 'data'), 1, 8));
});

test('pinned property identities distinguish numeric and string keys with identical display labels', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	const component = f.tree.roots[0].children.find(node => node.name === 'ordinary')!;
	const target = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, component);
	f.details.refresh(component, target.path, f.tree, -1, f.target.worldHashId, false);
	const numeric = f.details.items.find(item => item.value === 'numeric')!, string = f.details.items.find(item => item.value === 'string')!;
	assert.equal(numeric.label, string.label);
	assert.equal(runtimePropertyIdentitiesEqual(numeric.identity!, string.identity!), false);
	assert.equal(actorDetailsPropertiesEqual(numeric, string), false);
	const numericPin = f.details.watches.add(target, 'ordinary', numeric), stringPin = f.details.watches.add(target, 'ordinary', string);
	f.execute('change_keys');
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(numericPin.item.value, 'numeric changed'); assert.equal(stringPin.item.value, 'string changed');
	assert.equal(numericPin.item.valueChanged, true); assert.equal(stringPin.item.valueChanged, true);
	f.execute('remove_numeric_field');
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(numericPin.available, false); assert.equal(numericPin.item.source, undefined);
	assert.equal(numericPin.item.valueChanged, false);
	assert.equal(stringPin.available, true); assert.equal(stringPin.item.value, 'string changed');
});

test('typed node pins survive history absence and recover without borrowing a same-table alias', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	const state = f.tree.roots[0].children[0].children[0].children.find(node => node.key === valueInteger(1))!;
	const target = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, state);
	f.details.refresh(state, target.path, f.tree, -1, f.target.worldHashId, false);
	const pin = f.details.watches.add(target, 'state', f.details.items.find(item => item.label === 'INSTANCE DATA')!);
	f.details.refresh(state, target.path, f.tree, -1, f.target.worldHashId, false);
	const original = pin.item.value, alive = captureCpuCheckpoint(f.cpu);
	f.execute('remove_numeric'); const missing = captureCpuCheckpoint(f.cpu);
	f.invalidate('history-restored'); restoreCpuCheckpoint(f.cpu, missing); f.update();
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, true);
	assert.equal(pin.available, false); assert.equal(pin.retired, false);
	assert.equal(pin.item.valueChanged, false);
	assert.ok(f.tree.roots[0].children[0].children[0].children.some(node => node.hashId === target.path[target.path.length - 1].hashId));
	f.invalidate('history-restored'); restoreCpuCheckpoint(f.cpu, alive); f.update();
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, true);
	assert.equal(pin.available, true); assert.equal(pin.item.value, original);
	assert.equal(pin.item.valueChanged, false, 'an unavailable pin recovers with a new baseline');
});

test('live actor removal retires its watches and later invalidations do not read retired memberships', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	const pin = f.details.watches.add(f.target, 'actor', f.details.items.find(item => item.identity?.field === 'health')!);
	f.execute('remove_actor');
	f.details.refresh(undefined, f.target.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.retired, true); assert.equal(pin.available, false);
	let reads = 0;
	const read = f.guest.readStringMember.bind(f.guest);
	t.mock.method(f.guest, 'readStringMember', (...args: Parameters<typeof read>) => { reads++; return read(...args); });
	for (let frame = 0; frame < 100; frame++) {
		f.invalidate();
		assert.equal(f.details.refresh(undefined, f.target.path, f.tree, -1, f.target.worldHashId, false), undefined);
	}
	assert.equal(reads, 0);
});

test('live branch admission retires an absent actor before discarded-future allocation ids are reused', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	const pin = f.details.watches.add(f.target, 'actor', f.details.items.find(item => item.identity?.field === 'health')!);
	f.invalidate('history-restored'); restoreCpuCheckpoint(f.cpu, f.beforeBirth); f.update();
	f.details.refresh(undefined, f.target.path, f.tree, -1, f.target.worldHashId, true);
	assert.equal(pin.available, false); assert.equal(pin.retired, false);
	f.details.watches.resumeHistory(f.tree, -1);
	assert.equal(pin.retired, true);
	f.invalidate(); runGuestToHalt(f.cpu, WORLD_BOOT_CYCLE_LIMIT); f.update();
	assert.equal(f.tree.roots[0].hashId, f.target.actorHashId);
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.available, false);
	assert.equal(f.details.watches.find(f.target, pin.property), undefined);
});

test('live branch admission also retires absent dynamic property memberships on a surviving node', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	const beforeField = captureCpuCheckpoint(f.cpu);
	f.execute('add_future_field');
	const component = f.tree.roots[0].children.find(node => node.name === 'ordinary')!;
	const target = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, component);
	f.details.refresh(component, target.path, f.tree, -1, f.target.worldHashId, false);
	const pin = f.details.watches.add(target, 'ordinary', f.details.items.find(item => item.value === '91')!);
	f.invalidate('history-restored'); restoreCpuCheckpoint(f.cpu, beforeField); f.update();
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, true);
	assert.equal(pin.available, false); assert.equal(pin.retired, false);
	f.details.watches.resumeHistory(f.tree, -1);
	assert.equal(pin.retired, true);
	f.execute('add_future_field');
	const restored = resolveActorPath(f.tree.roots, target.path)!;
	f.details.refresh(restored, target.path, f.tree, -1, f.target.worldHashId, false);
	const reused = f.details.items.find(item => item.watch === undefined && item.value === '91')!;
	assert.equal(runtimePropertyIdentitiesEqual(reused.identity!, pin.property), true, 'the guest reused the discarded-future string id');
	assert.equal(pin.available, false);
	const repinned = f.details.watches.add(target, 'ordinary', reused);
	f.details.watches.remove(pin);
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	assert.strictEqual(f.details.watches.find(target, reused.identity!), repinned);
	assert.equal(repinned.available, true); assert.equal(repinned.item.value, '91');
});

test('heap replacement retires pins, clears loaded source actions, and keeps each watch independently removable', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	const component = f.tree.roots[0].children.find(node => node.name === 'ordinary')!;
	const target = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, component);
	f.details.refresh(component, target.path, f.tree, -1, f.target.worldHashId, false);
	const pin = f.details.watches.add(target, 'ordinary', f.details.items.find(item => item.label === 'callback')!);
	assert.ok(pin.item.source !== undefined);
	f.invalidate('heap-replaced'); f.tree.dispose();
	f.details.refresh(undefined, undefined, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.retired, true); assert.equal(pin.available, false); assert.equal(pin.item.source, undefined);
	assert.strictEqual(f.details.items[0], pin.item);
	f.details.watches.remove(pin);
	f.details.refresh(undefined, undefined, f.tree, -1, f.target.worldHashId, false);
	assert.equal(f.details.items.some(item => item.watch !== undefined), false);
});

test('pinned callbacks reuse current loaded source mappings and clear them when their value stops being a closure', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	const component = f.tree.roots[0].children.find(node => node.name === 'ordinary')!;
	const target = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, component);
	f.details.refresh(component, target.path, f.tree, -1, f.target.worldHashId, false);
	const pin = f.details.watches.add(target, 'ordinary', f.details.items.find(item => item.label === 'callback')!);
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	const source = pin.item.source;
	assert.ok(source !== undefined); assert.equal(source.resource.contextId, TEST_SYSTEM_CONTEXT_ID);
	for (let frame = 0; frame < 100; frame++) {
		f.invalidate(); f.update(); f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
		assert.strictEqual(pin.item.source, source);
	}
	f.execute('replace_callback');
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.available, true); assert.equal(pin.item.source, undefined); assert.equal(pin.item.value, '99');
});

test('watch labels update independently of a stable indexed runtime property identity', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	const state = f.tree.roots[0].children[0].children[0].children.find(node => node.key === valueInteger(1))!;
	const target = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, state);
	f.details.refresh(state, target.path, f.tree, -1, f.target.worldHashId, false);
	const property = f.details.items.find(item => item.identity?.section === 'input')!;
	assert.equal(property.identity!.key!.tag, ValueTag.Integer, 'input-slot identity is a guest Integer, not a raw host counter');
	assert.equal(property.identity!.key!.scalar, 1);
	const pin = f.details.watches.add(target, 'state', property), label = pin.item.label, value = pin.item.value;
	f.execute('change_input_pattern');
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	assert.notEqual(pin.item.label, label); assert.equal(pin.item.value, value);
	assert.equal(pin.item.valueChanged, false, 'a label change is not a displayed-value change');
	assert.strictEqual(f.details.watches.find(target, property.identity!), pin);
});

test('blackboard pins follow real semantic rebinds, not the previous value slot or loaded default', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	f.execute('bind_health_speed');
	const node = f.tree.roots[0].children.find(node => node.kind === 'tree')!;
	const target = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, node);
	f.details.refresh(node, target.path, f.tree, -1, f.target.worldHashId, false);
	const healthIdentity = { section: 'blackboard', field: '', key: f.guest.identity(valueString(nativeHeapReference(f.cpu).stringPool.intern('health'))) };
	const unsetIdentity = { section: 'blackboard', field: '', key: f.guest.identity(valueString(nativeHeapReference(f.cpu).stringPool.intern('unset'))) };
	const health = f.details.items.find(item => item.watchIdentity !== undefined && runtimePropertyIdentitiesEqual(item.watchIdentity, healthIdentity))!;
	const unset = f.details.items.find(item => item.watchIdentity !== undefined && runtimePropertyIdentitiesEqual(item.watchIdentity, unsetIdentity))!;
	const pin = f.details.watches.add(target, 'tree', health), nilPin = f.details.watches.add(target, 'tree', unset);
	const initial = captureCpuCheckpoint(f.cpu);
	f.execute('reorder_blackboard_keys');
	f.details.refresh(resolveActorPath(f.tree.roots, target.path), target.path, f.tree, -1, f.target.worldHashId, false);
	assert.strictEqual(f.details.items.find(item => item.watchIdentity !== undefined && runtimePropertyIdentitiesEqual(item.watchIdentity, healthIdentity)), health);
	assert.ok(runtimePropertyIdentitiesEqual(pin.property, healthIdentity)); assert.equal(pin.item.value, '100');
	assert.equal(pin.item.valueChanged, false); assert.equal(pin.available, true);
	assert.equal(nilPin.item.value, 'nil'); assert.equal(nilPin.available, true);
	assert.ok(runtimePropertyIdentitiesEqual(nilPin.property, unsetIdentity));
	f.execute('remove_health');
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.available, false); assert.equal(pin.retired, false);
	assert.ok(runtimePropertyIdentitiesEqual(pin.property, healthIdentity));
	f.execute('readd_health');
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.item.value, '300'); assert.equal(pin.available, true);
	assert.equal(pin.item.valueChanged, false, 'returning availability starts a neutral baseline');
	f.invalidate('history-restored'); restoreCpuCheckpoint(f.cpu, initial); f.update();
	f.details.refresh(resolveActorPath(f.tree.roots, target.path), target.path, f.tree, -1, f.target.worldHashId, true);
	assert.equal(pin.item.value, '100'); assert.ok(runtimePropertyIdentitiesEqual(pin.property, healthIdentity));
	assert.equal(nilPin.item.value, 'nil'); assert.equal(nilPin.available, true);
});

test('duplicate blackboard occurrences stay distinct while only the owner-resolved key admits a pin', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	f.execute('duplicate_blackboard_slots');
	const node = f.tree.roots[0].children.find(node => node.kind === 'tree')!;
	const target = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, node);
	f.details.refresh(node, target.path, f.tree, -1, f.target.worldHashId, false);
	const answerIdentity = { section: 'blackboard', field: '', key: f.guest.identity(valueString(nativeHeapReference(f.cpu).stringPool.intern('answer'))) };
	const slots = f.details.items.filter(item => item.identity?.section === 'blackboard-slot'
		|| item.watchIdentity !== undefined && runtimePropertyIdentitiesEqual(item.watchIdentity, answerIdentity));
	assert.equal(slots.length, 2); assert.deepEqual(slots.map(item => item.value), ['42', '43']);
	assert.equal(runtimePropertyIdentitiesEqual(slots[0].identity!, slots[1].identity!), false);
	assert.equal(actorDetailsPropertiesEqual(slots[0], slots[1]), false);
	assert.equal(actorDetailsPropertyMatchesSelection(slots[1], captureActorDetailsSelection(slots[0])), false);
	assert.equal(slots[0].watchIdentity, undefined); assert.strictEqual(slots[1].watchIdentity, slots[1].identity);
	const pin = f.details.watches.add(target, 'tree', slots[1]);
	f.execute('reorder_duplicate_keys');
	f.details.refresh(resolveActorPath(f.tree.roots, target.path), target.path, f.tree, -1, f.target.worldHashId, false);
	const rebound = f.details.items.filter(item => item.identity?.section === 'blackboard-slot'
		|| item.watchIdentity !== undefined && runtimePropertyIdentitiesEqual(item.watchIdentity, answerIdentity));
	assert.equal(rebound.length, 2); assert.deepEqual(rebound.map(item => item.value), ['43', '43']);
	assert.strictEqual(rebound[1], slots[1]);
	assert.equal(rebound[0].watchIdentity, undefined);
	assert.equal(pin.item.value, '43'); assert.equal(pin.item.valueChanged, false);
	assert.ok(runtimePropertyIdentitiesEqual(pin.property, answerIdentity));
	f.invalidate(); f.update();
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.item.value, '43'); assert.equal(pin.available, true);
	assert.ok(runtimePropertyIdentitiesEqual(pin.property, answerIdentity), 'filtered watches use the same owner mapping as selected Details');
	f.details.watches.remove(pin);
	assert.equal(f.details.watches.find(target, slots[1].watchIdentity!), undefined);
});

test('surviving callback rows retain loaded source caches when an earlier component field disappears', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	const component = f.tree.roots[0].children.find(node => node.name === 'ordinary')!;
	const target = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, component);
	f.details.refresh(component, target.path, f.tree, -1, f.target.worldHashId, false);
	const callback = f.details.items.find(item => item.label === 'callback')!, source = callback.source;
	assert.ok(source !== undefined);
	const location = t.mock.method(f.guest, 'linkedFunctionLocation');
	f.execute('remove_numeric_field');
	f.details.refresh(resolveActorPath(f.tree.roots, target.path), target.path, f.tree, -1, f.target.worldHashId, false);
	assert.strictEqual(f.details.items.find(item => item.label === 'callback'), callback);
	assert.strictEqual(callback.source, source); assert.equal(callback.valueChanged, false);
	assert.equal(location.mock.callCount(), 0, 'a shifted surviving callback does not rebuild its loaded source mapping');
});

test('paused Details disclosures refresh without execution and hidden storage remains explicitly inspectable', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	const dataTable = f.guest.readStringMember(f.tree.roots[0].value!, 'data');
	const visits = t.mock.method(f.guest, 'visitTableEntries');
	const document = f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false)!;
	assert.equal(visits.mock.calls.filter(call => call.arguments[0] === dataTable).length, 0);
	const data = document.find(item => item.identity?.field === 'data')!;
	const before = [nativeHeapReference(f.cpu).luaHeap.usedBytes(), f.runtime.machine.scheduler.currentNowCycles()];
	data.expansion!.setExpanded(true);
	assert.strictEqual(f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false), document);
	assert.equal(document.find(item => item.label === 'answer')!.value, '42');
	assert.equal(visits.mock.calls.filter(call => call.arguments[0] === dataTable).length, 1);
	for (let n = 0; n < 1000; n++) assert.equal(f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false), undefined);
	assert.equal(visits.mock.calls.filter(call => call.arguments[0] === dataTable).length, 1); assert.deepEqual([nativeHeapReference(f.cpu).luaHeap.usedBytes(), f.runtime.machine.scheduler.currentNowCycles()], before);
	assert.equal(document.find(item => item.label === 'answer')!.watchIdentity, undefined, 'nested stored entries do not invent a logical pin target');
	const component = f.tree.roots[0].children.find(node => node.name === 'ordinary')!;
	const target = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, component);
	f.details.followSelection(-1, f.target.worldHashId, f.actorHashId, target.path, f.tree);
	f.details.refreshSubject(f.tree, -1, f.target.worldHashId, false);
	assert.equal(f.details.caption, 'Component: ordinary');
	assert.ok(!document.some(item => item.label === '_owner_component_index'));
	assert.equal(document.find(item => item.label === 'value')!.value, '7', 'actual public component fields remain available and watchable');
	const storage = document.find(item => item.label === 'Stored fields')!;
	assert.equal(storage.watchIdentity, undefined); storage.expansion!.setExpanded(true);
	f.details.refreshSubject(f.tree, -1, f.target.worldHashId, false);
	assert.equal(document.find(item => item.label === '_owner_component_index')!.value, '5');
	assert.ok(document.every(item => !item.value.includes('\n')), 'normal runtime fields and table references remain compact');
});

test('table pins observe every direct field even when compact text and history admission hide the changed field', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	f.execute('fill_data');
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	const pin = f.details.watches.add(f.target, 'actor', f.details.items.find(item => item.label === 'Data')!);
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	const preview = pin.item.value;
	assert.equal(pin.item.valueChanged, false);
	f.execute('change_data_tail');
	// Branch admission checks membership before the ordinary visible readback.
	f.details.watches.resumeHistory(f.tree, -1);
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.item.value, preview, 'the changed twelfth array entry is outside the compact preview');
	assert.equal(pin.item.valueChanged, true, 'comparison observes actual stored fields, not clipped display text');
	assert.equal(f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false), undefined);
	assert.equal(pin.item.valueChanged, true, 'repainting is not a new comparison baseline');
});

for (const kind of ['array', 'record'] as const) test(`selected actor managed ${kind} pins observe payloads beyond their preview across selection changes`, t => {
	const declarations = kind === 'array'
		? `local watched_data<const> = array<i32> { ${Array.from({ length: 12 }, (_, i) => i + 1).join(', ')} }`
		: `record watched_payload\n${Array.from({ length: 12 }, (_, i) => `f${i + 1}: i32`).join('\n')}\nend\n`
			+ `local watched_data<const> = watched_payload { ${Array.from({ length: 12 }, (_, i) => `f${i + 1} = ${i + 1}`).join(', ')} }`;
	const source = `${declarations}\n${WORLD}`
		.replace('data = { answer = 42, nested = { value = 7 } }', 'data = box(watched_data)')
		.replace('return world', `function change_managed_head() watched_data${kind === 'array' ? '[1]' : '.f1'} = 101 end\n`
			+ `function change_managed_tail() watched_data${kind === 'array' ? '[12]' : '.f12'} = 120 end\nreturn world`);
	const f = fixture(source, ['change_managed_head', 'change_managed_tail']);
	afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	const property = f.details.items.find(item => item.identity?.field === 'data')!;
	assert.equal(property.valueTag, kind === 'array' ? ValueTag.Array : ValueTag.Record);
	const pin = f.details.watches.add(f.target, 'actor', property);
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	const preview = pin.item.value;
	assert.notEqual(preview, property.value, 'selected Details summary is not the watch observation');
	assert.equal(pin.item.valueChanged, false);
	f.execute('change_managed_tail');
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.item.value, preview, 'the twelfth field is outside the compact preview');
	assert.equal(pin.item.valueChanged, true, 'the watch still observes the twelfth field');
	f.update(f.otherHashId);
	const other = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, f.tree.roots[0]);
	f.details.refresh(f.tree.roots[0], other.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.item.value, preview); assert.equal(pin.item.valueChanged, true);
	f.invalidate(); f.update(f.otherHashId);
	f.details.refresh(f.tree.roots[0], other.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.item.valueChanged, false, 'an unchanged completed observation establishes the next baseline');
	f.execute('change_managed_head'); f.update(f.otherHashId);
	f.details.refresh(f.tree.roots[0], other.path, f.tree, -1, f.target.worldHashId, false);
	assert.notEqual(pin.item.value, preview); assert.equal(pin.item.valueChanged, true);
	const observed = pin.item.value;
	f.update();
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.item.value, observed, 'returning to the watched actor retains the full watch observation');
});


test('table pin comparison follows restored string text even when the pool reuses an out-of-preview raw string id', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	f.execute('fill_data');
	const beforeAllocation = captureCpuCheckpoint(f.cpu);
	f.execute('set_data_tail_text');
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	const pin = f.details.watches.add(f.target, 'actor', f.details.items.find(item => item.label === 'Data')!);
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	const data = valuePayload(f.guest.readStringMember(f.tree.roots[0].value!, 'data'));
	const id = asStringId(nativeHeapReference(f.cpu).gc.tables.getInteger(data, 12)), identity = f.guest.identity(nativeHeapReference(f.cpu).gc.tables.getInteger(data, 12));
	const text = f.guest.formatValue(nativeHeapReference(f.cpu).gc.tables.getInteger(data, 12)), preview = pin.item.value;
	f.invalidate('history-restored'); restoreCpuCheckpoint(f.cpu, beforeAllocation); f.update();
	f.execute('advance_gameplay_state'); f.execute('set_data_tail_text');
	const restoredData = valuePayload(f.guest.readStringMember(f.tree.roots[0].value!, 'data'));
	assert.equal(asStringId(nativeHeapReference(f.cpu).gc.tables.getInteger(restoredData, 12)), id, 'the restored pool really reused the same raw string id');
	assert.equal(f.guest.matchesIdentity(nativeHeapReference(f.cpu).gc.tables.getInteger(restoredData, 12), identity), false, 'retained semantic identity never aliases recycled storage');
	assert.notEqual(f.guest.formatValue(nativeHeapReference(f.cpu).gc.tables.getInteger(restoredData, 12)), text);
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, true);
	assert.equal(pin.item.value, preview); assert.equal(pin.item.valueChanged, true);
});

test('internal component storage visibility cannot suppress an explicitly retained typed watch', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	const node = f.tree.roots[0].children.find(node => node.name === 'ordinary')!;
	const target = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, node);
	const key = valueString(nativeHeapReference(f.cpu).stringPool.find('_owner_component_index')!), identity = f.guest.identity(key);
	const properties = new BehaviorRuntimeProperties(f.sources, f.guest,
		(section, _field, entry) => section === 'member' && entry !== undefined && f.guest.matchesIdentity(entry, identity));
	properties.begin();
	const property = inspectActorNode(f.sources, f.guest, node, properties)[0];
	assert.equal(property.label, '_owner_component_index'); assert.equal(property.value, '5');
	const pin = f.details.watches.add(target, 'ordinary', property);
	f.details.refresh(node, target.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.available, true); assert.equal(pin.item.value, '5');
	const reads = t.mock.method(f.guest, 'readStringMember');
	for (let frame = 0; frame < 1000; frame++) assert.equal(f.details.refresh(node, target.path, f.tree, -1, f.target.worldHashId, false), undefined);
	assert.equal(reads.mock.callCount(), 0); assert.equal(pin.available, true);
	assert.ok(!f.details.items.some(item => item.watch === undefined && item.label === '_owner_component_index'));
});


test('Details caption follows shared sibling disambiguation even when the complete locked identity path stays the same', t => {
	const source = WORLD.replace("id = 'timeline'", 'id = 1').replace('return world', `
function add_timeline_component()
 local sibling<const> = { id = 9, enabled = true, _owner_component_index = 6, _entries_by_id = {} }
 actor._components[6] = sibling
 actor._components_by_class[timelines][2] = sibling
end
return world`);
	const f = fixture(source, ['add_timeline_component']); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	const component = f.tree.roots[0].children.find(node => node.prefix === 'TIMELINES')!;
	const target = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, component);
	f.details.followSelection(-1, f.target.worldHashId, f.actorHashId, target.path, f.tree);
	f.details.setLocked(true); f.details.refreshSubject(f.tree, -1, f.target.worldHashId, false);
	assert.equal(f.details.caption, 'Timelines');
	const identity = f.details.subject, title = f.details.title;
	f.execute('add_timeline_component'); f.details.refreshSubject(f.tree, -1, f.target.worldHashId, false);
	assert.equal(f.details.subject, identity); assert.equal(f.details.title, title);
	assert.equal(f.details.caption, 'Timelines #1', 'presentation responds to real sibling topology without changing identity');
});

test('pinned callback presentation and change baseline are independent of selected-row reuse', t => {
	const f = fixture(); afterTest(t, () => { f.details.dispose(); f.tree.dispose(); });
	const component = f.tree.roots[0].children.find(node => node.name === 'ordinary')!;
	const target = captureActorTarget(-1, f.target.worldHashId, f.tree.roots, component);
	f.details.refresh(component, target.path, f.tree, -1, f.target.worldHashId, false);
	const property = f.details.items.find(item => item.label === 'callback')!;
	const pin = f.details.watches.add(target, 'ordinary', property);
	f.details.refresh(component, target.path, f.tree, -1, f.target.worldHashId, false);
	const value = pin.item.value;
	f.invalidate(); f.update();
	f.details.refresh(f.tree.roots[0], f.target.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.item.value, value); assert.equal(pin.item.valueChanged, false);
	assert.deepEqual(pin.item.source, property.source);
	f.invalidate(); f.update();
	f.details.refresh(component, target.path, f.tree, -1, f.target.worldHashId, false);
	assert.equal(pin.item.value, value); assert.equal(pin.item.valueChanged, false);
});
