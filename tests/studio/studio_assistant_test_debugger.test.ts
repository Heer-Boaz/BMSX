import test from 'node:test';
import assert from 'node:assert/strict';
import { ScenarioLabEditorPane } from '../../ide/workbench/contrib/scenario_lab/editor_pane';
import { createNodeStudioFixture } from '../helpers/node_studio_fixture';
import { ScriptedAssistant } from '../helpers/scripted_assistant';
import { check } from '../helpers/studio_driver';
import { submitAssistantText } from '../helpers/studio_assistant_composer';

test('Studio assistant live test debugging shares the stopped target with the ordinary Scenario Lab', async t => {
	const r: Record<string, any> = {};
	const ordinaryInspected = Promise.withResolvers<void>();
	const probeScope = (discover: any) => discover.roots.flatMap((root: any) => root.modules).flatMap((module: any) => module.cases).find((item: any) => item.name === 'codex_probe').scope;
	const assistant = new ScriptedAssistant([async turn => {
		r.start = await turn.value('studio_debug_test', { scope: probeScope(await turn.value('studio_list_tests', {})) });
		const run = r.start.run;
		r.entry = await turn.value('studio_wait_test_debugger', { run });
		const source = (await turn.value('studio_list_test_debug_sources', { run })).sources.find((source: any) => source.path === r.start.cases[0].test.resource.path).source;
		r.source = await turn.value('studio_read_test_debug_source', { run, source });
		r.points = await turn.value('studio_set_test_breakpoints', { run, source, lines: [7, 12] });
		r.breakpoint = await turn.value('studio_resume_test_debugger', { run, revision: r.entry.revision, mode: 'continue' });
		r.into = await turn.value('studio_resume_test_debugger', { run, revision: r.breakpoint.revision, mode: 'into' });
		r.inspect = await turn.value('studio_inspect_test_stop', { run, revision: r.into.revision });
		r.stack = await turn.value('studio_read_test_stack', { stack: r.inspect.stack.reference, start: 0, count: 100 });
		const scopes = await turn.value('studio_read_test_frame_scopes', { frame: r.stack.frames[0].reference });
		r.locals = await turn.value('studio_read_test_values', { reference: scopes.scopes.find((scope: any) => scope.kind === 'locals').reference, start: 0, count: 100 });
		// The user inspects the same stop in the ordinary UI before this provider steps on.
		await ordinaryInspected.promise;
		r.over = await turn.value('studio_resume_test_debugger', { run, revision: r.into.revision, mode: 'over' });
		r.out = await turn.value('studio_resume_test_debugger', { run, revision: r.over.revision, mode: 'out' });
		await turn.value('studio_set_test_breakpoints', { run, source, lines: [] });
		r.finish = await turn.value('studio_resume_test_debugger', { run, revision: r.out.revision, mode: 'continue' });
		r.result = await turn.value('studio_wait_test_run', { run });
		turn.say(`Debugged the isolated test; case ${r.result.state}.`);
	}, async turn => {
		const next = await turn.value('studio_debug_test', { scope: probeScope(await turn.value('studio_list_tests', {})) });
		await turn.value('studio_wait_test_debugger', { run: next.run });
		await turn.hold();
	}], { handle: {
		// This provider ends the running turn when asked to stop.
		interrupt: (_command, assistant) => { assistant.active!.complete('interrupted'); return undefined; },
	} });
	const f = await createNodeStudioFixture(t, { assistant });
	const { ide, until, press, frame, harness, cycles, runPaletteCommand } = f;
	await f.waitForTestFrame();
	await press('ControlRight', 'ShiftRight'); await runPaletteCommand('Run: Pause');
	ide.scenarioRuns.refreshSources();
	const module = ide.scenarioRuns.collection.roots[0].children[0];
	harness.openLuaSource(module.resource.path);
	const document = harness.getActiveEditorDocument().model;
	const source = `local shared = { value = 0 }
test_global = shared
local child<const> = function(amount)
 shared.value = amount
 shared.value = shared.value + 1
 return shared.value
end
return { kind = 'unit',
 setup = function() shared.value = 10 end,
 teardown = function(t) t:log('cleanup') end,
 tests = { codex_probe = function()
  local result = child(20)
  shared.value = result + 1
  assert(shared.value == 22)
 end },
}`;
	document.pushEditOperations([{ offset: 0, deleteLength: document.buffer.length, text: source }]);
	const remove = ide.scenarioRuns.onDidChangeRun(event => {
		if (event.type !== 'started') return;
		remove(); document.pushEditOperations([{ offset: 0, deleteLength: document.buffer.length, text: source.replace('child(20)', 'child(500)') }]);
	});
	const position = cycles(), media = ide.sources.currentBlua32Media;
	await runPaletteCommand('View: Codex Assistant');
	await submitAssistantText(f, 'Debug codex_probe on its own test target. Set a compiled-source breakpoint, step into child, inspect amount, then step and finish.');
	await until(() => ide.scenarioRuns.debugger?.reason === 'step' && r.locals !== undefined, 'the assistant reaches the source step on the isolated physical test');
	const debug = ide.scenarioRuns.debugger!, revision = debug.revision;
	await runPaletteCommand('Scenario Lab: Open');
	await runPaletteCommand('Scenario Lab: Inspect Stopped Test'); await frame();
	const pane = ide.editor.editorParts.activeGroup.panes.activePane;
	if (!(pane instanceof ScenarioLabEditorPane)) throw new Error('Scenario Lab required');
	const model = pane.targetInspection.model!;
	check(model.inspection.state.target === debug.id && model.inspection.state.role === 'live-test', 'ordinary UI borrows exactly the assistant-controlled test stop');
	await press('ArrowRight'); await press('ArrowDown');
	check(model.tree.rows[model.tree.selectionIndex].element.value === `${module.resource.path}:4:2`, 'source-stepped frame visible in ordinary inspector');
	await press('Enter'); await frame(); await press('Escape');
	await press('ArrowRight'); await press('ArrowDown'); await press('ArrowRight');
	check(model.tree.rows.some(node => node.element.label === 'amount [string]' && node.element.value === '20'), 'ordinary inspector sees same actual local as the assistant, not later editor text');
	await frame();
	const borrowed = model.inspection;
	check(debug.revision === revision, 'opening, expanding and reading never executes a test grant');
	ordinaryInspected.resolve();
	await until(() => assistant.turns.length === 1 && ide.editor.assistant.state === 'ready', 'the assistant finishes stepping the same target');
	check(!borrowed.available && pane.targetInspection.model === undefined, 'assistant resume retires UI frame and value borrows');
	check(ide.scenarioRuns.results.runs[0].state === 'passed', 'assistant-controlled test really completed');
	await runPaletteCommand('View: Codex Assistant'); await frame();

	// Independent ordinary UI workflow: no tools or debugger methods are invoked by the driver.
	document.pushEditOperations([{ offset: 0, deleteLength: document.buffer.length, text: source }]);
	await runPaletteCommand('Scenario Lab: Open');
	const lab = ide.editor.editorParts.activeGroup.model.activeTab; if (lab.kind !== 'scenario_lab') throw new Error('Scenario Lab input required');
	const caseIndex = lab.view.testPane.rows.findIndex(row => row.kind === 'test' && row.test.caseName === 'codex_probe');
	check(caseIndex >= 0, 'named case visible');
	const list = lab.view.testPane.layout;
	await f.click({ left: list.contentLeft + 40, right: list.contentLeft + 100,
		top: list.contentTop + caseIndex * list.rowHeight, bottom: list.contentTop + (caseIndex + 1) * list.rowHeight });
	await runPaletteCommand('Scenario Lab: Debug Selected Test Case');
	await until(() => ide.scenarioRuns.debugger?.reason === 'entry', 'ordinary Debug admits one case and stops before bind');
	await runPaletteCommand('Scenario Lab: Compiled Test Sources and Breakpoints');
	await f.clipboard.writeText(module.resource.path); await press('ControlLeft', 'KeyV'); await press('Enter');
	await f.clipboard.writeText('local result = child(20)'); await press('ControlLeft', 'KeyV'); await press('Enter');
	await runPaletteCommand('Scenario Lab: Continue Test');
	await until(() => ide.scenarioRuns.debugger?.reason === 'breakpoint', 'ordinary compiled breakpoint stops the test');
	await frame();
	await runPaletteCommand('Scenario Lab: Step Into Test');
	await until(() => ide.scenarioRuns.debugger?.reason === 'step', 'ordinary Step Into reaches child');
	await runPaletteCommand('Scenario Lab: Inspect Stopped Test');
	await press('ArrowRight'); await press('ArrowDown'); await press('ArrowRight'); await press('ArrowDown'); await press('ArrowRight');
	const ordinary = pane.targetInspection.model!;
	check(ordinary.tree.rows.some(node => node.element.label === 'amount [string]' && node.element.value === '20'), 'ordinary Debug/Breakpoint/Into/Inspect uses the same actual inspection core');
	await frame();
	await runPaletteCommand('Scenario Lab: Step Over Test');
	await until(() => ide.scenarioRuns.debugger?.stopped === true, 'ordinary Step Over stops');
	check(!ordinary.inspection.available, 'ordinary resume also expires its old stack');
	await runPaletteCommand('Scenario Lab: Continue Test');
	await until(() => !ide.scenarioRuns.active, 'ordinary Continue really finishes');
	check(ide.scenarioRuns.results.runs[0].state === 'passed', 'ordinary debug run passes');

	await runPaletteCommand('View: Codex Assistant');
	await submitAssistantText(f, 'Start another debug case and wait at its admission stop.');
	await until(() => ide.scenarioRuns.debugger?.reason === 'entry', 'second prompt owns another paused debug run');
	const last = ide.scenarioRuns.results.liveRun!, inspector = ide.scenarioRuns.debugger!.inspect();
	const chat = ide.editor.editorParts.activeGroup.model.activeTab; if (chat.kind !== 'assistant') throw new Error('Assistant required');
	await f.click(chat.turnActions.items.find(item => item.command === 'assistant.stop')!.bounds);
	check(!inspector.available, 'visible conversation Stop expires the run borrow synchronously');
	await until(() => ide.editor.assistant.state === 'ready' && !ide.scenarioRuns.active, 'Stop completes provider interruption and bounded test cleanup');
	check(last.state === 'cancelled', 'Stop cancels only its owned test run');
	check(cycles() === position && ide.sources.currentBlua32Media === media && document.dirty, 'no debug operation ran, installed or saved the authoring cart');

	assistant.verify();
	assert.equal(assistant.connects, 1); assert.equal(assistant.commands.filter(command => command.type === 'start').length, 2);
	assert.equal(assistant.commands.filter(command => command.type === 'interrupt').length, 1);
	assert.equal(r.start.mode, 'debug'); assert.equal(r.entry.reason, 'entry');
	assert.equal(r.source.text, source);
	assert.deepEqual(r.points.breakpoints.map((point: any) => point.status), ['no-statement', 'bound']);
	assert.equal(r.breakpoint.reason, 'breakpoint');
	for (const step of ['into', 'over', 'out']) assert.equal(r[step].reason, 'step');
	assert.equal(r.inspect.heap, 'stopped'); assert.equal(r.stack.frames[0].line, 4);
	assert.equal(r.locals.entries.find((entry: any) => entry.key.display === 'amount').value.display, '20');
	assert.equal(r.finish.status, 'finished'); assert.equal(r.result.state, 'passed');
});
