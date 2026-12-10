import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ScenarioLabEditorPane } from '../../ide/workbench/contrib/scenario_lab/editor_pane';
import { createNodeStudioFixture } from '../helpers/node_studio_fixture';
import { ScriptedAssistant } from '../helpers/scripted_assistant';
import { check } from '../helpers/studio_driver';
import { TEST_STUDIO_CARTRIDGE_CONTEXT_ID } from '../helpers/studio_source_contexts';

test('Studio assistant reads the ordinary isolated test evidence, not current-source success', async t => {
	const evidence: { catalog?: any; run?: any; cases?: any[] } = {};
	const assistant = new ScriptedAssistant([async turn => {
		evidence.catalog = await turn.value('studio_list_test_runs', {});
		evidence.run = await turn.value('studio_read_test_run', { run: evidence.catalog.runs[0].run });
		evidence.cases = await Promise.all(evidence.run.cases.map((item: { result: string }) => turn.value('studio_read_test_result', { result: item.result })));
		turn.say('The recorded run has one failure.');
	}]);
	const f = await createNodeStudioFixture(t, { assistant });
	const { ide, until, press, frame, harness, cycles, runPaletteCommand } = f;
	await f.waitForTestFrame();
	await press('ControlRight', 'ShiftRight'); await runPaletteCommand('Run: Pause');
	await runPaletteCommand('Scenario Lab: Open');
	const lab = ide.editor.editorParts.activeGroup.model.activeTab; if (lab.kind !== 'scenario_lab') throw new Error('Scenario Lab required');
	const module = ide.scenarioRuns.collection.roots.find(root => root.contextId === TEST_STUDIO_CARTRIDGE_CONTEXT_ID)!.children[0];
	harness.openLuaSource(module.resource.path);
	const document = harness.getActiveEditorDocument().model;
	check(document.resource.contextId === module.resource.contextId && document.resource.path === module.resource.path,
		'test evidence: source editing retains the explicitly admitted suite identity');
	const source = `return { kind = 'unit',
 teardown = function(t) t:log('cleanup evidence') end,
 tests = {
  failing = function() error('evidence failure') end,
  passing = function() assert(true) end,
 }
}`;
	document.pushEditOperations([{ offset: 0, deleteLength: document.buffer.length, text: source }]);
	await runPaletteCommand('Scenario Lab: Open');
	await press('Home'); await press('ArrowDown');
	check(lab.view.testPane.selection.nodeId === module.id, 'test evidence: module selected by keyboard');
	await runPaletteCommand('Scenario Lab: Run Scenarios');
	await until(() => !ide.scenarioRuns.active, 'test evidence: real batch completes');
	const run = ide.scenarioRuns.results.runs[0];
	check(run.state === 'failed' && run.failedCount === 1 && run.passedCount === 1, 'test evidence: actual terminal outcomes');
	check(lab.view.focus === 'results', 'running a suite reveals its result list');
	await press('Home'); await press('ArrowDown');
	await runPaletteCommand('Scenario Lab: Inspect Test Result');
	const pane = ide.editor.editorParts.activeGroup.panes.activePane;
	if (!(pane instanceof ScenarioLabEditorPane)) throw new Error('Scenario Lab pane required');
	check(pane.inspector.visible && pane.inspector.model.rows[2].element.value === source, 'ordinary Details owns the same captured suite evidence');
	await press('Escape');
	harness.openLuaSource(module.resource.path);
	const current = source.replace("error('evidence failure')", 'assert(true)');
	document.pushEditOperations([{ offset: 0, deleteLength: document.buffer.length, text: current }]);
	const version = document.version, position = cycles(), media = ide.sources.currentBlua32Media;
	await runPaletteCommand('View: Codex Assistant');
	const view = ide.editor.editorParts.activeGroup.model.activeTab; if (view.kind !== 'assistant') throw new Error('Assistant pane required');
	const conversation = ide.editor.assistant;
	await f.click(view.composerBounds); await f.clipboard.writeText('Read the recorded test results. They predate my source edit; do not run or change anything.');
	await press('ControlLeft', 'KeyV'); await press('ControlLeft', 'Enter');
	await until(() => conversation.state === 'ready' && conversation.entries.some(entry => entry.kind === 'assistant'), 'test evidence: real tool round trip');
	check(ide.scenarioRuns.results.runs.length === 1 && !ide.scenarioRuns.active && run.state === 'failed', 'reads cannot manufacture a rerun or rewrite its outcome');
	check(document.version === version && document.buffer.getText() === current, 'result reads cannot edit or replace the current working copy');
	check(cycles() === position && ide.sources.currentBlua32Media === media && ide.fault.faultSnapshot === null, 'result reads do not execute or replace the authoring machine');
	check(conversation.entries.every(entry => entry.kind !== 'proposal'), 'historical evidence is not edit authority');
	await frame();
	assistant.verify();
	const { catalog, run: read, cases } = evidence;
	assert.equal(catalog.coverage, 'retained-studio-runs'); assert.equal(read.failedCount, 1); assert.equal(read.passedCount, 1);
	assert.deepEqual(cases!.map(item => item.state), ['failed', 'passed']);
	assert.ok(cases!.every(item => item.sourceCoverage === 'accepted-suite-only' && item.source === source && item.source !== current));
	assert.match(cases![0].failures[0].message, /evidence failure/);
	assert.equal(cases![0].failures[0].phase, 'body'); assert.equal(cases![0].failures[0].location.resource.path, module.resource.path);
	assert.ok(cases!.every(item => item.logs.omitted === 0 && item.logs.entries[0].text === 'cleanup evidence'));
	assert.equal(await readFile(join(f.root, module.resource.path), 'utf8'), await readFile(module.resource.path, 'utf8'), 'source edits and evidence reads never save the authored suite');
});
