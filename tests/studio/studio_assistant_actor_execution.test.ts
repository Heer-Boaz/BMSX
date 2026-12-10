import test from 'node:test';
import assert from 'node:assert/strict';
import { valueTag, ValueTag } from '../../machine/ts/spec/blua32/value';
import { ActorRuntimeInspection } from '../../ide/workbench/contrib/actor_lab/runtime_inspection';
import { resolveActorPath } from '../../ide/workbench/contrib/actor_lab/target';
import { ActorRuntimeTree, findRuntimeActor } from '../../ide/workbench/contrib/actor_lab/runtime';
import type { ActorChoice } from '../../ide/workbench/contrib/actor_lab/projection';
import { asInteger, isNil, numberToHost } from '../../machine/ts/machine/cpu/value';
import { ACTOR_EXECUTION_SOURCE } from '../helpers/actor_tools_fixture';
import { createNodeStudioFixture } from '../helpers/node_studio_fixture';
import { ScriptedAssistant, type ScriptedTurn } from '../helpers/scripted_assistant';
import { check } from '../helpers/studio_driver';
import { submitAssistantText } from '../helpers/studio_assistant_composer';

test('Studio assistant executes shared Actor operations without owning the pane', async t => {
	const r: Record<string, any> = {};
	let target: string;
	const nodeOf = (tree: any, kind: string, label?: string) => tree.nodes.find((node: any) => node.kind === kind && (label === undefined || node.label === label)).reference;
	const refresh = async (turn: ScriptedTurn, id: string) => {
		const inspection = await turn.value('studio_inspect_runtime', { target });
		const actors = await turn.value('studio_list_actors', { inspection: inspection.inspection, start: 0, count: 10 });
		return r[`tree-${id}`] = await turn.value('studio_read_actor_tree', { actor: actors.actors.find((actor: any) => actor.id.display === 'first').reference, start: 0, count: 100 });
	};
	const assistant = new ScriptedAssistant([async turn => {
		target = (await turn.value('studio_runtime_status', {})).target;
		const initial = await refresh(turn, 'initial');
		await Promise.all(['actor', 'state', 'timeline'].map(async kind => { r[`operations-${kind}`] = await turn.value('studio_list_actor_operations', { node: nodeOf(initial, kind) }); }));
		r.move = await turn.value('studio_actor_action', { node: nodeOf(initial, 'actor'), method: 'add_tag', arguments: "'inspected'" });
		r.expired = await turn.call('studio_list_actor_operations', { node: nodeOf(initial, 'actor') });
		const moved = await refresh(turn, 'moved');
		const position = await turn.value('studio_read_runtime_values', { reference: moved.nodes[0].object.reference, start: 0, count: 100 });
		r.tags = await turn.value('studio_read_runtime_values', { reference: position.entries.find((entry: any) => entry.key.display === 'tags').value.reference, start: 0, count: 100 });
		r.probe = await turn.value('studio_call_actor_method', { node: nodeOf(moved, 'actor'), method: 'probe', arguments: '3' });
		r.paused = await turn.value('studio_actor_execution_status', { target });
		r.continue = await turn.value('studio_control_actor', { target, operation: r.probe.id, action: 'continue' });
		const probed = await refresh(turn, 'probed');
		r.block = await turn.value('studio_actor_action', { node: nodeOf(probed, 'state', 'blocked'), method: 'transition_to', arguments: '' });
		const blocked = await refresh(turn, 'blocked');
		await turn.value('studio_actor_action', { node: nodeOf(blocked, 'state', 'nest'), method: 'transition_to', arguments: '' });
		const nested = await refresh(turn, 'nested');
		r.scrub = await turn.value('studio_actor_action', { node: nodeOf(nested, 'timeline'), method: 'scrub_time', arguments: '2' });
		const scrubbed = await refresh(turn, 'scrubbed');
		const timeline = await turn.value('studio_read_actor_node', { node: nodeOf(scrubbed, 'timeline') });
		r.timelineValues = await turn.value('studio_read_runtime_values', { reference: timeline.object.reference, start: 0, count: 100 });
		turn.say('Executed the actor operations and read their live results.');
	}]);
	const f = await createNodeStudioFixture(t, { assistant });
	const { ide, guest, press, until, frame, cycles, harness, runPaletteCommand } = f, service = ide.actorExecution;
	// A present tag is any entry in the object's tags table; the entry counts its contributions.
	const tag = (object: ReturnType<typeof guest.global>, name: string) => guest.readStringMember(guest.readStringMember(object, 'tags'), name);
	await f.waitForTestFrame();
	await press('ControlRight', 'ShiftRight'); harness.openLuaSource('cart.lua');
	const source = harness.getActiveEditorDocument().model;
	source.pushEditOperations([{ offset: 0, deleteLength: source.buffer.length, text: ACTOR_EXECUTION_SOURCE }]);
	await runPaletteCommand('Run: Reboot'); await press('Enter');
	await f.tasks.join();
	await until(() => f.runtime.machine.cpu.activeExecutionDomain() === 0 && valueTag(guest.global('actor_tool_ready')) === ValueTag.True && f.tasks.ready,
		'Actor execution: actual fixture constructs and resumes in the cartridge bank');
	await press('ControlRight', 'ShiftRight'); await f.runMenuCommand('pause');
	source.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- live tools must not install this dirty source\n' }]);
	const version = source.version, media = ide.sources.currentBlua32Media;
	await runPaletteCommand('Game: Inspect');
	await runPaletteCommand('Actor Lab: Select Running Actor');
	const picker = ide.editor.editorParts.activePart.quickInput;
	const selection = guest.identityScalar(guest.global('actor_tool_second'), ValueTag.Table);
	const row = picker.model.list.rows.findIndex(row => (row.item as ActorChoice).hashId === selection);
	check(picker.visible && row >= 0, 'manual Actor Lab offers the other live actor by identity');
	await press('ControlLeft', 'Home');
	for (let i = 0; i < row; i++) await press('ArrowDown');
	await press('Enter'); await frame();
	await runPaletteCommand('Actor Lab: Inspect Actor Components and Behaviors');
	const lab = ide.editor.editorParts.activeGroup.model.activeTab; if (lab.kind !== 'actor_lab') throw new Error('Actor Lab required');
	check(lab.actorHashId === selection, 'manual Actor Lab selects a different instance from the tool request');
	await runPaletteCommand('View: Codex Assistant');
	const view = ide.editor.editorParts.activeGroup.model.activeTab; if (view.kind !== 'assistant') throw new Error('Assistant required');
	const conversation = ide.editor.assistant;
	const probeLine = ACTOR_EXECUTION_SOURCE.split('\n').findIndex(line => line.includes('return self.id, nil')) + 1;
	ide.debugger.breakpoints.set({ contextId: f.ide.sources.currentBlua32Media.cartridge!.sourceContextId, path: 'cart.lua' }, [probeLine]);
	await submitAssistantText(f, 'Discover and execute live actor actions and a stored method. Inspect their actual results; do not install source.');
	await until(() => service.active?.status === 'paused' && ide.debugger.source.stop !== undefined, 'Actor execution: actual stored-method breakpoint');
	check(service.active!.invoked && service.active!.result === undefined, 'a breakpoint retains the actual Actor call');
	ide.debugger.breakpoints.set({ contextId: f.ide.sources.currentBlua32Media.cartridge!.sourceContextId, path: 'cart.lua' }, []);
	await until(() => conversation.state === 'ready', 'Actor execution: the assistant continues and reads live state');
	check(!isNil(tag(guest.global('actor_tool_first'), 'inspected')) && isNil(tag(guest.global('actor_tool_second'), 'inspected')),
		'only the actual requested actor received the tag');
	check(asInteger(guest.readStringMember(guest.global('actor_tool_first'), 'probe_count')) === 3, 'stored method receives the selected object as self');
	check(numberToHost(guest.readStringMember(guest.global('actor_tool_first'), 'timeline_value')) === 2, 'keyed timeline scrub samples the real target');
	check(source.version === version && ide.sources.currentBlua32Media === media && f.execution.userPaused,
		'live execution neither edits nor installs dirty source, nor releases manual pause');
	const stopped = cycles(); for (let i = 0; i < 6; i++) await frame();
	check(cycles() === stopped, 'completed Actor calls do not continue ordinary gameplay');
	await runPaletteCommand('View: Codex Assistant');
	await f.clickTab(lab.id); await frame();
	check(lab.actorHashId === selection && lab.runtime.roots[0].hashId === selection, 'tool execution never steals the manual actor selection');
	await runPaletteCommand('Actor Lab: Spawn Registered Prefab'); await press('Enter');
	await press('ControlLeft', 'KeyA'); await f.clipboard.writeText("{ id = 'manual', health = 123, energy = 456, x = 64, y = 96 }");
	await press('ControlLeft', 'KeyV'); await press('Enter');
	await until(() => service.active === undefined && f.tasks.ready && !ide.debugger.plans.mutationActive, 'Actor execution: ordinary spawn finishes');
	await frame();
	check(lab.runtime.roots[0].label === 'manual' && asInteger(guest.readStringMember(lab.runtime.roots[0].value, 'health')) === 123
		&& numberToHost(guest.readStringMember(lab.runtime.roots[0].value, 'ox')) === 64
		&& numberToHost(guest.readStringMember(lab.runtime.roots[0].value, 'oy')) === 96,
		'ordinary spawn uses the selected definition and returns the actual World member');
	await runPaletteCommand('Actor Lab: Instance Actions'); await press('Enter');
	await press('ControlLeft', 'KeyA'); await f.clipboard.writeText("'manual-tag'"); await press('ControlLeft', 'KeyV'); await press('Enter');
	await until(() => service.active === undefined && f.tasks.ready && !ide.debugger.plans.mutationActive, 'Actor execution: ordinary action returns');
	await frame();
	check(!isNil(tag(lab.runtime.roots[0].value, 'manual-tag')) && isNil(tag(guest.global('actor_tool_first'), 'manual-tag')),
		'ordinary action picker executes the shared catalog on its own target');
	const eventLine = ACTOR_EXECUTION_SOURCE.split('\n').findIndex(line => line.includes('on_probe = function')) + 1;
	ide.debugger.breakpoints.set({ contextId: f.ide.sources.currentBlua32Media.cartridge!.sourceContextId, path: 'cart.lua' }, [eventLine]);
	await runPaletteCommand('Actor Lab: Emit Event');
	await f.clipboard.writeText('probe_event'); await press('ControlLeft', 'KeyV'); await press('Enter');
	await press('ControlLeft', 'KeyA'); await f.clipboard.writeText('{ value = 77 }'); await press('ControlLeft', 'KeyV'); await press('Enter');
	await until(() => service.paused && ide.debugger.source.stop !== undefined, 'Actor execution: ordinary event reaches its breakpoint');
	ide.debugger.breakpoints.set({ contextId: f.ide.sources.currentBlua32Media.cartridge!.sourceContextId, path: 'cart.lua' }, []);
	await f.runMenuCommand('debugEvaluation');
	check(ide.debugger.source.stop === undefined, 'Run > Continue Lua Call must resume an actual source stop, not just clear control suspension');
	await until(() => service.active === undefined && f.tasks.ready && !ide.debugger.plans.mutationActive, 'Actor execution: ordinary event returns');
	await f.clickTab(lab.id); await frame();
	check(asInteger(guest.readStringMember(lab.runtime.roots[0].value, 'event_value')) === 77
		&& isNil(guest.readStringMember(guest.global('actor_tool_first'), 'event_value')), 'event emission uses the selected actor port and payload');

	// The shared execution owner also has to survive races without a provider or pane retaining its borrows.
	const invocation = (actor: 'first' | 'second', kind: 'action' | 'method', method: string, args = '') => {
		const stop = ide.inspection.open(), actors = stop.lifetime.add(new ActorRuntimeInspection(stop));
		const selected = actors.list(0, 10).actors!.find(entry => entry.id.display === actor)!;
		const node = actors.tree(selected.reference, 0, 1).nodes[0];
		const request = actors.invocation(node.reference, kind, method, args); stop.dispose(); return request;
	};
	const settle = (label: string) => until(() => service.active === undefined && f.tasks.ready && !ide.debugger.plans.mutationActive && ide.inspection.canInspect, label);
	const before = asInteger(guest.readStringMember(guest.global('actor_tool_first'), 'probe_count'));
	const queuedLifetime = new AbortController(), queued = service.start(invocation('first', 'method', 'probe', '99'), { signal: queuedLifetime.signal });
	const queuedWait = service.waitForStop(queued, queuedLifetime.signal); queuedLifetime.abort();
	await assert.rejects(queuedWait, { name: 'AbortError' }, 'queue cancellation');
	await settle('Actor execution: cancellation retires queued admission');
	check(queued.result!.status === 'interrupted' && !queued.invoked && asInteger(guest.readStringMember(guest.global('actor_tool_first'), 'probe_count')) === before,
		'cancelled queued requests never enter the actor');

	const lifetime = new AbortController(), boundary = service.start(invocation('first', 'method', 'probe', '99'), { signal: lifetime.signal });
	await f.tasks.join();
	check(!boundary.invoked && ide.debugger.plans.workbenchControlActive, 'real admission call exists before the actor is entered');
	ide.debugger.plans.setControlSuspended(true); service.afterHostFrame();
	check((await service.waitForStop(boundary, lifetime.signal)).status === 'paused', 'pre-invocation pause settles the waiter');
	lifetime.abort();
	check(boundary.revoked, 'prompt retirement still revokes the request after its paused waiter detached');
	service.setPaused(boundary, false); await settle('Actor execution: revoked boundary drains without actor invocation');
	check(!boundary.invoked && boundary.result!.status === 'interrupted' && asInteger(guest.readStringMember(guest.global('actor_tool_first'), 'probe_count')) === before,
		'continuing a revoked admission call cannot revive the mutation');

	// Each operation ends on a published video boundary, so the frame that follows an arm call
	// performs its guest-owned race. Requests are captured before arming and admitted after it.
	const removal = invocation('second', 'method', 'probe', '99');
	service.start(invocation('first', 'method', 'arm', "'remove'")); await settle('Actor execution: arm guest-owned removal');
	const removed = service.start(removal); await settle('Actor execution: World removes target before admission');
	check(removed.result!.status === 'rejected' && !removed.invoked && f.tasks.failure === undefined,
		'World membership expiry rejects an operation, not the runtime task queue');
	const replacement = invocation('first', 'method', 'probe', '99');
	service.start(invocation('first', 'method', 'arm', "'method'")); await settle('Actor execution: arm guest-owned method replacement');
	const replaced = service.start(replacement); await settle('Actor execution: stored method replaced before admission');
	check(replaced.result!.status === 'rejected' && !replaced.invoked && asInteger(guest.readStringMember(guest.global('actor_tool_first'), 'probe_count')) === before,
		'same-named replacement method is not silently called');

	const stop = ide.inspection.open(), actors = stop.lifetime.add(new ActorRuntimeInspection(stop));
	const actor = actors.list(0, 1).actors![0], timeline = actors.tree(actor.reference, 0, 100).nodes.find(node => node.kind === 'timeline')!;
	const request = actors.invocation(timeline.reference, 'action', 'scrub_time', '0');
	if (request.kind !== 'action') throw new Error('Action request required');
	const tree = new ActorRuntimeTree(); tree.update(ide.sources, guest, 0, findRuntimeActor(ide.sources, guest, 0, request.target.actorHashId));
	const program = guest.identityScalar(guest.readStringMember(resolveActorPath(tree.roots, request.target.path)!.value, 'program'), ValueTag.Table);
	stop.dispose(); tree.dispose();
	service.start(invocation('first', 'method', 'arm', "'program'")); await settle('Actor execution: arm timeline program replacement');
	const scrub = service.start({ kind: 'scrub', target: request.target, programHashId: program, time: 0 });
	await settle('Actor execution: stale slider program is rejected');
	check(scrub.result!.status === 'rejected' && !scrub.invoked, 'old slider samples cannot seek a replacement program');

	assistant.verify();
	assert.equal(assistant.connects, 1);
	assert.ok(r['operations-actor'].methods.some((method: any) => method.name === 'probe'));
	assert.ok(r['operations-timeline'].actions.some((action: any) => action.name === 'scrub_time'));
	assert.equal(r.move.status, 'completed'); assert.equal(r.move.invoked, true);
	assert.equal(r.expired.success, false); assert.match(r.expired.text, /expired/);
	assert.ok(r.tags.entries.some((entry: any) => entry.key.display === 'inspected'), 'the live tags table holds the added tag');
	assert.equal(r.probe.status, 'paused'); assert.equal(r.paused.active.status, 'paused');
	assert.deepEqual(r.continue.values, ['first', 'nil', 'false', 'false', '3']);
	assert.deepEqual(r.continue.tags, [ValueTag.String, ValueTag.Nil, ValueTag.False, ValueTag.String, ValueTag.Integer]);
	assert.equal(r.block.status, 'completed', 'the Lua call returns normally');
	const activity = (tree: any, label: string) => tree.nodes.find((node: any) => node.label === label).activity.value;
	assert.equal(activity(r['tree-blocked'], 'blocked'), false, 'a lifecycle guard rejects the requested transition');
	assert.equal(activity(r['tree-blocked'], 'parked'), true);
	assert.equal(activity(r['tree-nested'], 'nest'), true);
	assert.equal(activity(r['tree-nested'], 'wait'), true);
	assert.equal(r.scrub.status, 'completed');
	assert.equal(r.timelineValues.entries.find((entry: any) => entry.key.display === 'position_ms').value.display, '2');
});
