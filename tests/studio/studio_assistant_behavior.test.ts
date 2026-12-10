import test from 'node:test';
import assert from 'node:assert/strict';
import type { ToolBehaviorDocument, ToolBehaviorRegistration } from '../../ide/workbench/services/assistant/behavior_tools';
import { BEHAVIOR_TOOLS_SOURCE } from '../helpers/behavior_tools_fixture';
import { createNodeStudioFixture } from '../helpers/node_studio_fixture';
import { ScriptedAssistant } from '../helpers/scripted_assistant';
import { check } from '../helpers/studio_driver';
import { submitAssistantText } from '../helpers/studio_assistant_composer';
import { chooseBehavior } from '../conformance/runtime_replay/studio_behavior_picker';

test('Studio assistant semantic behavior source tools share review, builders and Undo', async t => {
	const edits: any[] = [];
	const assistant = new ScriptedAssistant(['machine', 'tree', 'effect'].map((kind, index) => async turn => {
		const registrations: ToolBehaviorRegistration[] = await turn.value('studio_list_behaviors', {});
		const data: ToolBehaviorDocument = await turn.value('studio_read_behavior', { behavior: registrations.find(item => item.semanticId === `fixture.tools.${kind}`)!.behavior });
		edits.push(index === 0 ? await turn.value('studio_propose_fsm_initial', { state: data.nodes.find(node => node.label === 'active' && node.actions.includes('fsm.set_initial'))!.node })
			: index === 1 ? await turn.value('studio_propose_bt_child_edit', { child: data.nodes.find(node => node.actions.includes('bt.duplicate'))!.node, operation: 'duplicate' })
				: await turn.value('studio_propose_effect_value', { property: data.nodes.find(node => node.write?.expression === '10')!.node, expression: '25' }));
		turn.say(`${kind}: source change offered for Studio review. Not applied, saved or installed.`);
	}));
	const f = await createNodeStudioFixture(t, { assistant });
	const { ide, until, press, frame, harness, cycles, runPaletteCommand } = f;
	await f.waitForTestFrame();
	await press('ControlRight', 'ShiftRight');
	harness.openLuaSource('cart.lua');
	const document = harness.getActiveEditorDocument().model;
	document.pushEditOperations([{ offset: 0, deleteLength: document.buffer.length, text: BEHAVIOR_TOOLS_SOURCE }]);
	const code = ide.editor.editorParts.activeGroup.model.activeTab, position = cycles(), media = ide.sources.currentBlua32Media;
	const conversation = ide.editor.assistant;
	await runPaletteCommand('Behavior Lens: Open State Machine (FSM)');
	await chooseBehavior(f, 'FSM fixture.tools.machine');
	const machine = ide.editor.editorParts.activeGroup.model.activeTab; if (machine.kind !== 'behavior_lens') throw new Error('FSM Lens required');
	await machine.graphLayout.settled; await frame();
	const generation = machine.view.document;
	check(generation === ide.editor.behaviorLens.documents.get(document), 'visual and nonvisual queries share the workspace source generation');

	for (const [index, prompt] of [
		'Make active the initial state of fixture.tools.machine through the FSM source tool. Offer review only.',
		'Duplicate the first child of fixture.tools.tree through the BT source tool. Offer review only.',
		'Change fixture.tools.effect cooldown_ms to 25 through the ActionEffect source tool. Offer review only.',
	].entries()) {
		await runPaletteCommand('View: Codex Assistant');
		const chat = ide.editor.editorParts.activeGroup.model.activeTab; if (chat.kind !== 'assistant') throw new Error('Assistant required');
		const before = document.buffer.getText();
		await submitAssistantText(f, prompt);
		await until(() => conversation.state === 'ready' && conversation.entries.filter(entry => entry.kind === 'proposal').length === index + 1,
			'behavior tools: semantic edit returned through the conversation');
		const proposal = conversation.entries.filter(entry => entry.kind === 'proposal')[index].proposal!;
		check(proposal.state === 'pending' && proposal.files[0].kind === 'edit' && proposal.files[0].model === document && document.buffer.getText() === before,
			'behavior tools: conversation planned a real source edit without applying it');
		if (index === 0) check(machine.view.document === generation, 'tool reads do not refresh or replace the ordinary Lens generation');
		await f.click(chat.turnActions.items.find(item => item.command === 'assistant.review')!.bounds);
		const review = ide.editor.editorParts.activeGroup.model.activeTab; if (review.kind !== 'workspace_edit_review') throw new Error('Source review required');
		await frame();
		await f.click(review.actionBar.items.find(item => item.command === 'workspaceEditReview.apply')!.bounds);
		check(proposal.state === 'applied', 'ordinary Apply owns the source/history mutation');
		if (index === 0) {
			await f.clickTab(machine.id); await machine.graphLayout.settled; await frame();
			const presentation = machine.view.presentation;
			check(presentation.kind === 'state-graph' && presentation.viewport.model.edges.some(edge =>
				edge.link.reference.kind === 'state-entry' && edge.link.target.source.label === 'active'), 'FSM graph reads the same changed initial edge');
		} else if (index === 1) {
			await runPaletteCommand('Behavior Lens: Open Behavior Tree (BT)');
			await chooseBehavior(f, 'BT fixture.tools.tree');
			const lens = ide.editor.editorParts.activeGroup.model.activeTab; if (lens.kind !== 'behavior_lens' || lens.view.presentation.kind !== 'graph') throw new Error('BT graph required');
			await frame(); check(lens.view.presentation.viewport.model.nodes[0].children[0].children.length === 3, 'BT graph has the duplicated authored child');
		} else {
			await runPaletteCommand('Behavior Lens: Open ActionEffect');
			await chooseBehavior(f, 'EFFECT fixture.tools.effect');
			const lens = ide.editor.editorParts.activeGroup.model.activeTab; if (lens.kind !== 'behavior_lens' || lens.view.presentation.kind !== 'properties') throw new Error('Effect properties required');
			await frame(); check(lens.view.presentation.tree.rows.some(row => row.element.kind === 'property' && row.element.value === '25'), 'ordinary effect property reads the proposed expression');
		}
		await frame();
		const builder = ide.editor.editorParts.activeGroup.model.activeTab, changed = document.buffer.getText();
		await f.clickTab(code.id); await press('ControlLeft', 'KeyZ');
		check(document.buffer.getText() === before, 'one ordinary Undo restores the semantic edit exactly');
		await press('ControlLeft', 'KeyY'); check(document.buffer.getText() === changed, 'ordinary Redo reuses model history');
		await f.clickTab(builder.id); await frame();
		check(cycles() === position && ide.sources.currentBlua32Media === media, 'review never executes or installs the authoring game');
		check(document.dirty && ide.textFileSaves.latestOperation(document) === undefined, 'review leaves semantic edits in the shared working copy without saving');
	}
	const source = document.buffer.getText();
	assistant.verify();
	assert.equal(assistant.connects, 1); assert.equal(assistant.commands.filter(command => command.type === 'start').length, 3);
	for (const edit of edits) assert.equal(edit.status, 'review-required');
	assert.ok(source.includes("initial = 'active', -- source intent stays here"));
	assert.ok(source.includes('cooldown_ms = 25'));
	assert.equal(source.split('execute = function() return 1 end').length, 3);
});
