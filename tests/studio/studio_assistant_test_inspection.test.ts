import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ScenarioLabEditorPane } from '../../ide/workbench/contrib/scenario_lab/editor_pane';
import { createNodeStudioFixture } from '../helpers/node_studio_fixture';
import { ScriptedAssistant } from '../helpers/scripted_assistant';
import { check } from '../helpers/studio_driver';
import { submitAssistantText } from '../helpers/studio_assistant_composer';

test('Studio assistant and the ordinary UI inspect the same real failed test target', async t => {
	const r: Record<string, any> = {};
	const assistant = new ScriptedAssistant([async turn => {
		const discover = await turn.value('studio_list_tests', {});
		const start = await turn.value('studio_start_test_run', { scope: discover.roots.flatMap((root: any) => root.modules).flatMap((module: any) => module.cases).find((item: any) => item.name === 'codex_probe').scope });
		const wait = await turn.value('studio_wait_test_run', { run: start.run });
		r.attach = await turn.value('studio_inspect_test_target', { result: wait.cases[0].result });
		r.stack = await turn.value('studio_read_test_stack', { stack: r.attach.failures[0].reference, start: 0, count: 50 });
		const frame = r.stack.frames.find((frame: any) => frame.resource?.path === wait.cases[0].test.resource.path);
		const scopes = await turn.value('studio_read_test_frame_scopes', { frame: frame.reference });
		r.locals = await turn.value('studio_read_test_values', { reference: scopes.scopes.find((scope: any) => scope.kind === 'locals').reference, start: 0, count: 100 });
		r.probe = await turn.value('studio_read_test_values', { reference: r.locals.entries.find((entry: any) => entry.key.display === 'probe').value.reference, start: 0, count: 100 });
		r.source = await turn.value('studio_read_test_frame_source', { frame: frame.reference });
		turn.say('Retained test target inspected; no execution.');
	}]);
	const f = await createNodeStudioFixture(t, { assistant });
	const { ide, until, press, frame, harness, cycles, runPaletteCommand } = f;
	await f.waitForTestFrame();
	await press('ControlRight', 'ShiftRight'); await runPaletteCommand('Run: Pause');
	ide.scenarioRuns.refreshSources();
	const module = ide.scenarioRuns.collection.roots[0].children[0];
	harness.openLuaSource(module.resource.path);
	const document = harness.getActiveEditorDocument().model;
	const source = `return { kind = 'unit',
 teardown = function() test_probe.answer = 99 end,
 tests = { codex_probe = function()
  local probe<const> = { answer = 41 }
  test_probe = probe
  error('inspect my failed thread')
  return probe
 end }
}`;
	document.pushEditOperations([{ offset: 0, deleteLength: document.buffer.length, text: source }]);
	const remove = ide.scenarioRuns.onDidChangeRun(event => {
		if (event.type !== 'started') return;
		remove(); document.pushEditOperations([{ offset: 0, deleteLength: document.buffer.length, text: source.replace('41', '500') }]);
	});
	const position = cycles(), media = ide.sources.currentBlua32Media;
	await runPaletteCommand('View: Codex Assistant');
	await submitAssistantText(f, 'Run codex_probe. Attach its failed test target and inspect the original frame, local probe table, and compiled source.');
	await until(() => assistant.turns.length === 1 && ide.editor.assistant.state === 'ready', 'the assistant inspects the actual retained failed target');
	const result = ide.scenarioRuns.results.runs[0].items[0];
	check(result.state === 'failed' && ide.scenarioRuns.canInspect(result), 'a physical failed test target remains after prompt completion');
	await frame();
	await runPaletteCommand('Scenario Lab: Open'); await frame();
	const lab = ide.editor.editorParts.activeGroup.model.activeTab; if (lab.kind !== 'scenario_lab') throw new Error('Scenario Lab required');
	await press('Tab'); await press('Home');
	const index = lab.view.resultPane.rows.findIndex(row => row.id === result.id);
	for (let i = 0; i < index; i++) await press('ArrowDown');
	await runPaletteCommand('Scenario Lab: Inspect Retained Test Target'); await frame();
	const pane = ide.editor.editorParts.activeGroup.panes.activePane;
	if (!(pane instanceof ScenarioLabEditorPane)) throw new Error('Scenario Lab pane required');
	const model = pane.targetInspection.model!;
	check(model !== undefined && model.tree.roots[0].children.length === 0, 'ordinary inspection lazily binds same target without reading values during paint');
	await press('ArrowRight');
	const frameNode = model.tree.rows.find(node => node.element.frame !== undefined && node.element.value.startsWith(module.resource.path))!;
	check(frameNode !== undefined, 'compiled test frame visible in ordinary UI');
	for (let remaining = model.tree.rows.indexOf(frameNode) - model.tree.selectionIndex; remaining > 0; remaining--) await press('ArrowDown');
	check(model.tree.rows[model.tree.selectionIndex] === frameNode, 'keyboard selects failed frame');
	await press('Enter'); await frame(); await press('Escape');
	await press('ArrowRight'); await press('ArrowDown'); await press('ArrowRight');
	const probe = model.tree.rows.find(node => node.element.label === 'probe <const> [string]')!;
	check(probe !== undefined && probe.expandable, 'actual failed frame local, not a historical string');
	for (let remaining = model.tree.rows.indexOf(probe) - model.tree.selectionIndex; remaining > 0; remaining--) await press('ArrowDown');
	check(model.tree.rows[model.tree.selectionIndex] === probe, 'keyboard selects local table');
	await press('ArrowRight'); await frame();
	check(probe.children.some(node => node.element.label === 'answer [string]' && node.element.value === '99'), 'ordinary target tree sees after-cleanup value, same as the assistant');
	const retained = model.inspection;
	await press('Tab'); await press('ArrowRight'); await press('Enter');
	check(pane.targetInspection.model === undefined && !retained.available && ide.scenarioRuns.canInspect(result), 'closing ordinary inspector detaches only its borrow');
	await runPaletteCommand('Scenario Lab: Inspect Retained Test Target');
	const nextInspection = pane.targetInspection.model!.inspection;
	await runPaletteCommand('Scenario Lab: Rerun Scenarios');
	check(!nextInspection.available && pane.targetInspection.model === undefined, 'new run expires the actual target and closes its inspector');
	await until(() => !ide.scenarioRuns.active, 'ordinary rerun completes without authoring target');
	check(!ide.scenarioRuns.canInspect(result) && result.source === source, 'old result retains evidence, not attachment rights');
	check(cycles() === position && ide.sources.currentBlua32Media === media && document.dirty, 'inspection never runs authoring game, saves or installs');

	assistant.verify();
	assert.equal(assistant.connects, 1); assert.equal(assistant.commands.filter(command => command.type === 'start').length, 1);
	assert.equal(r.attach.role, 'retained-test'); assert.equal(r.attach.heap, 'retained-at-case-end');
	assert.equal(r.attach.canResume, false); assert.equal(r.stack.origin, 'failed-thread');
	assert.equal(r.source.text, source);
	assert.equal(r.locals.entries.find((entry: any) => entry.key.display === 'probe').isConst, true);
	assert.equal(r.probe.entries.find((entry: any) => entry.key.display === 'answer').value.display, '99');
	assert.ok(r.probe.entries.every((entry: object) => !Object.hasOwn(entry, 'isConst')));
	assert.equal(await readFile(join(f.root, module.resource.path), 'utf8'), await readFile(module.resource.path, 'utf8'));
});
