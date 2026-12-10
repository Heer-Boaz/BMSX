import test from 'node:test';
import assert from 'node:assert/strict';
import { valueTag, ValueTag, valuePayload } from '../../machine/ts/spec/blua32/value';
import { asInteger, valueInteger } from '../../machine/ts/machine/cpu/value';
import { ActorRuntimeInspection } from '../../ide/workbench/contrib/actor_lab/runtime_inspection';
import type { ActorLabEditorPane } from '../../ide/workbench/contrib/actor_lab/editor_pane';
import type { ActorChoice } from '../../ide/workbench/contrib/actor_lab/projection';
import { ACTOR_TOOLS_SOURCE } from '../helpers/actor_tools_fixture';
import { createNodeStudioFixture } from '../helpers/node_studio_fixture';
import { ScriptedAssistant } from '../helpers/scripted_assistant';
import { check, sourcePane } from '../helpers/studio_driver';
import { submitAssistantText } from '../helpers/studio_assistant_composer';

test('Studio assistant and Actor Lab inspect the same living behaviors', async t => {
	const r: Record<string, any> = {};
	const nodeOf = (tree: any, kind: string) => tree.nodes.find((node: any) => node.kind === kind && (kind !== 'state' || node.label === 'nest')).reference;
	const field = (values: any, name: string) => values.entries.find((entry: any) => entry.key.display === name);
	const assistant = new ScriptedAssistant([async turn => {
		const read = (reference: string) => turn.value('studio_read_runtime_values', { reference, start: 0, count: 100 });
		const status = await turn.value('studio_runtime_status', {});
		r.inspect = await turn.value('studio_inspect_runtime', { target: status.target });
		const actors = await turn.value('studio_list_actors', { inspection: r.inspect.inspection, start: 0, count: 10 });
		const ids = ['first', 'second'];
		const trees = await Promise.all(ids.map(id => turn.value('studio_read_actor_tree', { actor: actors.actors.find((actor: any) => actor.id.display === id).reference, start: 0, count: 100 })));
		ids.forEach((id, index) => { r[id] = trees[index]; });
		await Promise.all([...ids.flatMap(id => ['state', 'tree', 'effect'].map(async kind => { r[`${id}-${kind}`] = await turn.value('studio_read_actor_node', { node: nodeOf(r[id], kind) }); })),
			(async () => { r.timeline = await turn.value('studio_read_actor_node', { node: nodeOf(r.first, 'timeline') }); })()]);
		await Promise.all([...ids.flatMap(id => ['state', 'effect'].map(async kind => { r[`${id}-${kind}-values`] = await read(r[`${id}-${kind}`].object.reference); })),
			(async () => { r['timeline-values'] = await read(r.timeline.object.reference); })()]);
		await Promise.all([...ids.map(async id => { r[`${id}-data`] = await read(field(r[`${id}-state-values`], 'data').value.reference); }),
			(async () => { r['effect-definition'] = await read(field(r['first-effect-values'], 'definition').value.reference); })()]);
		turn.say('Both actors and their behaviors were read without execution.');
	}]);
	const f = await createNodeStudioFixture(t, { assistant });
	const { ide, runtime, guest, press, until, frame, cycles, harness, runPaletteCommand } = f;
	await f.waitForTestFrame();
	await press('ControlRight', 'ShiftRight');
	harness.openLuaSource('cart.lua');
	const sourceTab = ide.editor.editorParts.activeGroup.model.activeTab;
	const source = harness.getActiveEditorDocument().model;
	source.pushEditOperations([{ offset: 0, deleteLength: source.buffer.length, text: ACTOR_TOOLS_SOURCE }]);
	await runPaletteCommand('Run: Reboot'); await press('Enter');
	await until(() => valueTag(guest.global('actor_tool_ready')) === ValueTag.True && f.tasks.ready, 'actor tools: actual World constructs both actors and their behaviors');
	const readyTick = runtime.frameScheduler.lastTickSequence;
	await until(() => runtime.frameScheduler.lastTickSequence >= readyTick + 4 && f.tasks.ready, 'actor tools: retain post-construction history boundaries');
	await press('ControlRight', 'ShiftRight');
	await f.runMenuCommand('pause');
	source.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- dirty source is not an installed callback location\n' }]);
	await runPaletteCommand('Game: Inspect');
	await runPaletteCommand('Actor Lab: Select Running Actor');
	const picker = ide.editor.editorParts.activePart.quickInput;
	const actorIds = [valuePayload(guest.global('actor_tool_first')), valuePayload(guest.global('actor_tool_second'))];
	check(picker.visible && picker.model.list.rows.length === actorIds.length
		&& actorIds.every(id => picker.model.list.rows.some(row => (row.item as ActorChoice).hashId === id)), 'ordinary Actor Lab lists actual World membership');
	await press('Enter'); await frame();
	await runPaletteCommand('Actor Lab: Inspect Actor Components and Behaviors');
	const lab = ide.editor.editorParts.activeGroup.model.activeTab; if (lab.kind !== 'actor_lab') throw new Error('Actor Lab required');
	check(lab.outline.rows.length > 0, 'opening an actor publishes its inspection hierarchy');
	const topology = lab.outline.rows.map(row => ({ label: row.element.node.label, kind: row.element.node.kind, active: row.element.node.active }));
	const position = cycles(), heap = runtime.machine.cpu.luaHeap.usedBytes(), media = ide.sources.currentBlua32Media, version = source.version;
	await runPaletteCommand('View: Codex Assistant');
	await submitAssistantText(f, 'Inspect both live actors and their FSM, BT, ActionEffect and timeline state. Expand the actual values; do not execute Lua, mutate or install source.');
	const conversation = ide.editor.assistant;
	await until(() => conversation.state === 'ready' && conversation.entries.some(entry => entry.kind === 'assistant'), 'actor tools: the tool exchanges finish');
	check(cycles() === position && runtime.machine.cpu.luaHeap.usedBytes() === heap && guest.global('actor_tool_callbacks') === valueInteger(0),
		'actor tools only read: unchanged guest heap, clock and callback counter');
	check(source.version === version && ide.sources.currentBlua32Media === media, 'actor tools do not conflate dirty source and installed instances');
	await f.clickTab(lab.id); await frame();
	check(JSON.stringify(lab.outline.rows.map(row => ({ label: row.element.node.label, kind: row.element.node.kind, active: row.element.node.active }))) === JSON.stringify(topology),
		'conversation does not change the ordinary Actor Lab selection/tree');
	const nest = lab.outline.rows.findIndex(row => row.element.node.label === 'nest');
	for (let i = 0; i < nest; i++) await press('ArrowDown');
	await press('Enter'); await frame();
	const actorPane = ide.editor.editorParts.activeGroup.panes.activePane as ActorLabEditorPane;
	let inspector = actorPane.inspector;
	check(inspector.visible && !ide.editor.gamePanel.visible && actorPane.detailsWindow.visible && lab.detailsWindow.open,
		'ordinary Details leave the actor outline and game preview visible');
	await press('End');
	const retainedProperty = inspector.model.rows[inspector.model.selectionIndex].element.label;
	const retainedScroll = inspector.model.viewport.scrollTop;
	await f.clickTab(sourceTab.id);
	check(lab.detailsWindow.open && !inspector.visible, 'source authoring detaches Details without closing its retained view');
	await press('ControlLeft', 'KeyZ');
	await f.clickTab(lab.id);
	inspector = actorPane.inspector;
	check(inspector.visible && inspector.model.rows[inspector.model.selectionIndex].element.label === retainedProperty
		&& inspector.model.viewport.scrollTop === retainedScroll, 'returning from source restores the Details property and scroll position');
	await runPaletteCommand('Actor Lab: Inspect Instance');
	await press('Home');
	const callbackRow = inspector.model.rows.findIndex(row => row.element.label === 'UPDATE');
	check(callbackRow >= 0, 'state Details expose the installed update callback');
	for (let i = 0; i < callbackRow; i++) await press('ArrowDown');
	check(inspector.isEnabled('propertyInspector.source'), 'matching source can be opened from the selected callback');
	const callbackScroll = inspector.model.viewport.scrollTop;
	const callbackActor = lab.actorHashId, callbackMember = lab.selectionPath, callbackVersion = source.version;
	await press('Enter');
	check(ide.editor.editorParts.activeGroup.model.activeTab === sourceTab && lab.detailsWindow.open && !inspector.visible,
		'Details Source follows the installed callback without closing the retained Details view');
	await frame();
	check(sourcePane(f)!.code.view.cursorRow === ACTOR_TOOLS_SOURCE.split('\n').findIndex(line => line.startsWith('local function callback')),
		'Details Source opens the installed callback location');
	await press('AltLeft', 'ArrowLeft'); await frame();
	inspector = actorPane.inspector;
	check(inspector.visible && inspector.model.rows[inspector.model.selectionIndex].element.label === 'UPDATE'
		&& inspector.model.viewport.scrollTop === callbackScroll && ide.editor.editorParts.activeGroup.model.activeTab === lab && lab.actorHashId === callbackActor
		&& JSON.stringify(lab.selectionPath) === JSON.stringify(callbackMember), 'Back from callback Source restores the selected actor, typed member and Details context');
	check(cycles() === position && runtime.machine.cpu.luaHeap.usedBytes() === heap && source.version === callbackVersion
		&& ide.sources.currentBlua32Media === media, 'source and Back navigation do not execute guest code or change source/installations');
	await press('AltLeft', 'ArrowRight'); await frame();
	check(ide.editor.editorParts.activeGroup.model.activeTab === sourceTab, 'Forward restores the callback source');
	await press('AltLeft', 'ArrowLeft'); await frame();
	inspector = actorPane.inspector;
	await runPaletteCommand('Actor Lab: Inspect Instance'); await press('Escape');
	// The inspection refactor must preserve ordinary World-bound method execution.
	await press('Home');
	await press('Enter'); await press('Home');
	const positionRow = inspector.model.rows.findIndex(row => row.element.label === 'health');
	check(positionRow >= 0, 'actor Details expose stored gameplay state');
	for (let i = 0; i < positionRow; i++) await press('ArrowDown');
	await press('ArrowDown'); await press('ArrowUp');
	const positionDetails = lab.details, positionItems = lab.details!.items;
	check(inspector.model.rows[positionRow].element.value === '4'
		&& inspector.model.rows.find(row => row.element.label === 'energy')!.element.value === '8',
		'open Details display the actor vitals before the ordinary method call');
	await press('Escape');
	await runPaletteCommand('Actor Lab: Call Lua Method');
	await f.clipboard.writeText('set_vitals'); await press('ControlLeft', 'KeyV'); await press('Enter');
	await f.clipboard.writeText('12, 34'); await press('ControlLeft', 'KeyV'); await press('Enter');
	await until(() => f.tasks.ready && !runtime.completionCallPending() && !ide.debugger.plans.mutationActive,
		'actor tools: ordinary method completes at the World mutation rendezvous');
	check(guest.readStringMember(guest.global('actor_tool_first'), 'health') === valueInteger(12) && guest.readStringMember(guest.global('actor_tool_first'), 'energy') === valueInteger(34),
		'ordinary Actor Lab reacquires its receiver after boundary execution');
	check(inspector.visible && lab.details === positionDetails && lab.details!.items === positionItems
		&& inspector.model.rows[inspector.model.selectionIndex].element.label === 'health'
		&& inspector.model.rows.find(row => row.element.label === 'health')!.element.value === '12'
		&& inspector.model.rows.find(row => row.element.label === 'energy')!.element.value === '34',
		'the same open Details document displays the changed guest vitals and preserves selected health');
	await runPaletteCommand('Actor Lab: Inspect Instance'); await press('Escape');

	// Actual execution/rewind retire the entire semantic borrow, not merely generic value handles.
	await press('End'); await frame();
	const selectedActor = lab.actorHashId, selectedNode = lab.outline.rows[lab.outline.selectionIndex].element.node;
	const selectedHash = selectedNode.hashId;
	await press('Enter'); await press('ArrowDown');
	const details = lab.details, selectedProperty = inspector.model.rows[inspector.model.selectionIndex].element.label;
	const stop = ide.inspection.open(), actors = stop.lifetime.add(new ActorRuntimeInspection(stop));
	const first = actors.list(0, 1).actors![0], node = actors.tree(first.reference, 0, 1).nodes[0];
	await runPaletteCommand('Run: Next Frame');
	await until(() => ide.frameNavigation.active === undefined, 'actor tools: physical forward frame finishes');
	const advancedFrame = asInteger(guest.readStringMember(lab.runtime.roots[0].value!, 'observed_frame'));
	check(inspector.visible && lab.details === details
		&& inspector.model.rows[inspector.model.selectionIndex].element.label === selectedProperty,
		'forward frame refreshes the open Details without replacing its property selection');
	assert.throws(() => actors.read(node.reference), /expired/, 'actual forward execution retires actor nodes');
	const current = ide.inspection.open(), currentActors = current.lifetime.add(new ActorRuntimeInspection(current));
	const currentFirst = currentActors.list(0, 1).actors![0]; currentActors.tree(currentFirst.reference, 0, 1);
	await runPaletteCommand('Run: Previous Frame');
	await until(() => ide.frameNavigation.active === undefined, 'actor tools: physical historical frame settles');
	check(inspector.visible && lab.details === details
		&& inspector.model.rows[inspector.model.selectionIndex].element.label === selectedProperty,
		'rewind refreshes the same open Details and selected property');
	assert.throws(() => currentActors.tree(currentFirst.reference, 0, 1), /expired/, 'heap restore retires tool references even when ordinary selection survives');
	check(lab.actorHashId === selectedActor && lab.outline.rows[lab.outline.selectionIndex].element.node.hashId === selectedHash,
		'history navigation retains the ordinary actor and child selection');
	const restoredFrame = guest.readStringMember(lab.runtime.roots[0].value!, 'observed_frame');
	check(restoredFrame === guest.readStringMember(guest.global('actor_tool_first'), 'observed_frame') && asInteger(restoredFrame) < advancedFrame,
		'ordinary selection reads the earlier guest frame from the restored heap');
	await frame(); 	await runPaletteCommand('Actor Lab: Inspect Instance'); await press('Escape');
	const historical = ide.inspection.open(), historicalActors = historical.lifetime.add(new ActorRuntimeInspection(historical));
	const historicalList = historicalActors.list(0, 10);
	check(historicalList.total === 2, `fresh historical inspection reads restored World membership: ${JSON.stringify({ list: historicalList,
		state: historical.state, sourceDomain: ide.sources.activeDomain, ready: guest.formatValue(guest.global('actor_tool_ready')) })}`);
	historical.dispose();
	await runPaletteCommand('Game: Inspect');
	check(!picker.visible, 'opening a selected historical actor needs no replacement selection');
	await runPaletteCommand('Actor Lab: Select Running Actor');
	check(picker.visible && picker.model.list.rows.length === 2, 'ordinary Actor picker also selects the physical restored domain');
	await press('ArrowDown'); await press('Enter'); await frame();
	check(lab.outline.rows[0].element.node.label === 'second' && lab.outline.rows.find(row => row.element.node.label === 'nest')!.element.node.active,
		'ordinary Actor Lab reads the second historical instance without resuming or repairing source activity');

	assistant.verify();
	assert.equal(assistant.connects, 1);
	assert.equal(r.inspect.cycles, position);
	assert.deepEqual(r.first.nodes.map((node: any) => ({ label: node.label, kind: node.kind, active: node.activity.value })), topology);
	const property = (details: any, label: string) => details.properties.find((prop: any) => prop.label === label);
	assert.equal(r['first-state'].activity.value, false); assert.equal(r['second-state'].activity.value, true);
	assert.equal(property(r['first-state'], 'CURRENT CHILD').value, 'wait', 'retained selection under inactive ancestor is not erased');
	for (const [id, expected] of [['first', '111'], ['second', '222']] as const) {
		assert.equal(property(r[`${id}-tree`], 'BLACKBOARD / count').value, expected);
		assert.equal(property(r[`${id}-tree`], 'BLACKBOARD / vacant').value, 'nil');
		assert.equal(property(r[`${id}-tree`], 'BLACKBOARD / ready').value, 'false');
		assert.equal(field(r[`${id}-data`], 'revision').value.display, expected);
		assert.equal(field(r[`${id}-effect-values`], 'active_count').value.display, id === 'first' ? '1' : '0');
	}
	assert.equal(field(r['effect-definition'], 'period_ms').value.display, '20');
	const callback = property(r['first-state'], 'UPDATE').source;
	assert.equal(callback.origin, 'installed'); assert.equal(callback.resource.path, 'cart.lua'); assert.equal('installedSource' in callback, false);
	assert.equal(callback.range.start.line, ACTOR_TOOLS_SOURCE.split('\n').findIndex(line => line.startsWith('local function callback')) + 1,
		'dirty working-copy prefix does not shift the installed callback location');
	assert.equal(field(r['timeline-values'], 'position_ms').value.display, '1');
});
