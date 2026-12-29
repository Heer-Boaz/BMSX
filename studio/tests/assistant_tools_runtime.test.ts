import test from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { PNG } from 'pngjs';
import { asInteger } from 'bmsx-machine/machine/cpu/values/value';
import { captureRuntimeSaveState } from 'bmsx-machine/machine/runtime/save_state';
import { IO_INP_KEYS, IO_INP_KEY_WORD_COUNT, IO_INP_PADS, IO_INP_PAD_COUNT, IO_INP_PAD_STRIDE } from 'bmsx-spec/bmsx/io';
import { IO_WORD_SIZE } from 'bmsx-spec/bmsx/memory_map';
import { startStudio } from './helpers/studio_flow';

// Contract 16, runtime and Terminal tools: each tool is called directly on one running
// cart, and answers with what the machine shows. The debugger tools and the Terminal in
// a stopped frame are in debugger.test.ts.

test('runtime and Terminal tools on a running cart', async t => {
	const f = await startStudio(t, { cart: 'edit_restart_test' });
	const { tool, toolResult, until, frame, cycles } = f;
	const cart = (name: string) => asInteger(f.guest.global(name));
	await until(() => f.tasks.ready && cart('edit_restart_new_game_count') === 1, 'the cart reaches its main loop');
	const { target } = await tool('studio_runtime_status');
	const stands = async (message: string) => { const at = cycles(); for (let index = 0; index < 4; index++) await frame(); assert.equal(cycles(), at, message); };

	await t.test('studio_runtime_status and studio_pause_runtime', async () => {
		const running = await tool('studio_runtime_status');
		assert.deepEqual([running.target, running.paused, running.userPaused], [target, false, false]);
		const paused = await tool('studio_pause_runtime', { target });
		assert.deepEqual([paused.paused, paused.userPaused, paused.debuggerStopped], [true, true, false]);
		await stands('a paused cart does not run');
		assert.equal((await tool('studio_runtime_status')).cycles, cycles(), 'status reports the machine position');
	});

	await t.test('studio_resume_runtime plays a paused cart, but not a history review', async () => {
		await tool('studio_step_frames', { target, direction: 'backward', count: 1 });
		await assert.rejects(tool('studio_resume_runtime', { target }), /reviewing history/, 'a review is finished explicitly');
		await tool('studio_finish_history_review', { target, destination: 'present' });
		const resumed = await tool('studio_resume_runtime', { target });
		assert.deepEqual([resumed.paused, resumed.userPaused], [false, false]);
		const at = cycles();
		await until(() => cycles() > at, 'a resumed cart runs');
		const paused = await tool('studio_pause_runtime', { target });
		assert.deepEqual([paused.paused, paused.userPaused], [true, true]);
		await stands('the cart pauses again after resuming');
	});

	await t.test('studio_play records a chord on the selected pad and releases without an extra tick', async () => {
		f.ide.frameNavigation.controllerInput = f.input;
		const pads = () => Array.from({ length: IO_INP_PAD_COUNT }, (_, pad) => f.runtime.machine.memory.readIoU32(IO_INP_PADS + pad * IO_INP_PAD_STRIDE));
		const chord = { player: 2, moves: 'right a 2' };
		const at = cycles();
		await assert.rejects(tool('studio_play', { moves: 'a 2 wait 2 typo 1' }), /typo/);
		assert.equal(cycles(), at, 'reject the whole sequence before playing');
		const held = await tool('studio_play', chord);
		assert.deepEqual([held.status, held.completedFrames, held.videoTick - held.from], ['completed', 2, 2]);
		assert.deepEqual(pads(), [0, 0x8001, 0, 0]);
		await stands('the game stays paused with the last input on its lines');
		await tool('studio_play', { moves: 'wait 1' });
		assert.deepEqual(pads(), [0, 0, 0, 0]);
		await tool('studio_step_frames', { target, direction: 'backward', count: 2 });
		assert.deepEqual(pads(), [0, 0x8001, 0, 0]);
		await assert.rejects(tool('studio_play', chord), /history review/);
		await tool('studio_finish_history_review', { target, destination: 'present' });
		assert.deepEqual(pads(), [0, 0, 0, 0]);
	});

	await t.test('studio_play sends keyboard chords to the game only, and releases them', async () => {
		const { memory } = f.runtime.machine;
		const input = () => [
			Array.from({ length: IO_INP_KEY_WORD_COUNT }, (_, word) => memory.readIoU32(IO_INP_KEYS + word * IO_WORD_SIZE)),
			Array.from({ length: IO_INP_PAD_COUNT }, (_, pad) => memory.readIoU32(IO_INP_PADS + pad * IO_INP_PAD_STRIDE)),
		];
		const nothing = [[0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0]];
		const at = cycles();
		await assert.rejects(tool('studio_play', { moves: 'ShiftLeft Digit3 2 Shift Digit3 2' }), /Unknown button or key "Shift".*ShiftLeft/);
		await assert.rejects(tool('studio_play', { moves: 'a digit3 2' }), /Unknown button or key "digit3"/);
		await assert.rejects(tool('studio_play', { moves: 'A 2' }), /Unknown button or key "A"/);
		await assert.rejects(tool('studio_play', { moves: 'ShiftLeft Digit3' }), /frame count after "Digit3"/);
		await assert.rejects(tool('studio_play', { moves: '2 a 2' }), /Expected a button, key or wait, got "2"/);
		assert.equal(cycles(), at, 'reject the whole sequence before playing');

		assert.equal((await tool('studio_play', { moves: 'ShiftLeft Digit3 2' })).completedFrames, 2);
		assert.deepEqual(input(), [[0, 1 << 0, 0, 0, 0, 0, 0, 1 << 1], [0, 0, 0, 0]]);
		await tool('studio_play', { player: 2, moves: 'home Home a 2' });
		assert.deepEqual(input(), [[0, 0, 1 << 10, 0, 0, 0, 0, 0], [0, 0x10001, 0, 0]], 'home is the button, Home the key');
		await tool('studio_play', { moves: 'ControlLeft ShiftLeft ArrowRight 2 wait 1' });
		assert.deepEqual(input(), nothing, 'wait holds nothing');

		// On a real keyboard Ctrl+Shift+T changes Studio's font.
		const font = () => f.ide.editor.fontVariant, before = font();
		await tool('studio_play', { moves: 'ControlLeft ShiftLeft KeyT 2 wait 2' });
		assert.equal(font(), before);
		await f.press('ControlLeft', 'ShiftLeft', 'KeyT');
		assert.notEqual(font(), before);

		const abort = new AbortController();
		const operation = f.ide.frameNavigation.gameInput(1, ['a'], ['ShiftLeft'], 60, abort.signal);
		await until(() => operation.completedFrames > 0, 'the chord is held');
		abort.abort();
		await until(() => operation.result !== undefined, 'the cancelled chord ends');
		assert.equal(operation.result!.status, 'interrupted');
		await tool('studio_step_frames', { target, direction: 'forward', count: 1 });
		assert.deepEqual(input(), nothing, 'a cancelled chord is released');
	});

	await t.test('studio_evaluate_lua and studio_terminal_status', async () => {
		assert.equal((await tool('studio_terminal_status', { target })).canEvaluate, true);
		const { videoTick } = await tool('studio_runtime_status');
		const values = await tool('studio_evaluate_lua', { target, context: 'cart', source: 'return edit_restart_init_count + 41, "text", nil' });
		assert.deepEqual([values.status, values.values], ['completed', ['42', 'text', 'nil']], 'cart context reads cart globals');
		await tool('studio_evaluate_lua', { target, context: 'session', source: 'tool_session_value = 5' });
		assert.deepEqual((await tool('studio_evaluate_lua', { target, context: 'session', source: 'return tool_session_value' })).values, ['5'], 'the session keeps its own globals');
		const failed = await tool('studio_evaluate_lua', { target, context: 'cart', source: 'error("boom")' });
		assert.deepEqual([failed.status, failed.values], ['lua-error', ['boom']]);
		const status = await tool('studio_terminal_status', { target });
		assert.deepEqual([status.lastResult.id, status.lastResult.status], [failed.id, 'lua-error'], 'the Terminal remembers its last evaluation');
		assert.equal((await tool('studio_runtime_status')).videoTick, videoTick, 'an evaluation does not run the paused game on');
		await stands('an evaluation leaves the cart paused');
	});

	await t.test('studio_evaluate_lua reads loaded modules by their require path', async () => {
		const read = async (context: 'cart' | 'session', source: string) => (await tool('studio_evaluate_lua', { target, context, source })).values;
		assert.deepEqual(await read('cart', 'return type(require("value").get), require("cartlib/gx/display") == require("cartlib/gx/display.lua")'), ['function', 'true'],
			'a cart chunk names a module as the cartridge does, also as a file path');
		assert.deepEqual(await read('session', 'return type(require("value").get)'), ['function'], 'a session reads the same modules');
		const [missing] = await read('cart', 'return require("not/loaded")');
		assert.match(missing, /module 'not\/loaded' is not loaded by the running cartridge/);
		const assigned = await tool('studio_evaluate_lua', { target, context: 'cart', source: 'require = nil' });
		assert.equal(assigned.status, 'lua-error', 'require is not a cartridge global to replace');
		assert.deepEqual(await read('cart', 'return getglobal("require")'), ['nil'], 'require adds no cartridge global');
		await stands('module reads leave the cart paused');
	});

	await t.test('studio_control_lua pauses and continues a running evaluation', async () => {
		// Long enough to still run after the three host frames before the pause, each of
		// which can run two frames of the machine, at any instruction price.
		const evaluation = tool('studio_evaluate_lua', { target, context: 'cart', source: 'local n = 0 for i = 1, 2000000 do n = n + 1 end return n' });
		await frame();
		const { active } = await tool('studio_terminal_status', { target });
		const paused = await tool('studio_control_lua', { target, evaluation: active.id, action: 'pause' });
		assert.deepEqual([paused.id, paused.status, paused.values], [active.id, 'paused', []]);
		assert.equal((await evaluation).status, 'paused', 'the evaluation answers with its pause');
		await stands('a paused evaluation does not run');
		await assert.rejects(tool('studio_evaluate_lua', { target, context: 'cart', source: 'return 1' }), 'a paused evaluation is not replaced');
		const finished = await tool('studio_control_lua', { target, evaluation: active.id, action: 'continue' });
		assert.deepEqual([finished.status, finished.values], ['completed', ['2000000']]);
		await assert.rejects(tool('studio_control_lua', { target, evaluation: active.id, action: 'pause' }), 'a finished evaluation cannot be controlled');
	});

	await t.test('studio_inspect_runtime and studio_read_runtime_values read globals without running the cart', async () => {
		const at = cycles();
		const inspection = await tool('studio_inspect_runtime', { target });
		const globals = inspection.scopes.find((scope: any) => scope.domain === 0);
		const { entries } = await tool('studio_read_runtime_values', { reference: globals.reference, start: 0, count: 200 });
		const shown = Object.fromEntries(entries.map((entry: any) => [entry.key.display, entry.value.display]));
		assert.deepEqual([shown.edit_restart_init_count, shown.edit_restart_module_probe], ['1', '0']);
		assert.equal(cycles(), at);
	});

	await t.test('studio_capture_game returns the game picture', async () => {
		const capture = await toolResult('studio_capture_game', { target });
		assert.equal(capture.kind, 'image');
		const images = (capture as { images: readonly string[] }).images;
		assert.equal(images.length, 1);
		const png = PNG.sync.read(Buffer.from(images[0].slice(images[0].indexOf(',') + 1), 'base64'));
		assert.deepEqual([png.width, png.height], [320, 240], 'the cart set a 320x240 display');
	});

	await t.test('studio_step_frames, studio_seek_history and studio_finish_history_review move through recorded frames', async () => {
		const stale = await tool('studio_inspect_runtime', { target });
		const forward = await tool('studio_step_frames', { target, direction: 'forward', count: 2 });
		assert.deepEqual([forward.status, forward.completedFrames, forward.after.videoTick - forward.before.videoTick], ['completed', 2, 2]);
		assert.ok(forward.after.cycles > forward.before.cycles);
		await assert.rejects(tool('studio_read_runtime_stack', { inspection: stale.inspection, start: 0, count: 1 }), /expired/, 'an inspection ends when the cart runs');

		const back = await tool('studio_step_frames', { target, direction: 'backward', count: 1 });
		assert.deepEqual([back.completedFrames, back.after.videoTick, back.history.reviewing], [1, forward.after.videoTick - 1, true]);
		const sought = await tool('studio_seek_history', { target, cycles: forward.before.cycles });
		assert.deepEqual([sought.after.cycles, sought.after.videoTick], [forward.before.cycles, forward.before.videoTick]);
		const finished = await tool('studio_finish_history_review', { target, destination: 'present' });
		assert.deepEqual([finished.after.cycles, finished.history.reviewing], [forward.after.cycles, false], 'the review ends at the newest frame');
		await stands('frame stepping leaves the cart paused');
	});

	await t.test('studio_reboot_runtime installs saved source', async () => {
		f.execution.requestExecution(true);
		await until(() => !f.execution.userPaused, 'the user lets the cart run again');
		f.harness.openLuaSource('value.lua'); await frame();
		const model = f.harness.getActiveEditorDocument().model;
		model.pushEditOperations([{ offset: model.buffer.getText().indexOf('return 0'), deleteLength: 'return 0'.length, text: 'return 7' }]);
		await f.press('ControlLeft', 'KeyS');
		await until(() => !model.dirty, 'Save finishes');
		assert.equal(cart('edit_restart_module_probe'), 0, 'saving does not change the running cart');

		const rebooted = await tool('studio_reboot_runtime', { target });
		assert.equal(rebooted.kind, 'reboot'); assert.equal(rebooted.result.reset, true);
		assert.equal(cycles(), 0, 'the reset machine waits at its first instruction');
		// The BIOS counts down 100 frames before it starts the cart.
		await tool('studio_step_frames', { target, direction: 'forward', count: 110 });
		assert.deepEqual([cart('edit_restart_module_probe'), cart('edit_restart_init_count'), cart('edit_restart_new_game_count')], [7, 1, 1], 'the cart started again from the saved source');
	});

	await t.test('reboot picks up an external edit to open Lua but keeps a Studio draft', async () => {
		const model = f.harness.getActiveEditorDocument().model;
		const path = model.resource.sourceFilePath!;
		const file = f.files.records.get(path)!;
		const edited = file.contents.replace('return 7', 'return 8');
		f.files.records.set(path, { contents: edited, updatedAt: file.updatedAt });
		await tool('studio_reboot_runtime', { target });
		await tool('studio_step_frames', { target, direction: 'forward', count: 110 });
		assert.equal(cart('edit_restart_module_probe'), 8);
		assert.equal(model.buffer.getText(), edited);
		assert.equal(model.dirty, false);

		model.pushEditOperations([{ offset: edited.indexOf('return 8'), deleteLength: 'return 8'.length, text: 'return 9' }]);
		f.files.records.set(path, file);
		await tool('studio_reboot_runtime', { target });
		await tool('studio_step_frames', { target, direction: 'forward', count: 110 });
		assert.equal(cart('edit_restart_module_probe'), 9);
		assert.equal(model.dirty, true);
	});

	await t.test('a tool refuses another target and an unknown tool', async () => {
		await assert.rejects(tool('studio_pause_runtime', { target: 'not-this-target' }));
		await assert.rejects(tool('studio_no_such_tool'), /Unknown Studio tool/);
		await assert.rejects(tool('studio_pause_runtime', { runtime: target }), /Unknown argument runtime; missing target; expected target\./,
			'a misnamed argument is named back');
	});
});

test('studio_play plays until a Lua expression is true', async t => {
	const f = await startStudio(t, { cart: 'edit_restart_test' });
	f.ide.frameNavigation.controllerInput = f.input;
	const { target } = await f.tool('studio_runtime_status');
	await f.until(() => f.tasks.ready, 'the Studio starts');
	f.harness.openLuaSource('entry.lua'); await f.frame();
	const { model } = f.harness.getActiveEditorDocument(), point = '-- edit-restart-edit-point';
	model.pushEditOperations([{ offset: model.buffer.getText().indexOf(point), deleteLength: point.length, text: 'edit_restart_frames = (edit_restart_frames or 0) + 1' }]);
	assert.equal((await f.tool('studio_reboot_runtime', { target })).status, 'reset');
	const frames = () => asInteger(f.guest.global('edit_restart_frames'));

	await t.test('met, without changing the game, its timing or its history', async () => {
		// The cart is still at reset. The assignment stays in the copy.
		const { kind, data } = await f.toolResult('studio_play', { moves: 'a 2 wait 1',
			until: '(function() edit_restart_init_count = 99 return edit_restart_frames == 40 end)()' }) as { kind: string; data: any };
		assert.deepEqual([kind, data.status, data.luaError], ['image', 'completed', undefined]);
		assert.equal(frames(), 40);
		assert.equal(data.completedFrames, 3 + data.untilFrames);
		assert.equal(data.videoTick - data.from, data.completedFrames);
		// Replaying the recording runs the same frames without the condition.
		const console = () => { const { ram, cpuState, machineState } = captureRuntimeSaveState(f.runtime); return { ram, cpuState, machine: machineState.machine }; };
		const played = console(), { earliestCycles, latestCycles } = f.ide.frameNavigation.historyState();
		await f.tool('studio_seek_history', { target, cycles: earliestCycles });
		await f.tool('studio_finish_history_review', { target, destination: 'present' });
		assert.equal(f.cycles(), latestCycles);
		assert.ok(isDeepStrictEqual(console(), played), 'the replayed machine is identical');
	});

	await t.test('already true after the moves', async () => {
		const played = await f.tool('studio_play', { moves: 'wait 1', until: 'edit_restart_frames >= 41' });
		assert.deepEqual([played.status, played.completedFrames, played.untilFrames, frames()], ['completed', 1, 0, 41]);
		const waited = await f.tool('studio_play', { until: 'edit_restart_frames == 43' });
		assert.deepEqual([waited.status, waited.completedFrames, waited.untilFrames, frames()], ['completed', 2, 2, 43], 'moves are optional');
		await assert.rejects(f.tool('studio_play', { player: 1 }), /Supply moves.*or until/);
	});

	await t.test('a Lua error stops play', async () => {
		const { kind, data } = await f.toolResult('studio_play', { moves: 'wait 1', until: 'edit_restart_frames >= 47 and edit_restart_missing.done' }) as { kind: string; data: any };
		assert.deepEqual([kind, data.status, data.untilFrames, frames()], ['image', 'lua-error', 3, 47]);
		assert.match(data.luaError, /index field on a non-table value/);
		const typo = await f.tool('studio_play', { moves: 'wait 1', until: 'edit_restart_frames = 50' });
		assert.deepEqual([typo.status, typo.untilFrames], ['lua-error', 0], 'an assignment is not a condition');
		assert.match(typo.luaError, /until/);
	});

	await t.test('an until that stays false ends at its limit', async () => {
		const from = frames();
		const { kind, data } = await f.toolResult('studio_play', { moves: 'wait 1', until: 'edit_restart_frames and false', limit: 5 }) as { kind: string; data: any };
		assert.deepEqual([kind, data.status, data.completedFrames, data.untilFrames, frames()], ['image', 'until-not-met', 6, 5, from + 6]);
		const at = f.cycles();
		for (let index = 0; index < 4; index++) await f.frame();
		assert.equal(f.cycles(), at, 'the game stays paused');
		const waited = await f.tool('studio_play', { until: `edit_restart_frames == ${from + 8}`, limit: 2 });
		assert.deepEqual([waited.status, waited.untilFrames], ['completed', 2], 'true after the last frame of the limit is met');
		await assert.rejects(f.tool('studio_play', { until: 'true', limit: 0 }), /limit must be a positive frame count/);
	});

	await t.test('a cancelled play pauses the game and leaves the session usable', async () => {
		// As the MCP client does when it gives up on an until that never becomes true.
		const lifetime = new AbortController(), request = new AbortController();
		const context = f.ide.editor.tools.open(lifetime.signal);
		let ended = false;
		// Nobody reads the answer of a cancelled request.
		void (async () => context.execute('studio_play', { until: 'edit_restart_frames and false' }, request.signal))().then(() => { ended = true; }, () => { ended = true; });
		const from = frames();
		await f.until(() => frames() >= from + 5, 'the game plays on while the expression is false');
		request.abort();
		await f.until(() => ended, 'the cancelled play ends');
		const at = f.cycles(), stopped = frames();
		for (let index = 0; index < 4; index++) await f.frame();
		assert.deepEqual([f.cycles(), frames()], [at, stopped], 'the game stays paused');
		const next = await f.tool('studio_play', { until: `edit_restart_frames == ${stopped + 2}` });
		assert.deepEqual([next.status, next.untilFrames, frames()], ['completed', 2, stopped + 2], 'the next play starts where the cancelled one stopped');
		lifetime.abort();
	});
});
