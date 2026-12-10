import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createNodeStudioFixture } from '../helpers/node_studio_fixture';
import { ScriptedAssistant } from '../helpers/scripted_assistant';
import { check } from '../helpers/studio_driver';
import { submitAssistantText } from '../helpers/studio_assistant_composer';

test('Studio assistant discovers, executes, awaits, reruns and cancels real isolated scenarios', async t => {
	const r: Record<string, any> = {};
	const scope = (discovery: any, name: string) => discovery.roots.flatMap((root: any) => root.modules).flatMap((module: any) => module.cases).find((item: any) => item.name === name).scope;
	const assistant = new ScriptedAssistant([async turn => {
		r.discover = await turn.value('studio_list_tests', {});
		r.start = await turn.value('studio_start_test_run', { scope: scope(r.discover, 'codex_probe') });
		r.wait = await turn.value('studio_wait_test_run', { run: r.start.run });
		r.failure = await turn.value('studio_read_test_result', { result: r.wait.cases[0].result });
		const rerun = await turn.value('studio_start_test_run', { scope: scope(r.discover, 'codex_probe') });
		r.rerunWait = await turn.value('studio_wait_test_run', { run: rerun.run });
		r.rerunResult = await turn.value('studio_read_test_result', { result: r.rerunWait.cases[0].result });
		const cancelling = await turn.value('studio_start_test_run', { scope: scope(r.discover, 'codex_waiting') });
		r.cancel = await turn.value('studio_cancel_test_run', { run: cancelling.run });
		turn.say(`Actual isolated test: ${r.wait.state}; current-source rerun: ${r.rerunWait.state}; explicit cancellation: ${r.cancel.state}.`);
	}, async turn => {
		const started = await turn.value('studio_start_test_run', { scope: scope(await turn.value('studio_list_tests', {}), 'codex_waiting') });
		await turn.call('studio_wait_test_run', { run: started.run });
	}], { handle: {
		// This provider ends the running turn when asked to stop.
		interrupt: (_command, assistant) => { assistant.active!.complete('interrupted'); return undefined; },
	} });
	const f = await createNodeStudioFixture(t, { assistant });
	const { ide, until, press, frame, harness, cycles, runPaletteCommand } = f;
	await f.waitForTestFrame();
	await press('ControlRight', 'ShiftRight'); await runPaletteCommand('Run: Pause');
	// No Scenario Lab pane is opened to discover or execute these runs.
	ide.scenarioRuns.refreshSources();
	const module = ide.scenarioRuns.collection.roots[0].children[0];
	harness.openLuaSource(module.resource.path);
	const document = harness.getActiveEditorDocument().model;
	const source = `return { kind = 'integration',
 teardown = function(t) t:log('cleanup begins'); t:wait_ticks(2); t:log('cleanup ends') end,
 tests = {
  codex_probe = function(t) t:wait_ticks(2); error('tool failure before edit') end,
  codex_waiting = function(t) t:log('waiting body entered'); t:wait_ticks(2900) end,
 }
}`;
	const current = source.replace("error('tool failure before edit')", 'assert(true)');
	document.pushEditOperations([{ offset: 0, deleteLength: document.buffer.length, text: source }]);
	const acceptedVersion = document.version;
	const remove = ide.scenarioRuns.onDidChangeRun(event => {
		if (event.type !== 'started') return;
		remove();
		// A later editor change must not alter already accepted source or dependency snapshots.
		document.pushEditOperations([{ offset: 0, deleteLength: document.buffer.length, text: current }]);
	});
	const position = cycles(), media = ide.sources.currentBlua32Media;
	await runPaletteCommand('View: Codex Assistant');
	await submitAssistantText(f, 'Discover codex_probe, run it and wait for the outcome. Rerun it from the current source. Start codex_waiting and cancel that run.');
	const conversation = ide.editor.assistant;
	await until(() => assistant.turns.length === 1 && conversation.state === 'ready', 'test tools: the assistant discovers, starts, waits, inspects, reruns and cancels');
	const runs = ide.scenarioRuns.results.runs;
	check(runs.length === 3 && runs[2].state === 'failed' && runs[1].state === 'passed' && runs[0].state === 'cancelled', 'actual per-run outcomes, not start acknowledgements');
	check(runs[2].items[0].source === source && runs[2].items[0].sourceRevision === acceptedVersion && runs[1].items[0].source === current,
		'first accepted suite is preserved; explicit rerun consumes newer working copy');
	check(cycles() === position && ide.sources.currentBlua32Media === media && f.execution.userPaused, 'isolated test tools never execute or replace authoring media');
	check(document.dirty && document.buffer.getText() === current && conversation.entries.every(entry => entry.kind !== 'proposal'), 'execution is neither save/install nor source-edit authority');
	await frame();
	await runPaletteCommand('Scenario Lab: Open'); await frame();
	const lab = ide.editor.editorParts.activeGroup.model.activeTab; if (lab.kind !== 'scenario_lab') throw new Error('Scenario Lab required');
	check(lab.view.resultService === ide.scenarioRuns.results, 'ordinary Scenario Lab and conversation share one result owner');
	await runPaletteCommand('View: Codex Assistant');
	await submitAssistantText(f, 'Start codex_waiting and wait for it. I will stop your work while it is executing.');
	await until(() => runs.length === 4 && runs[0].items[0].logs.length > 0, 'test tools: actual isolated waiting case enters its body');
	const own = runs[0];
	for (let i = 0; i < 3; i++) await frame();
	check(own.state === 'running' && ide.scenarioRuns.session!.execution!.target.runtime !== f.runtime, 'test target is physically separate from authoring');
	const view = ide.editor.editorParts.activeGroup.model.activeTab; if (view.kind !== 'assistant') throw new Error('Assistant pane required');
	await f.click(view.turnActions.items.find(item => item.command === 'assistant.stop')!.bounds);
	await until(() => conversation.state === 'ready' && !ide.scenarioRuns.active, 'test tools: visible Stop retires wait and finishes bounded test cleanup');
	check(own.state === 'cancelled' && own.items[0].logs.at(own.items[0].logs.length - 1).text === 'cleanup ends', 'chat Stop cancels its own test without dropping cooperative teardown');
	check(own.items[0].failures.length === 0 && own.cancelledCount === 1, 'cancellation is not an invented failure or double completion');
	check(cycles() === position && ide.sources.currentBlua32Media === media && ide.fault.faultSnapshot === null, 'authoring CPU, installed code and fault state remain unchanged');

	assistant.verify();
	assert.equal(assistant.connects, 1);
	assert.equal(assistant.commands.filter(command => command.type === 'start').length, 2);
	assert.equal(assistant.commands.filter(command => command.type === 'interrupt').length, 1);
	assert.equal(r.discover.coverage, 'current-test-declarations');
	assert.equal(r.start.state, 'running'); assert.equal(r.start.canCancel, true);
	assert.equal(r.wait.state, 'failed'); assert.equal(r.wait.canCancel, false);
	assert.equal(r.failure.source, source); assert.equal(r.failure.sourceRevision, acceptedVersion);
	assert.equal(r.failure.failures[0].phase, 'body');
	assert.equal(r.rerunResult.source, current); assert.equal(r.rerunResult.state, 'passed');
	assert.deepEqual(r.failure.logs.entries.map((log: any) => log.text), ['cleanup begins', 'cleanup ends']);
	assert.equal(r.cancel.state, 'cancelled');
	assert.deepEqual(runs.map(run => run.state), ['cancelled', 'cancelled', 'passed', 'failed']);
	assert.equal(await readFile(join(f.root, module.resource.path), 'utf8'), await readFile(module.resource.path, 'utf8'), 'test execution does not save authored source');
});
