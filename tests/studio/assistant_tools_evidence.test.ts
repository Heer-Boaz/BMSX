import test from 'node:test';
import assert from 'node:assert/strict';
import { asInteger } from '../../machine/ts/machine/cpu/values/value';
import { startStudio } from '../helpers/studio_flow';

// Contract 16, event, GPU and GTE tools: they read what the running cart emitted and
// issued, and move the machine back to the frame of one item. The flow installs a main
// loop that counts its frames, issues one GTE command and emits one event per frame;
// the cart's own loop already clears the screen once per frame.

const SETUP = `local events<const> = require('cartlib/event_emitter')
local gte<const> = require('cartlib/gx/gte')
local gte_data<const>: *word[32] = gte.data
local gte_command<const>: *word = gte.command
probe_frames = 0
`;
const LOOP = `	probe_frames = probe_frames + 1
	gte_data[0] = probe_frames
	gte_data[1] = 512
	*gte_command = gte.command_sf_shift_12 | gte.opcode_rtps
	events:emit('probe.frame', nil, { frame = probe_frames, label = 'tick' }, 'probe')
`;

test('event, GPU and GTE tools read what the cart did and seek to it', async t => {
	const f = await startStudio(t, { cart: 'edit_restart_test' });
	const { tool } = f;
	const frames = () => asInteger(f.guest.global('probe_frames'));
	await f.until(() => f.tasks.ready && asInteger(f.guest.global('edit_restart_new_game_count')) === 1, 'the cart reaches its main loop');
	f.harness.openLuaSource('entry.lua'); await f.frame();
	const entry = f.harness.getActiveEditorDocument().model;
	const requires = "local probe_value<const> = require('value')\n", editPoint = '\t-- edit-restart-edit-point\n';
	entry.pushEditOperations([{ offset: entry.buffer.getText().indexOf(requires) + requires.length, deleteLength: 0, text: SETUP }]);
	entry.pushEditOperations([{ offset: entry.buffer.getText().indexOf(editPoint), deleteLength: editPoint.length, text: LOOP }]);
	await f.runPaletteCommand('File: Save All');
	await f.until(() => !entry.dirty, 'Save All finishes');
	await f.runPaletteCommand('Run: Reboot');
	await f.until(() => f.ide.boots.latestOperation?.result !== undefined && f.guest.global('probe_frames') !== f.guest.global('probe_no_such_global') && frames() >= 2, 'the rebooted loop runs');

	// Events are always recorded; GPU and GTE evidence only while a tool observes it.
	const { target } = await tool('studio_runtime_status');
	const idle = [await tool('studio_gpu_history', { target, action: 'status' }), await tool('studio_gte_history', { target, action: 'status' })];
	assert.deepEqual(idle.map(status => [status.observing, status.total]), [[false, 0], [false, 0]]);
	assert.equal((await tool('studio_gpu_history', { target, action: 'start' })).observing, true);
	assert.equal((await tool('studio_gte_history', { target, action: 'start' })).observing, true);
	for (let index = 0; index < 4; index++) await f.frame();
	await tool('studio_pause_runtime', { target });
	const last = frames();

	await t.test('studio_event_history, studio_read_events and studio_seek_event', async () => {
		const history = await tool('studio_event_history', { target, action: 'status' });
		assert.deepEqual([history.firstSequence, history.endSequence, history.total], [0, last, last], 'one event per frame since the reboot');
		const { events } = await tool('studio_read_events', { target, generation: history.generation, sequence: history.endSequence - 2, count: 5 });
		assert.deepEqual(events.map((event: any) => [event.sequence, event.event.value, event.emitter.value]), [[last - 2, 'probe.frame', 'probe'], [last - 1, 'probe.frame', 'probe']], 'a page ends at the newest event');
		const payload = Object.fromEntries(events[0].payload.entries.map((entry: any) => [entry.key.value, entry.value.value]));
		assert.deepEqual(payload, { frame: last - 1, label: 'tick' }, 'the payload is the table the cart passed');

		const sought = await tool('studio_seek_event', { target, generation: history.generation, sequence: events[0].sequence });
		assert.deepEqual([sought.status, sought.history.reviewing], ['completed', true]);
		assert.equal(frames(), last - 2, 'the machine is at the frame boundary before that event');
		assert.equal((await tool('studio_finish_history_review', { target, destination: 'present' })).history.reviewing, false);
		assert.equal(frames(), last);
	});

	await t.test('studio_gte_history, studio_read_gte_commands and studio_seek_gte_command', async () => {
		const history = await tool('studio_gte_history', { target, action: 'status' });
		const { commands } = await tool('studio_read_gte_commands', { target, generation: history.generation, sequence: history.firstSequence, count: 2 });
		const first = commands[0].beforeData[0];
		assert.deepEqual(commands.map((command: any) => [command.sequence, command.beforeData[0], command.beforeData[1], command.source.location.path]),
			[[0, first, 512, 'entry.lua'], [1, first + 1, 512, 'entry.lua']], 'each command carries the registers the cart wrote and the line that issued it');
		assert.deepEqual([history.firstSequence, history.total], [0, last - first + 1], 'one command per frame since observation started');
		assert.equal(entry.buffer.getText().split('\n')[commands[0].source.location.start.line - 1], LOOP.split('\n')[3]);

		await tool('studio_seek_gte_command', { target, generation: history.generation, sequence: 1 });
		assert.equal(frames(), first, 'the machine is at the frame boundary before that command');
		await tool('studio_finish_history_review', { target, destination: 'present' });

		assert.equal((await tool('studio_gte_history', { target, action: 'stop' })).observing, false);
		const cleared = await tool('studio_gte_history', { target, action: 'clear' });
		assert.deepEqual([cleared.total, cleared.generation !== history.generation], [0, true]);
		await assert.rejects(tool('studio_read_gte_commands', { target, generation: history.generation, sequence: 0, count: 1 }), 'cleared evidence is not read under its old identity');
	});

	await t.test('studio_gpu_history, studio_read_gpu_operations, studio_read_gpu_words and studio_seek_gpu_operation', async () => {
		const history = await tool('studio_gpu_history', { target, action: 'status' });
		const { operations } = await tool('studio_read_gpu_operations', { target, generation: history.generation, sequence: history.firstSequence, count: 2 });
		assert.deepEqual(operations.map((operation: any) => [operation.sequence, operation.wordCount, operation.opcode, operation.completedTick]),
			[[0, 3, operations[0].opcode, operations[0].completedTick], [1, 3, operations[0].opcode, operations[0].completedTick + 1]], 'the same clear once per frame');
		const page = await tool('studio_read_gpu_words', { target, generation: history.generation, sequence: 1, offset: 1, count: 8 });
		// The cart clears from (0, 0) over 320 x 240.
		assert.deepEqual([page.words, page.nextOffset, page.wordCount], [[0, 320 | (240 << 16)], 3, 3], 'the words are the operands the cart sent');
		await assert.rejects(tool('studio_read_gpu_words', { target, generation: history.generation, sequence: 1, offset: 4, count: 1 }), 'an offset past the operation is refused');

		const sought = await tool('studio_seek_gpu_operation', { target, generation: history.generation, sequence: 1 });
		assert.ok(sought.after.cycles <= operations[1].cycles && sought.after.cycles > operations[0].cycles, 'the machine is at the frame boundary before that operation');
		await tool('studio_finish_history_review', { target, destination: 'present' });
		assert.equal((await tool('studio_gpu_history', { target, action: 'stop' })).observing, false);
	});

	await t.test('studio_event_history clear starts a new generation', async () => {
		const before = await tool('studio_event_history', { target, action: 'status' });
		const cleared = await tool('studio_event_history', { target, action: 'clear' });
		assert.deepEqual([cleared.total, cleared.generation !== before.generation], [0, true]);
		await assert.rejects(tool('studio_read_events', { target, generation: before.generation, sequence: 0, count: 1 }));
	});
});
