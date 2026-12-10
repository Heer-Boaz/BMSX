import test from 'node:test';
import assert from 'node:assert/strict';
import { valueInteger } from '../../machine/ts/machine/cpu/value';
import { showEditorMessage } from '../../ide/common/feedback_state';
import { createNodeStudioFixture } from '../helpers/node_studio_fixture';
import { ScriptedAssistant, type ScriptedTurn } from '../helpers/scripted_assistant';
import { check } from '../helpers/studio_driver';
import { submitAssistantText } from '../helpers/studio_assistant_composer';

test('Studio assistant executes, continues and stops BIOS Lua evaluation in the Terminal', async t => {
	const r: Record<string, any> = {};
	let target: string;
	const evaluate = (turn: ScriptedTurn, context: string, source: string) =>
		turn.call('studio_evaluate_lua', { target, context, source });
	const value = (result: { success: boolean; text: string }) => { assert.equal(result.success, true, result.text); return JSON.parse(result.text); };
	const assistant = new ScriptedAssistant([async turn => {
		target = (await turn.value('studio_runtime_status', {})).target;
		r.evaluate = value(await evaluate(turn, 'session', 'counter = 40; print("from Codex"); return counter, nil, false, pcall(function() return counter + 2, nil, false end)'));
		r.status = await turn.value('studio_terminal_status', { target });
		r.continue = await turn.value('studio_control_lua', { target, evaluation: r.evaluate.id, action: 'continue' });
		r.error = value(await evaluate(turn, 'session', 'counter = 43; error("expected terminal error")'));
		r.read = value(await evaluate(turn, 'session', 'local world = getglobal("cartlib__world__world"); world.terminal_probe = 88; setglobal("terminal_probe", 43); return counter, getglobal("terminal_probe"), world.terminal_probe, type(getglobal("new_game"))'));
		r.syntax = value(await evaluate(turn, 'session', 'local x = ;'));
		r.cart = value(await evaluate(turn, 'cart', 'counter = 100; cartlib__world__world.terminal_probe = 89; return counter, cartlib__world__world.terminal_probe, type(new_game), load("return counter + 1, nil, false")()'));
		r.cartError = value(await evaluate(turn, 'cart', 'counter = counter + 5; error("cart error")'));
		r.isolation = value(await evaluate(turn, 'session', 'return counter, getglobal("counter"), string.find("abcd", "bc")'));
		r.wrongContext = await evaluate(turn, 'frame', 'counter');
	}, async turn => {
		await evaluate(turn, 'session', 'while true do end');
	}, async turn => {
		r.retained = await turn.value('studio_terminal_status', { target });
		r.stale = await turn.call('studio_control_lua', { target, evaluation: r.evaluate.id, action: 'continue' });
	}], { handle: {
		// This provider ends the running turn when asked to stop.
		interrupt: (_command, assistant) => { assistant.active!.complete('interrupted'); return undefined; },
	} });
	const f = await createNodeStudioFixture(t, { assistant });
	const { ide, runtime, frame, until, cycles, press } = f;
	await f.waitForTestFrame();
	f.harness.openLuaSource('cart.lua'); await frame();
	const source = f.harness.getActiveEditorDocument().model;
	source.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- terminal must not install source\n' }]);
	const version = source.version, media = ide.sources.currentBlua32Media;
	await f.runPaletteCommand('View: Codex Assistant');
	const view = ide.editor.editorParts.activeGroup.model.activeTab; if (view.kind !== 'assistant') throw new Error('Assistant pane required');
	const conversation = ide.editor.assistant, terminal = ide.luaEvaluation;
	await f.runMenuCommand('pause');
	const repl = { contextId: ide.sources.currentBlua32Media.system!.sourceContextId, path: 'shell/repl.lua' };
	const line = ide.sources.catalog.resolveLuaSource(repl)!.record.src.split('\n').findIndex(text => text.includes('return protect(chunk)')) + 1;
	check(line > 0, 'installed firmware has the protected invocation breakpoint');
	ide.debugger.breakpoints.toggle(repl, line);
	await submitAssistantText(f, 'Execute Lua, continue after the breakpoint, inspect the result and test errors without changing cart source.');
	await until(() => ide.debugger.source.stop !== undefined && terminal.active !== undefined, 'terminal tools: actual BIOS breakpoint');
	check(terminal.active!.result === undefined, 'breakpoint retains the actual call');
	ide.debugger.breakpoints.toggle(repl, line);
	await until(() => assistant.turns.length === 1 && conversation.state === 'ready', 'terminal tools: the assistant receives pause, continues and finishes');
	const guest = ide.guest;
	check(guest.global('terminal_probe') === valueInteger(43) && guest.global('counter') === valueInteger(105)
		&& guest.readStringMember(guest.global('cartlib__world__world'), 'terminal_probe') === valueInteger(89),
		'conversation Lua writes the real global register and the existing cart world object');
	check(source.version === version && ide.sources.currentBlua32Media === media && f.execution.userPaused,
		'Terminal neither saves nor installs source, and retains independent pause');
	const stopped = cycles();
	for (let i = 0; i < 6; i++) await frame();
	check(cycles() === stopped, 'Lua completion does not continue gameplay');
	const queued = terminal.evaluate('counter = 900', 'cart'), lifetime = new AbortController();
	const waiting = terminal.waitForStop(queued, lifetime.signal);
	lifetime.abort();
	await assert.rejects(waiting, { name: 'AbortError' }, 'queued cancellation reports request retirement');
	await f.tasks.join();
	check(queued.result!.status === 'interrupted' && cycles() === stopped, 'cancellation revokes actual queued CPU admission');
	await f.runPaletteCommand('View: Codex Assistant');
	await submitAssistantText(f, 'Run until I press Stop.');
	await until(() => terminal.active !== undefined && terminal.canToggleExecution && cycles() > stopped,
		'terminal tools: real infinite guest call is running');
	const operation = terminal.active!;
	const stop = view.turnActions.items.find(item => item.command === 'assistant.stop')!;
	// Deterministically expire a real status row during hover, before mouse-down.
	// The display itself stays the same size; actionability must track the target.
	showEditorMessage('Terminal running', 'info', 1);
	await frame(); await frame();
	showEditorMessage('Terminal running', 'info', runtime.timing.frameDurationMs * 0.5 / 1000);
	await f.click(stop.bounds);
	check(terminal.paused && (conversation.state === 'stopping' || conversation.state === 'ready'),
		`visible Stop synchronously suspends its owned call: ${JSON.stringify({ state: conversation.state, status: operation.status,
			view: ide.editor.editorParts.activeGroup.model.activeTab.kind, revision: f.execution.revision, owned: operation.executionRevision, version: operation.controlVersion })}`);
	await until(() => conversation.state === 'ready' && terminal.paused, 'terminal tools: visible Stop suspends guest work');
	const pausedAt = cycles();
	for (let i = 0; i < 6; i++) await frame();
	check(cycles() === pausedAt && operation.result === undefined && terminal.active === operation && !terminal.canEvaluate,
		'Stop retains frames/mutations and never fabricates completion or admits a second call');
	await submitAssistantText(f, 'Read the suspended Terminal and try a stale evaluation handle.');
	await until(() => assistant.turns.length === 3 && conversation.state === 'ready', 'terminal tools: new conversation turn observes retained execution');
	check(terminal.active === operation && terminal.paused, 'new prompt cannot implicitly discard the suspended call');
	await f.runPaletteCommand('View: Game'); await frame();
	await f.runMenuCommand('reboot');
	await press('Enter'); // Explicitly accept the ordinary dirty-source Save and Reboot prompt.
	await until(() => operation.result !== undefined, 'terminal tools: explicit reboot ends pending observer');
	check(operation.result!.status === 'interrupted', 'reset is reported as interruption, not success');

	assistant.verify();
	assert.equal(assistant.connects, 1, 'context changes need no extra provider connection');
	assert.equal(assistant.commands.filter(command => command.type === 'interrupt').length, 1);
	assert.equal(r.evaluate.status, 'paused');
	assert.equal(r.status.active.status, 'paused');
	assert.equal(r.continue.status, 'completed'); assert.deepEqual(r.continue.values, ['40', 'nil', 'false', 'true', '42', 'nil', 'false']);
	assert.equal(r.continue.outputTruncated, false);
	assert.deepEqual(r.continue.output, ['from Codex']);
	assert.equal(r.error.status, 'lua-error');
	assert.deepEqual(r.read.values, ['43', '43', '88', 'function']);
	assert.equal(r.syntax.status, 'lua-error');
	assert.deepEqual(r.cart.values, ['100', '89', 'function', '101', 'nil', 'false']);
	assert.equal(r.cart.context, 'cart');
	assert.equal(r.cartError.status, 'lua-error');
	assert.deepEqual(r.isolation.values, ['43', '105', '2', '3']);
	assert.equal(r.wrongContext.success, false); assert.match(r.wrongContext.text, /use studio_evaluate_frame/);
	assert.equal(r.retained.active.status, 'paused'); assert.equal(r.retained.canEvaluate, false);
	assert.equal(r.retained.canControl, true);
	assert.equal(r.stale.success, false); assert.match(r.stale.text, /no longer active/);
});
