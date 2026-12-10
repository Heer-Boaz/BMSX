import test from 'node:test';
import assert from 'node:assert/strict';
import { createNodeStudioFixture } from '../helpers/node_studio_fixture';
import { ScriptedAssistant } from '../helpers/scripted_assistant';
import { check } from '../helpers/studio_driver';
import { submitAssistantText } from '../helpers/studio_assistant_composer';

test('Studio assistant frame navigation completes, preserves history and stops through the conversation', async t => {
	const receipts: Record<string, any> = {};
	const assistant = new ScriptedAssistant([async turn => {
		const status = receipts.status = await turn.value('studio_runtime_status', {}), target = status.target;
		const initial = await turn.value('studio_inspect_runtime', { target });
		receipts.advance = await turn.value('studio_step_frames', { target, direction: 'forward', count: 4 });
		receipts.expired = await turn.call('studio_read_runtime_values', { reference: initial.scopes[0].reference, start: 0, count: 1 });
		receipts.fresh = await turn.value('studio_inspect_runtime', { target });
		receipts.values = await turn.value('studio_read_runtime_values', { reference: receipts.fresh.scopes[0].reference, start: 0, count: 10 });
		receipts.rewind = await turn.value('studio_step_frames', { target, direction: 'backward', count: 2 });
		receipts.image = JSON.parse((await turn.call('studio_capture_game', { target })).text);
		receipts.seek = await turn.value('studio_seek_history', { target, cycles: status.history.latestCycles });
		receipts.replay = await turn.value('studio_step_frames', { target, direction: 'forward', count: 4 });
		receipts.final = await turn.value('studio_runtime_status', {});
		turn.say('Replayed to the recording end; you are paused.');
	}, async turn => {
		const { target } = await turn.value('studio_runtime_status', {});
		await turn.call('studio_step_frames', { target, direction: 'forward', count: 100000 });
	}], { handle: {
		// This provider ends the running turn when asked to stop.
		interrupt: (_command, assistant) => { assistant.active!.complete('interrupted'); return undefined; },
	} });
	const f = await createNodeStudioFixture(t, { assistant });
	const { ide, runtime, frame, until, cycles } = f;
	await f.waitForTestFrame();
	f.harness.openLuaSource('cart.lua'); await frame();
	const source = f.harness.getActiveEditorDocument().model;
	source.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- navigation must not install this source\n' }]);
	await f.runPaletteCommand('View: Codex Assistant');
	const view = ide.editor.editorParts.activeGroup.model.activeTab; if (view.kind !== 'assistant') throw new Error('Assistant pane required');
	// Studio holds the machine mid-frame; inspection needs a published stop. A requested pause
	// publishes its stopped frame at the active tick's video boundary, and navigation starts there.
	await f.runMenuCommand('pause');
	await until(() => ide.inspection.canInspect, 'navigation tools: the requested pause publishes its stopped frame');
	const before = { cycles: cycles(), videoTick: runtime.frameScheduler.lastTickSequence };
	const version = source.version, media = ide.sources.currentBlua32Media, conversation = ide.editor.assistant;
	await submitAssistantText(f, 'Inspect, advance four video frames, rewind two, capture the image, seek the original recording position and replay four. Leave me paused.');
	await until(() => conversation.state === 'ready' && conversation.entries.some(entry => entry.kind === 'assistant'), 'navigation tools: first workflow completes');
	const after = { cycles: cycles(), videoTick: runtime.frameScheduler.lastTickSequence };
	check(after.videoTick === before.videoTick + 4 && f.execution.userPaused && ide.frameNavigation.active === undefined,
		'the assistant completes four actual video boundaries and leaves explicit pause');
	check(ide.editor.editorParts.activeGroup.model.activeTab === view && ide.editor.isActive && source.version === version && ide.sources.currentBlua32Media === media,
		'navigation needs no view switch, UI click, save or install');
	check(ide.inspection.canInspect && f.rewind.active, 'the assistant can inspect the stopped historical target');
	for (let i = 0; i < 8; i++) await frame();
	check(cycles() === after.cycles, 'completion does not silently resume gameplay');

	await submitAssistantText(f, 'Advance a long batch until I press Stop.');
	await until(() => ide.frameNavigation.active !== undefined && cycles() > after.cycles, 'navigation tools: second turn has actual in-flight execution');
	const operation = ide.frameNavigation.active!;
	await f.click(view.turnActions.items.find(item => item.command === 'assistant.stop')!.bounds);
	await until(() => conversation.state === 'ready' && ide.frameNavigation.active === undefined, 'navigation tools: visible Stop retires the owned batch');
	const stopped = await operation.completion;
	check(stopped.status === 'interrupted' && stopped.reason === 'cancelled' && stopped.completedFrames > 0 && stopped.completedFrames < 100000,
		'Stop cancels a real partially executed batch, not just its provider request');
	const stoppedAt = cycles();
	for (let i = 0; i < 8; i++) await frame();
	check(cycles() === stoppedAt && f.execution.userPaused && ide.inspection.canInspect, 'cancelled navigation remains paused and inspectable');

	// Ordinary controls use the same owner; no assistant-specific button was added.
	const uiBefore = runtime.frameScheduler.lastTickSequence;
	await f.runPaletteCommand('Run: Next Frame');
	await until(() => ide.frameNavigation.active === undefined, 'navigation tools: ordinary Next Frame completes');
	check(runtime.frameScheduler.lastTickSequence === uiBefore + 1 && ide.editor.editorParts.activeGroup.model.activeTab.kind === 'actor_lab', 'ordinary command steps and opens Game View');
	const uiPresent = { cycles: cycles(), videoTick: runtime.frameScheduler.lastTickSequence };
	const retainedLatest = runtime.history.latestCycles;
	await f.runPaletteCommand('Run: Previous Frame');
	await until(() => ide.frameNavigation.active === undefined, 'navigation tools: ordinary Previous Frame completes');
	check(runtime.frameScheduler.lastTickSequence === uiBefore && f.execution.userPaused, 'ordinary previous frame reviews the preceding boundary');
	check(!ide.debuggerExecution.canResume('continue'), 'Continue is unavailable during ordinary history review');
	ide.editor.commands.execute('runtime.present');
	const presentOperation = ide.frameNavigation.active!;
	await until(() => ide.frameNavigation.active === undefined, 'navigation tools: ordinary Return to Present completes');
	const present = await presentOperation.completion;
	check(present.status === 'completed' && present.completedFrames === 0 && present.request.kind === 'finish-review'
		&& present.request.destination === 'present' && present.after.cycles === uiPresent.cycles && present.after.videoTick === uiPresent.videoTick,
		'ordinary Return to Present restores the recording end without an extra live frame');
	check(!f.rewind.active && runtime.history.latestCycles === retainedLatest && f.execution.userPaused && ide.debuggerExecution.canResume('continue'),
		'ordinary Return to Present preserves future, stays paused and enables Continue');
	await f.runPaletteCommand('Run: Previous Frame');
	await until(() => ide.frameNavigation.active === undefined, 'navigation tools: ordinary review reopens');
	const acceptedAt = { cycles: cycles(), videoTick: runtime.frameScheduler.lastTickSequence };
	await f.runPaletteCommand('Run: Use This Point');
	await until(() => ide.frameNavigation.active === undefined, 'navigation tools: ordinary Use This Point completes');
	check(cycles() === acceptedAt.cycles && runtime.frameScheduler.lastTickSequence === acceptedAt.videoTick,
		'ordinary Use This Point does not execute an extra live frame');
	check(!f.rewind.active && runtime.history.latestCycles === acceptedAt.cycles && runtime.history.latestCycles < retainedLatest
		&& f.execution.userPaused && ide.debuggerExecution.canResume('continue'),
		'ordinary Use This Point truncates future, stays paused and enables Continue');
	const target = ide.inspection.target;

	assistant.verify();
	assert.equal(assistant.commands.filter(command => command.type === 'start').length, 2);
	assert.equal(assistant.commands.filter(command => command.type === 'interrupt').length, 1);
	assert.deepEqual(receipts.advance.before, before);
	assert.deepEqual(receipts.advance.after, after);
	for (const id of ['advance', 'rewind', 'seek', 'replay']) {
		assert.equal(receipts[id].status, 'completed'); assert.equal(receipts[id].target, target);
	}
	assert.equal(receipts.expired.success, false); assert.match(receipts.expired.text, /expired/i);
	assert.equal(receipts.fresh.cycles, after.cycles);
	assert.ok(receipts.values.entries.length > 0);
	assert.equal(receipts.rewind.completedFrames, 2);
	assert.equal(receipts.rewind.after.videoTick, before.videoTick + 2);
	assert.equal(receipts.image.observation.cycles, receipts.rewind.after.cycles);
	assert.equal(receipts.seek.after.videoTick, before.videoTick);
	assert.deepEqual(receipts.replay.after, after);
	assert.equal(receipts.final.history.latestCycles, after.cycles, 'rewind/replay preserves the recorded future');
	assert.equal(receipts.final.userPaused, true);
	assert.equal(receipts.final.operationActive, false);
});
