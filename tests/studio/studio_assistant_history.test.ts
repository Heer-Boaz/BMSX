import test from 'node:test';
import assert from 'node:assert/strict';
import type { AssistantConfiguration, AssistantHistoryEntry, AssistantQueuedMessage, AssistantThread } from '../../hosts/common/assistant_protocol';
import { TextStyle } from '../../ide/common/markdown/model';
import { createNodeStudioFixture } from '../helpers/node_studio_fixture';
import { ScriptedAssistant, type ScriptedTurn, type TurnInput, type TurnScript } from '../helpers/scripted_assistant';
import { check } from '../helpers/studio_driver';
import { submitAssistantText } from '../helpers/studio_assistant_composer';
import { TEST_STUDIO_CARTRIDGE_CONTEXT_ID } from '../helpers/studio_source_contexts';

const CONFIGURATION: AssistantConfiguration = { agent: 'scripted', model: 'scripted-model', provider: 'scripted', effort: 'medium', serviceTier: null };

test('Studio assistant: provider history, editable FIFO queue, direct steering, Stop and cold resume', async t => {
	// The provider in this scenario keeps threads and one queue per thread, dispatches the queue in
	// FIFO order when a turn ends, consumes a direct message within the running turn, and pauses its
	// queue on interrupt until an explicit continue. A new connection selects nothing until opened.
	type Thread = { thread: AssistantThread; entries: AssistantHistoryEntry[]; queue: AssistantQueuedMessage[] };
	const threads: Thread[] = [];
	let selected: Thread | undefined, paused = false, queueIds = 0;
	const steered: string[] = [];
	const release = Promise.withResolvers<void>();
	const r: Record<string, any> = {};
	const publishQueue = () => assistant.emit({ type: 'queue', messages: selected === undefined ? [] : [...selected.queue] });
	const begin = (input: TurnInput) => {
		if (selected === undefined) {
			selected = { thread: { id: `thread-${threads.length + 1}`, title: input.prompt.split('\n')[0], updatedAt: threads.length + 1 }, entries: [], queue: [] };
			threads.push(selected);
		}
		assistant.emit({ type: 'thread', thread: selected.thread });
		selected.entries.push({ kind: 'user', text: input.prompt, references: input.references, images: input.images });
		return assistant.begin(input, fifo(assistant.nextScript()));
	};
	const dispatched = ({ text, references, images }: AssistantQueuedMessage): TurnInput => ({ prompt: text, references, images });
	// A finished turn hands the provider's queue its next message unless Stop paused it.
	const fifo = (script: TurnScript): TurnScript => async turn => {
		await script(turn);
		turn.complete('completed');
		const next = paused ? undefined : selected?.queue.shift();
		if (next === undefined) return;
		publishQueue();
		begin(dispatched(next));
	};
	const readCart = async (turn: ScriptedTurn) => {
		const sources = await turn.value('studio_list_sources', {});
		return turn.value('studio_read_source', { resource: sources.find((resource: any) => resource.contextId === TEST_STUDIO_CARTRIDGE_CONTEXT_ID && resource.path === 'cart.lua').resource });
	};
	const assistant = new ScriptedAssistant([
		async turn => {
			await release.promise;
			for (const text of steered.splice(0)) {
				selected!.entries.push({ kind: 'user', text });
				assistant.emit({ type: 'user-message', turnId: turn.id, itemId: `${turn.id}:steer`, text });
			}
		},
		async turn => {
			r.queued = await readCart(turn);
			await turn.value('studio_propose_edits', { title: 'Queued source review', files: [{ receipt: r.queued.receipt,
				edits: [{ offset: 0, deleteLength: 0, expectedText: '', text: '-- Queued proposal\n' }] }] });
		},
		turn => turn.hold(),
		async turn => { r.resumed = await readCart(turn); },
		async () => {},
	], {
		onConnect: () => { selected = undefined; },
		handle: {
			start: command => ({ turnId: begin(command).id }),
			queue: ({ prompt, references, images }) => {
				selected!.queue.push({ id: `queued-${++queueIds}`, text: prompt, references, images });
				publishQueue(); return undefined;
			},
			'queue-update': ({ id, prompt, references, images }) => {
				const index = selected!.queue.findIndex(message => message.id === id);
				selected!.queue[index] = { id, text: prompt, references, images };
				publishQueue(); return undefined;
			},
			'queue-delete': ({ id }) => {
				selected!.queue.splice(selected!.queue.findIndex(message => message.id === id), 1);
				publishQueue(); return undefined;
			},
			'queue-continue': () => {
				paused = false;
				const next = selected!.queue.shift()!;
				publishQueue(); begin(dispatched(next)); return undefined;
			},
			steer: ({ prompt }) => { steered.push(prompt); return undefined; },
			interrupt: (_command, assistant) => { paused = true; assistant.active!.complete('interrupted'); return undefined; },
			history: () => ({ threads: threads.map(thread => thread.thread), nextCursor: null }),
			open: ({ id }) => {
				selected = threads.find(thread => thread.thread.id === id)!;
				publishQueue();
				return { thread: selected.thread, configuration: CONFIGURATION, entries: [...selected.entries], nextCursor: null };
			},
			new: () => { selected = undefined; publishQueue(); return CONFIGURATION; },
		},
	});
	const f = await createNodeStudioFixture(t, { assistant });
	const { ide, until, press, frame } = f;
	const idle = async () => {
		const commands = assistant.commands.length, turns = assistant.turns.length, connects = assistant.connects;
		for (let index = 0; index < 120; index++) await frame();
		return assistant.commands.length === commands && assistant.turns.length === turns && assistant.connects === connects;
	};
	await f.waitForTestFrame();
	f.harness.openLuaSource('cart.lua'); await frame();
	const mainTab = ide.editor.editorParts.activeGroup.model.activeTab, main = f.harness.getActiveEditorDocument().model;
	await f.runPaletteCommand('View: Codex Assistant');
	let view = ide.editor.editorParts.activeGroup.model.activeTab; if (view.kind !== 'assistant') throw new Error('Assistant required');
	const model = ide.editor.assistant, picker = ide.editor.editorParts.activePart.quickInput, position = f.cycles();
	check(view.turnActions.items.filter(item => item.visible).length === 1, 'idle chat shows only Send, no account/connect/disconnect toolbar');
	await submitAssistantText(f, '/');
	await until(() => picker.visible, 'slash discovery opens the shared picker without a connection');
	await press('Escape');
	check(assistant.connects === 0, 'command discovery is local');
	const firstPrompt = 'First history message\n\nUse **bold**, *italic*, and `velocity_x_q8`.\n\n- Inspect the cart.\n- Keep the game paused.\n\n```lua\nreturn mijter_foe_velocity_x_q8\n```';
	await submitAssistantText(f, firstPrompt);
	await until(() => model.state === 'running' && !model.submitting && model.entries.some(entry => entry.kind === 'user'), 'history: implicit single connection starts first turn with the user message');
	await submitAssistantText(f, 'Queued original');
	await until(() => model.queued.length === 1 && !model.submitting, 'history: the provider queue admits text without a new turn');
	await submitAssistantText(f, 'Remove this queued message');
	await until(() => model.queued.length === 2 && !model.submitting, 'history: the provider queue has two messages');
	await submitAssistantText(f, '/queue');
	await until(() => picker.visible, 'history: queue picker ready');
	await press('Enter'); await press('Enter');
	check(view.editingQueuedId === model.queued[0].id && view.draft.text === 'Queued original', 'Edit transfers the selected queued message into the composer');
	await submitAssistantText(f, 'Queued edited');
	await until(() => model.queued[0]?.text === 'Queued edited' && !model.submitting, 'history: queue update is acknowledged');
	await submitAssistantText(f, '/queue'); await until(() => picker.visible, 'history: remove picker ready');
	await press('ArrowDown'); await press('Enter'); await press('ArrowDown'); await press('Enter');
	await until(() => model.queued.length === 1 && !model.submitting, 'history: Remove deletes only the selected queued message');
	await submitAssistantText(f, 'Direct correction', true);
	await until(() => !model.submitting, 'history: direct steering acknowledged without creating a second turn');
	await f.clickTab(mainTab.id); await press('ControlLeft', 'Home');
	await f.clipboard.writeText('-- Edited while queued\n'); await press('ControlLeft', 'KeyV');
	const source = main.buffer.getText();
	await f.clickTab(view.id); await frame();
	check(await idle(), 'idle frames never poll, retry or resubmit queued text');
	release.resolve();
	await until(() => model.state === 'ready' && model.entries.some(entry => entry.kind === 'proposal'), 'history: FIFO starts the edited message with fresh source context');
	check(model.queued.length === 0, 'consumption empties the projected queue');
	check(JSON.stringify(model.entries.filter(entry => entry.kind === 'user').map(entry => entry.text.getText())) === JSON.stringify([firstPrompt, 'Direct correction', 'Queued edited']), 'only consumed user inputs enter the live transcript, in provider order');
	const pending = model.entries.find(entry => entry.kind === 'proposal')!.proposal!, thread = model.thread!.id;
	check(pending.state === 'pending' && main.buffer.getText() === source, 'queued review cannot apply itself');
	await submitAssistantText(f, 'Wait for Stop');
	await until(() => assistant.turns.length === 3 && model.state === 'running' && !model.submitting, 'history: a turn that waits for Stop');
	await submitAssistantText(f, 'Resume this queued message');
	await until(() => model.queued.length === 1 && !model.submitting, 'history: queue before Stop');
	await f.click(view.turnActions.items.find(item => item.command === 'assistant.stop')!.bounds);
	await until(() => model.state === 'ready', 'history: Stop interrupts and retains waiting text');
	check(model.queuePaused && model.queued[0].text === 'Resume this queued message', 'Stop does not silently dispatch or discard waiting work');
	const stoppedTurns = assistant.turns.length;
	check(await idle(), 'stopped queue never loops or retries');
	await press('ControlLeft', 'KeyW');
	check(pending.state === 'stale' && model.state === 'disconnected', 'closing retires source rights, not persisted text');
	await f.runPaletteCommand('View: Codex Assistant');
	view = ide.editor.editorParts.activeGroup.model.activeTab; if (view.kind !== 'assistant') throw new Error('Assistant required');
	await submitAssistantText(f, '/queue');
	await until(() => picker.visible, 'history: queue inspection reconnects without executing');
	check(picker.model.list.rows.length === 1, 'cold queue snapshot retains the pending message'); await press('Escape');
	await submitAssistantText(f, '/history');
	await until(() => picker.visible, 'history: a new connection lists the persisted conversation');
	check(picker.model.list.rows.length === 1, 'one thread, not copies for queued or direct inputs');
	const browsing = assistant.commands.length;
	await f.clipboard.writeText('First history'); await press('ControlLeft', 'KeyV');
	check(await idle() && assistant.commands.length === browsing, 'history filtering uses retained data, not per-keystroke provider calls');
	await press('Enter');
	await until(() => model.state === 'ready' && !view.commandPending, 'history: read-only transcript selected');
	check(model.thread!.id === thread && model.queued.length === 1 && model.queuePaused, 'selection restores identity and waiting text without starting work');
	check(model.entries.every(entry => entry.kind !== 'proposal') && !view.turnActions.items.find(item => item.command === 'assistant.review')!.visible, 'historical tool records are not current edit rights');
	check(model.entries.some(entry => entry.kind === 'user' && entry.text.getText() === 'Direct correction'), 'history includes the consumed direct message');
	check(assistant.turns.length === stoppedTurns, 'listing and selecting history start no turn');
	const prompt = model.entries.find(entry => entry.kind === 'user')!;
	check(prompt.text.getText() === firstPrompt, 'history: authored Markdown survives the provider round trip unchanged');
	ide.editor.preferences.fontVariant = 'msx'; await frame();
	await f.click({ left: view.viewport.bounds.left, right: view.viewport.bounds.left + 3, top: view.viewport.bounds.top, bottom: view.viewport.bounds.top + view.layout.rowHeight });
	await press('Home');
	const promptRows = view.transcript.rows.filter(row => row.entry === prompt);
	for (const style of [TextStyle.Bold, TextStyle.Italic, TextStyle.Code]) check(promptRows.some(row => row.runs.some(run => (run.style & style) !== 0)), 'history: restored user message retains Markdown style ' + style);
	check(promptRows.some(row => row.code), 'history: restored user code block uses shared Markdown layout');
	await f.runPaletteCommand('Preferences: Toggle Theme'); await frame();
	await f.runPaletteCommand('Preferences: Toggle Theme'); await frame();
	const promptRow = view.transcript.rows.findIndex(row => row.entry === prompt && row.runs.length > 0);
	const promptTop = view.viewport.offsetTop + (promptRow + view.transcript.firstRow) * view.layout.rowHeight;
	await f.click({ left: 12, right: 24, top: promptTop, bottom: promptTop + view.layout.rowHeight });
	await press('ControlLeft', 'KeyC');
	check(view.selection.entry === prompt && view.selection.imageIndex === undefined && (await f.clipboard.readText()) === firstPrompt, 'history: Copy returns original user Markdown, not formatted text');
	await press('Escape');
	await submitAssistantText(f, '/queue'); await until(() => picker.visible, 'history: cold edit picker ready');
	await press('Enter'); await press('Enter'); await submitAssistantText(f, 'Resume this edited queued message');
	await until(() => model.queued[0]?.text === 'Resume this edited queued message' && !model.submitting, 'history: unloaded queue edit publishes its snapshot');
	await submitAssistantText(f, 'Remove this cold queued message');
	await until(() => model.queued.length === 2 && !model.submitting, 'history: unloaded queue accepts waiting text without resuming');
	await submitAssistantText(f, '/queue'); await until(() => picker.visible, 'history: cold remove picker ready');
	await press('ArrowDown'); await press('Enter'); await press('ArrowDown'); await press('Enter');
	await until(() => model.queued.length === 1 && !model.submitting, 'history: unloaded queue delete publishes its snapshot');
	check(assistant.turns.length === stoppedTurns, 'editing the unloaded queue cannot start a turn');
	await submitAssistantText(f, '/continue');
	await until(() => model.state === 'ready' && model.queued.length === 0 && assistant.turns.length === stoppedTurns + 1, 'history: explicit Continue starts the stopped queue');
	await submitAssistantText(f, '/new');
	await until(() => model.state === 'ready' && model.thread === undefined && model.entries.length === 0, 'history: New clears local source and transcript authority');
	await submitAssistantText(f, 'Second saved conversation');
	await until(() => model.state === 'ready' && model.thread !== undefined && assistant.turns.length === stoppedTurns + 2, 'history: only the new explicit message creates a second thread');
	check(model.thread!.id !== thread, 'New changes the provider thread identity');
	await submitAssistantText(f, '/history');
	await until(() => picker.visible, 'history: both saved conversations remain available');
	check(picker.model.list.rows.length === 2, 'New never deletes previous history');
	await press('Escape');
	check(f.cycles() === position && f.observations.suspended, 'conversation IO never releases ordinary Studio pause');

	assistant.verify();
	assert.equal(assistant.connects, 2);
	assert.equal(r.queued.source, source, 'the queued turn reads the source edited after enqueue');
	assert.equal(r.resumed.source, source, 'cold resume asks Studio for current source again');
	assert.notEqual(r.queued.receipt, r.resumed.receipt, 'cold history never restores old source receipts');
	assert.doesNotMatch(JSON.stringify(assistant.turns.map(turn => turn.input.prompt)), /Queued original|Remove this queued message|Remove this cold queued message/);
	const count = (type: string) => assistant.commands.filter(command => command.type === type).length;
	assert.deepEqual(Object.fromEntries(['start', 'queue', 'queue-update', 'queue-delete', 'steer', 'interrupt', 'queue-continue', 'history'].map(type => [type, count(type)])),
		{ start: 3, queue: 4, 'queue-update': 2, 'queue-delete': 2, steer: 1, interrupt: 1, 'queue-continue': 1, history: 2 });
});
