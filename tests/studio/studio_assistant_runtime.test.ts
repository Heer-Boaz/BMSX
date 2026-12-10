import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';
import { createNodeStudioFixture } from '../helpers/node_studio_fixture';
import { ScriptedAssistant } from '../helpers/scripted_assistant';
import { check } from '../helpers/studio_driver';

test('Studio assistant inspects the real paused cartridge and nested object values, and sees the native game frame', async t => {
	const values: any[] = [];
	let image: readonly string[] | undefined;
	const assistant = new ScriptedAssistant([async turn => {
		const read = (reference: string) => turn.value('studio_read_runtime_values', { reference, start: 0, count: 2000 });
		const status = await turn.value('studio_runtime_status', {}); values.push(status);
		values.push(await turn.value('studio_pause_runtime', { target: status.target }));
		const inspection = await turn.value('studio_inspect_runtime', { target: status.target }); values.push(inspection);
		const globals = await read(inspection.scopes.find((scope: { domain: number }) => scope.domain === 0).reference); values.push(globals);
		values.push(await read(globals.entries.find((entry: { key: { display: string } }) => entry.key.display === 'studio_test_actor').value.reference));
		const capture = await turn.call('studio_capture_game', { target: status.target });
		assert.equal(capture.success, true, capture.text);
		values.push(JSON.parse(capture.text)); image = capture.images;
		turn.say('The paused frame shows the test actor.');
	}]);
	const f = await createNodeStudioFixture(t, { assistant });
	const { ide, runtime, frame, until, press, cycles } = f;
	await f.waitForTestFrame();
	f.harness.openLuaSource('cart.lua'); await frame();
	const model = f.harness.getActiveEditorDocument().model;
	model.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- uninstalled source, not runtime state\n' }]);
	await f.runPaletteCommand('View: Codex Assistant');
	const view = ide.editor.editorParts.activeGroup.model.activeTab; if (view.kind !== 'assistant') throw new Error('Assistant pane required');
	// A requested pause publishes its stopped frame at the active tick's video boundary. The tool
	// pause keeps that stop, and every read below is measured from it.
	await f.runMenuCommand('pause');
	await until(() => ide.inspection.canInspect, 'runtime tools: the requested pause publishes its stopped frame');
	const position = cycles(), videoTick = runtime.frameScheduler.lastTickSequence, heap = runtime.machine.cpu.luaHeap.usedBytes(), version = model.version;
	const media = ide.sources.currentBlua32Media, conversation = ide.editor.assistant;
	await f.click(view.composerBounds);
	await f.clipboard.writeText('Pause and inspect the real world and one object, then show the game frame. Do not execute Lua or modify source.');
	await press('ControlLeft', 'KeyV'); await press('ControlLeft', 'Enter');
	await until(() => conversation.state === 'ready' && conversation.entries.some(entry => entry.kind === 'assistant'), 'runtime tools: real tool round trip');
	check(cycles() === position && runtime.frameScheduler.lastTickSequence === videoTick && runtime.machine.cpu.luaHeap.usedBytes() === heap,
		'runtime tool reads do not execute the guest or allocate guest values');
	check(f.execution.userPaused && model.version === version && ide.sources.currentBlua32Media === media,
		'runtime tools retain user pause and leave unsaved source/installed media alone');
	await frame();
	const game = await f.presenter.captureGameFrame();
	const sha256 = createHash('sha256').update(game.pixels).digest('hex'), sequence = f.presenter.gameFrameSequence;
	const target = ide.inspection.target;

	// With no editor attached, actual execution (not pane detachment) must revoke borrows.
	await press('ControlRight', 'ShiftRight'); await frame();
	check(!ide.editor.isActive && f.execution.userPaused, 'closing Studio keeps the explicit tool pause');
	await until(() => f.tasks.ready, 'runtime tools: drain background history work');
	const inspection = ide.inspection.open(), reference = inspection.scopes.find(scope => scope.domain === 0)!.reference!;
	inspection.read(reference, 0, 1);
	f.execution.requestExecution(true);
	await until(() => cycles() > position, 'runtime tools: execute with the editor closed');
	assert.throws(() => inspection.read(reference, 0, 1), /expired/, 'actual execution retires borrows without a visible IDE pane');
	for (let index = 0; index < 4; index++) await frame();
	await until(() => f.tasks.ready, 'runtime tools: record frames for rewind');
	ide.inspection.pause();
	const beforeRewind = ide.inspection.open(), oldReference = beforeRewind.scopes[0].reference!;
	f.rewind.stepFrame(-1);
	await until(() => !f.rewind.seeking && f.tasks.ready, 'runtime tools: rewind reaches a stopped target');
	assert.throws(() => beforeRewind.read(oldReference, 0, 1), /expired/, 'restore retires borrows');
	check(f.rewind.active && ide.inspection.canInspect, 'the paused historical target is inspectable');
	const historical = ide.inspection.open(), historicalReference = historical.scopes[0].reference!;
	historical.read(historicalReference, 0, 1);
	f.rewind.stepFrame(1);
	await until(() => !f.rewind.seeking && f.tasks.ready, 'runtime tools: recorded forward frame completes');
	assert.throws(() => historical.read(historicalReference, 0, 1), /expired/, 'recorded forward execution also retires historical borrows');
	check(ide.fault.faultSnapshot === null, 'no fault while rewinding');

	assistant.verify();
	assert.equal(values[0].target, target); assert.equal(values[2].cycles, position); assert.equal(values[2].videoTick, videoTick);
	assert.deepEqual(values[2].coverage, { globals: 'installed-bindings', stack: 'current-cpu' });
	assert.ok(values[4].entries.some((entry: any) => entry.key.display === 'id'));
	assert.ok(values[4].entries.some((entry: any) => entry.key.display === '_components' && entry.value.kind === 'table'));
	assert.equal(image!.length, 1);
	const png = PNG.sync.read(Buffer.from(image![0].slice(image![0].indexOf(',') + 1), 'base64'));
	assert.equal(png.width, game.width); assert.equal(png.height, game.height);
	assert.equal(createHash('sha256').update(png.data).digest('hex'), sha256, 'the assistant receives the native game texture, not the Studio screenshot');
	assert.equal(values[5].view, 'completed-game-before-crt-and-host-overlays');
	assert.equal(values[5].observation.cycles, position);
	assert.equal(values[5].published.presentationSequence, sequence);
	assert.ok(values[5].published.cycles <= position);
	assert.ok(values[5].published.videoTick <= videoTick);
});
