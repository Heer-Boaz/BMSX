import test from 'node:test';
import assert from 'node:assert/strict';
import { createNodeStudioFixture } from '../helpers/node_studio_fixture';
import { ScriptedAssistant } from '../helpers/scripted_assistant';
import { check } from '../helpers/studio_driver';
import { submitAssistantText } from '../helpers/studio_assistant_composer';

test('Studio assistant binds installed breakpoints, source-steps and cancels its real Continue', async t => {
	const r: Record<string, any> = {};
	let line = 0, target: string;
	const assistant = new ScriptedAssistant([async turn => {
		target = (await turn.value('studio_runtime_status', {})).target;
		const source = (await turn.value('studio_list_debug_sources', { target })).find((item: any) => item.domain === 0 && item.path === 'cartlib/world/world.lua').source;
		r.installed = await turn.value('studio_read_debug_source', { source });
		const lines: string[] = r.installed.text.split('\n');
		line = lines.findIndex(line => line.includes('views[definition_id] = created')) + 1;
		r.breakpoints = await turn.value('studio_set_breakpoints', { source, lines: [line, lines.indexOf('') + 1] });
		r.evaluate = await turn.value('studio_evaluate_lua', { target, context: 'session',
			source: 'local world = getglobal("cartlib__world__world"); return world.active_definition_view("codex-debugger-probe")' });
		const inspection = await turn.value('studio_inspect_runtime', { target });
		r.stack = await turn.value('studio_read_runtime_stack', { inspection: inspection.inspection, start: 0, count: 20 });
		r.into = await turn.value('studio_resume_debugger', { target, mode: 'into' });
		const stepped = await turn.value('studio_inspect_runtime', { target });
		r.steppedStack = await turn.value('studio_read_runtime_stack', { inspection: stepped.inspection, start: 0, count: 20 });
		r.over = await turn.value('studio_resume_debugger', { target, mode: 'over' });
		r.clear = await turn.value('studio_set_breakpoints', { source, lines: [] });
		r.out = await turn.value('studio_resume_debugger', { target, mode: 'out' });
		r.terminal = await turn.value('studio_terminal_status', { target });
		r.expired = await turn.call('studio_read_frame_scopes', { frame: r.steppedStack.frames[0].reference });
		r.after = await turn.value('studio_runtime_status', {});
		turn.say(`Step Over: ${r.over.reason}; Step Out: ${r.out.reason}. Breakpoints cleared.`);
	}, async turn => {
		await turn.call('studio_resume_debugger', { target, mode: 'continue' });
	}], { handle: {
		// This provider ends the running turn when asked to stop.
		interrupt: (_command, assistant) => { assistant.active!.complete('interrupted'); return undefined; },
	} });
	const f = await createNodeStudioFixture(t, { assistant });
	const { ide, runtime, frame, until, cycles, harness } = f;
	await f.waitForTestFrame();
	const resource = { contextId: ide.sources.currentBlua32Media.cartridge!.sourceContextId, path: 'cartlib/world/world.lua' };
	const installed = ide.sources.catalog.resolveLuaSource(resource)!.record.src;
	harness.openLuaSource(resource.path); await frame();
	const model = harness.getActiveEditorDocument().model;
	model.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- dirty editor is NOT the source being debugged\n' }]);
	const version = model.version, media = ide.sources.currentBlua32Media;
	await f.runPaletteCommand('View: Codex Assistant'); await f.runMenuCommand('pause');
	await submitAssistantText(f, 'Use installed source to set a real cart breakpoint, call active_definition_view, source-step, then complete the call and clear the breakpoint.');
	await until(() => ide.debugger.source.stop !== undefined && ide.luaEvaluation.active !== undefined, 'debugger tools: assistant-set breakpoint hits actual cart method');
	const evaluation = ide.luaEvaluation.active!, stoppedAt = cycles();
	check(ide.debugger.breakpoints.readInstallation(resource, 0).some(point => point.status === 'bound'),
		'tool breakpoints bind to the actual installed source image');
	await until(() => assistant.turns.length === 1 && ide.editor.assistant.state === 'ready', 'debugger tools: source stepping and return finish');
	check(ide.luaEvaluation.lastResult === evaluation && evaluation.result?.status === 'completed', 'debugger source controls complete the SAME Terminal call');
	check(ide.debugger.breakpoints.readInstallation(resource, 0).length === 0, 'the assistant clears the requested installed-source breakpoints');
	check(model.version === version && model.dirty && media === ide.sources.currentBlua32Media && f.execution.userPaused,
		'source debugging preserves dirty source, installed code and independent pause');
	const completedAt = cycles(); for (let i = 0; i < 6; i++) await frame();
	check(cycles() === completedAt, 'control boundary does not run the suspended game');
	await f.runPaletteCommand('View: Codex Assistant'); await frame();
	await submitAssistantText(f, 'Continue until I press Stop.');
	await until(() => ide.debuggerExecution.active !== undefined, 'debugger tools: conversation owns ongoing Continue');
	const operation = ide.debuggerExecution.active!;
	await until(() => cycles() > completedAt + runtime.timing.cpuHz / 60, 'debugger tools: Continue actually runs game behind chat');
	const view = ide.editor.editorParts.activeGroup.model.activeTab; if (view.kind !== 'assistant') throw new Error('Assistant pane required');
	await f.click(view.turnActions.items.find(item => item.command === 'assistant.stop')!.bounds);
	check(operation.outcome?.reason === 'cancelled' || operation.result?.reason === 'cancelled',
		`visible Stop dispatches before waiting for provider completion: assistant=${ide.editor.assistant.state}, active=${ide.debuggerExecution.active === operation}, outcome=${operation.outcome?.reason}, result=${operation.result?.reason}`);
	await until(() => ide.editor.assistant.state === 'ready' && ide.debuggerExecution.active === undefined, 'debugger tools: visible Stop settles owned continuation');
	check(operation.result?.status === 'interrupted' && operation.result.reason === 'cancelled', 'conversation Stop pauses only its own run');
	const cancelledAt = cycles(); for (let i = 0; i < 6; i++) await frame();
	check(cycles() === cancelledAt && f.execution.userPaused, 'cancelled source run cannot keep the scheduler alive');

	assistant.verify();
	assert.equal(assistant.connects, 1);
	assert.equal(assistant.commands.filter(command => command.type === 'start').length, 2);
	assert.equal(assistant.commands.filter(command => command.type === 'interrupt').length, 1);
	assert.equal(r.installed.text, installed);
	assert.equal(r.evaluate.status, 'paused');
	assert.deepEqual(r.breakpoints.breakpoints.map((point: any) => point.status), ['no-statement', 'bound']);
	assert.equal(r.stack.frames[0].line, line);
	assert.equal(r.steppedStack.frames[0].line, line + 1);
	for (const id of ['into', 'over']) { assert.equal(r[id].reason, 'step'); assert.equal(r[id].status, 'stopped'); }
	assert.equal(r.into.before.cycles, stoppedAt);
	assert.equal(r.out.reason, 'control-boundary');
	assert.equal(r.terminal.lastResult.id, r.evaluate.id);
	assert.equal(r.terminal.lastResult.status, 'completed');
	assert.equal(r.expired.success, false); assert.match(r.expired.text, /expired/); assert.deepEqual(r.clear.breakpoints, []);
	assert.equal(r.after.operationActive, false); assert.equal(r.after.debugger.canContinue, true);
	assert.equal(r.after.userPaused, true); assert.ok(cancelledAt > completedAt);
});
