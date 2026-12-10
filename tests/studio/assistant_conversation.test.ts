import { editorViewState } from '../../ide/editor/ui/view/state';
import { WorkspaceToolService } from '../../ide/workbench/services/assistant/tool_service';
import { AssistantFooter } from '../../ide/workbench/contrib/assistant/footer';
import { BehaviorSourceDocuments } from '../../ide/workbench/contrib/behavior_lens/source_documents';
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import type { AssistantAccount, AssistantCommand, AssistantConnection, AssistantEvent, AssistantReply } from '../../hosts/common/assistant_protocol';
import { EditorTextModelService } from '../../ide/editor/model/model_service';
import { AssistantConversation } from '../../ide/workbench/services/assistant/conversation';
import { AssistantInput, openAssistant } from '../../ide/workbench/contrib/assistant/editor_input';
import { AssistantChatCommands } from '../../ide/workbench/contrib/assistant/chat_commands';
import { openObservedConversation } from '../../ide/workbench/contrib/conversations/quick_access';
import { ObservedConversation } from '../../ide/workbench/services/assistant/observed_conversation';
import { CodeEditorInput } from '../../ide/workbench/contrib/code_editor/editor_input';
import { ValueInput } from '../../ide/editor/ui/inline/value_input';
import { INTEGER_INPUT_FORMAT } from '../../ide/editor/ui/inline/integer_input';
import { setFieldText } from '../../ide/editor/ui/inline/text_field';
import { configureFontVariant } from '../../ide/editor/ui/view/configuration';
import { inputFocus } from '../../ide/input/focus';
import { pointerCapture } from '../../ide/input/pointer/capture';
import { QuickInputController } from '../../ide/workbench/services/quick_input/controller';
import { ContextMenuController } from '../../ide/workbench/services/context_menu/controller';
import { HeadlessClipboard } from '../../hosts/node/headless/clipboard';
import { createTestEditorGroup } from '../helpers/editor_panes';
import { createActualSourcePanes } from '../helpers/source_panes';
import { PieceTreeBuffer } from '../../ide/editor/text/piece_tree_buffer';
import { createScenarioTestSourceRecord, createScenarioTestSourceState } from '../helpers/scenario_sources';
import { ResourceDiagnosticsService } from '../../ide/workbench/services/diagnostics/resource_diagnostics';
import { TextFileSaveService } from '../../ide/workbench/services/working_copy/text_file_save';
import { SuspendedGuestSession } from '../../ide/runtime/suspended_guest';
import { VirtualHeadlessClock } from '../../hosts/node/headless/clock';
import { createTestRuntime } from '../helpers/runtime_sources';
import { ScenarioRunService } from '../../ide/workbench/services/testing/scenario_runs';
import { ScenarioTestCollection } from '../../ide/testing/scenario/test_collection';
import { createRuntimeInspectionFixture } from '../helpers/runtime_inspection';
import { compileLuaSource } from '../helpers/cpu_test_harness';
import { linkTestSystemBlua32 } from '../helpers/blua32';
import { afterTest } from '../helpers/test_cleanup';

class Connection implements AssistantConnection {
	public readonly lifetime = new AbortController();
	public readonly signal = this.lifetime.signal;
	public readonly closed = Promise.resolve();
	public account: AssistantAccount = { connected: false, requiresLogin: false };
	public readonly commands: AssistantCommand[] = [];
	public pending: Promise<AssistantReply | undefined> | undefined;
	public openedLogin = 0;
	public constructor(public readonly emit: (event: AssistantEvent) => void) {}
	public async send(command: AssistantCommand) {
		this.commands.push(command);
		if (command.type === 'start') {
			this.emit({ type: 'turn-started', turnId: 't' });
			this.emit({ type: 'user-message', turnId: 't', itemId: String(this.commands.length), text: command.prompt });
		}
		return this.pending;
	}
	public openLoginPage(): void { this.openedLogin++; }
	public close(): void { this.lifetime.abort(); }
}
function fixture(t: TestContext, waitForConnection?: (connection: Connection) => Promise<void>) {
	const models = new EditorTextModelService();
	const sources = createScenarioTestSourceState([createScenarioTestSourceRecord('cart.lua', 1, 'return old\n')]);
	const storage = { getItem: () => null, setItem: () => assert.fail('not Save'), removeItem: () => assert.fail('not Delete') };
	const connections: Connection[] = [];
	const model = models.retain(sources.catalog.luaResources[0], 'lua', 'return old\n');
	model.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- unsaved\n' }]);
	const image = linkTestSystemBlua32(compileLuaSource('return nil', 'conversation', 0));
	const runtime = createTestRuntime(image.romBytes);
	runtime.machine.cpu.reset();
	const guest = new SuspendedGuestSession(runtime);
	const { events, gteHistory, gpuHistory, hotResumes, boots, actorExecution, debuggerExecution, luaEvaluation, inspection, frameNavigation, gameCapture, presenter, backend, tasks, presentation } = createRuntimeInspectionFixture(runtime, sources, guest, models, storage);
	const diagnostics = new ResourceDiagnosticsService(models, sources.catalog, new VirtualHeadlessClock());
	const testRuns = new ScenarioRunService(models, sources, new Map(), runtime.model, () => assert.fail('this fixture cannot create test targets'));
	const testResults = testRuns.results;
	const saves = new TextFileSaveService(models, new VirtualHeadlessClock(), sources.catalog);
	const tools = new WorkspaceToolService(models, sources, diagnostics, testRuns, inspection, frameNavigation, gameCapture, luaEvaluation, debuggerExecution, actorExecution, new BehaviorSourceDocuments(models, sources.catalog), saves, boots, hotResumes, events, gteHistory, gpuHistory, new VirtualHeadlessClock());
	const conversation = new AssistantConversation(models, sources, tools, async (_signal, emit) => {
		const connection = new Connection(emit); connections.push(connection);
		await waitForConnection?.(connection);
		return connection;
	});
	afterTest(t, async () => { conversation.dispose(); tools.dispose(); await saves.shutdown(); await boots.shutdown(); testRuns.dispose(); presenter.dispose(); diagnostics.dispose(); models.clear(); });
	return { conversation, model, models, connections, testResults, testRuns, inspection, frameNavigation, runtime, presenter, backend, tasks, presentation };
}

for (const retire of ['stop', 'disconnect', 'completed', 'request-cancelled'] as const) test(`pending navigation after ${retire} retains pause and cannot answer a retired request`, async t => {
	const f = fixture(t);
	await f.conversation.sendPrompt('Advance frames');
	const connection = f.connections[0];
	connection.emit({ type: 'tool-request', requestId: 'frames', name: 'studio_step_frames',
		arguments: { target: f.inspection.target, direction: 'forward', count: 100 } });
	await setImmediate();
	const operation = f.frameNavigation.active!;
	assert.ok(operation); assert.equal(operation.result, undefined);
	if (retire === 'stop') await f.conversation.interrupt();
	else if (retire === 'disconnect') f.conversation.disconnect();
	else if (retire === 'request-cancelled') connection.emit({ type: 'tool-cancelled', requestId: 'frames' });
	else connection.emit({ type: 'turn-completed', turnId: 't', status: 'completed' });
	f.frameNavigation.afterHostFrame(); await operation.completion; await setImmediate();
	assert.equal(operation.result!.status, 'interrupted');
	assert.equal(f.inspection.status().userPaused, true); assert.equal(f.inspection.canInspect, true);
	assert.equal(connection.commands.filter(command => command.type === 'tool-result').length, 0);
	assert.equal(connection.commands.filter(command => command.type === 'start').length, 1);
	if (retire === 'request-cancelled') {
		assert.equal(f.conversation.state, 'running', 'tool cancellation settles before a later turn-completed event');
		connection.emit({ type: 'tool-request', requestId: 'status', name: 'studio_runtime_status', arguments: {} });
		await setImmediate();
		assert.equal(connection.commands.at(-1)!.type, 'tool-result', 'one cancelled request does not dispose the whole tool context');
	}
});

for (const retire of ['stop', 'disconnect', 'completed', 'request-cancelled'] as const) test(`pending game image after ${retire} cannot answer a retired tool request`, async t => {
	const f = fixture(t); await f.inspection.pause(new AbortController().signal);
	f.presentation.requestRestoredPresentation(); f.presentation.presentPending(f.presenter, f.runtime, 100, 20);
	let entered!: () => void, finish!: () => void;
	const started = new Promise<void>(resolve => { entered = resolve; });
	const pending = new Promise<void>(resolve => { finish = resolve; });
	const read = f.backend.readColorTexture.bind(f.backend);
	t.mock.method(f.backend, 'readColorTexture', async (...args: Parameters<typeof read>) => { entered(); await pending; return read(...args); });
	await f.conversation.sendPrompt('See the game');
	const connection = f.connections[0];
	connection.emit({ type: 'tool-request', requestId: 'image', name: 'studio_capture_game', arguments: { target: f.inspection.target } });
	await started;
	if (retire === 'stop') await f.conversation.interrupt();
	else if (retire === 'disconnect') f.conversation.disconnect();
	else if (retire === 'request-cancelled') connection.emit({ type: 'tool-cancelled', requestId: 'image' });
	else connection.emit({ type: 'turn-completed', turnId: 't', status: 'completed' });
	finish(); await f.tasks.join(); await setImmediate();
	assert.equal(f.tasks.ready, true);
	assert.equal(f.inspection.status().userPaused, true);
	assert.equal(connection.commands.filter(command => command.type === 'tool-result').length, 0);
	assert.equal(connection.commands.filter(command => command.type === 'start').length, 1);
});

test('conversation dispatches runtime tools against its actual target without starting additional turns', async t => {
	const f = fixture(t), conversation = f.conversation;
	await conversation.connect(); await conversation.sendPrompt('Inspect the game');
	const connection = f.connections[0];
	async function call(name: string, args: unknown) {
		const requestId = String(connection.commands.length);
		connection.emit({ type: 'tool-request', requestId, name, arguments: args }); await setImmediate();
		const reply = connection.commands.at(-1)!; assert.ok(reply.type === 'tool-result' && reply.requestId === requestId);
		return reply;
	}
	const status = await call('studio_runtime_status', {});
	assert.equal(status.success, true, status.text); assert.equal(JSON.parse(status.text).target, f.inspection.target);
	const rejected = await call('studio_inspect_runtime', { target: 'failed-test-target' });
	assert.equal(rejected.success, false); assert.match(rejected.text, /not this Studio authoring runtime/);
	const paused = await call('studio_pause_runtime', { target: f.inspection.target });
	assert.equal(paused.success, true); assert.equal(JSON.parse(paused.text).userPaused, true);
	const inspected = await call('studio_inspect_runtime', { target: f.inspection.target });
	assert.equal(inspected.success, true); assert.deepEqual(JSON.parse(inspected.text).coverage, { globals: 'installed-bindings', stack: 'current-cpu' });
	assert.equal(connection.commands.filter(command => command.type === 'start').length, 1);
	assert.equal(conversation.entries.filter(entry => entry.kind === 'proposal').length, 0);
	connection.emit({ type: 'turn-completed', turnId: 't', status: 'completed' });
	assert.equal(f.inspection.status().userPaused, true, 'turn retirement never silently resumes gameplay');
});

test('conversation reads historical test evidence after source edits and retires its handles with the prompt/workspace', async t => {
	const f = fixture(t), conversation = f.conversation;
	const module = new ScenarioTestCollection(createScenarioTestSourceState([createScenarioTestSourceRecord('suite_assert.lua', 7)]).catalog).roots[0].children[0];
	const run = f.testResults.beginRun(module.id, [{ test: module.children[0], source: module.source, sourceRevision: 7 }]);
	const result = f.testResults.startItem(run, 0, 0); f.testResults.complete(result, 1); f.testResults.completeRun(run);
	await conversation.connect(); await conversation.sendPrompt('Read the earlier run');
	const connection = f.connections[0];
	let request = 0;
	async function call(name: string, args: unknown) {
		const requestId = String(++request);
		connection.emit({ type: 'tool-request', requestId, name, arguments: args }); await setImmediate();
		const reply = connection.commands.at(-1)!; assert.ok(reply.type === 'tool-result' && reply.requestId === requestId);
		return reply;
	}
	const catalog = await call('studio_list_test_runs', {}); assert.equal(catalog.success, true);
	const handle = JSON.parse(catalog.text).runs[0].run;
	const runReply = await call('studio_read_test_run', { run: handle }); assert.equal(runReply.success, true);
	const caseHandle = JSON.parse(runReply.text).cases[0].result;
	f.model.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- changed after prompt\n' }]);
	const evidence = await call('studio_read_test_result', { result: caseHandle }); assert.equal(evidence.success, true);
	assert.equal(JSON.parse(evidence.text).source, module.source);
	assert.equal(JSON.parse(evidence.text).sourceCoverage, 'accepted-suite-only');
	const sources = await call('studio_list_sources', {}); assert.equal(sources.success, false, 'historical evidence cannot refresh source-edit authority');
	assert.equal(connection.commands.filter(command => command.type === 'start').length, 1);
	connection.emit({ type: 'turn-completed', turnId: 't', status: 'completed' });
	await conversation.sendPrompt('New prompt');
	const old = await call('studio_read_test_result', { result: caseHandle }); assert.equal(old.success, false);
	assert.match(old.text, /must be read from a run in this prompt/);
	const commandCount = connection.commands.length;
	f.models.clear();
	connection.emit({ type: 'tool-request', requestId: 'late', name: 'studio_list_test_runs', arguments: {} }); await setImmediate();
	assert.equal(connection.commands.length, commandCount, 'workspace retirement rejects late connection callbacks');
	assert.equal(conversation.state, 'disconnected'); assert.equal(conversation.entries.length, 0);
});
async function propose(f: ReturnType<typeof fixture>) {
	const connection = f.connections.at(-1)!;
	let id = 0;
	async function tool(name: string, args: unknown) {
		const requestId = String(++id);
		connection.emit({ type: 'tool-request', requestId, name, arguments: args });
		await setImmediate();
		const reply = connection.commands.at(-1)!;
		assert.ok(reply.type === 'tool-result' && reply.requestId === requestId && reply.success, JSON.stringify(reply));
		return JSON.parse(reply.text);
	}
	const catalog = await tool('studio_list_sources', {});
	const read = await tool('studio_read_source', { resource: catalog[0].resource });
	assert.match(read.source, /unsaved/);
	await tool('studio_propose_edits', { title: 'Ordinary review', files: [{ receipt: read.receipt,
		edits: [{ offset: read.source.indexOf('old'), deleteLength: 3, text: 'new', expectedText: 'old' }] }] });
	return f.conversation.entries.findLast(entry => entry.kind === 'proposal')!.proposal!;
}

for (const outcome of ['applied', 'discarded', 'stale', 'failed'] as const) {
	test(`the next explicit prompt reports the owner's ${outcome} outcome, not a new automatic turn`, async t => {
		const f = fixture(t), c = f.conversation; await c.connect(); await c.sendPrompt('Propose');
		const connection = f.connections[0], proposal = await propose(f);
		const reply = connection.commands.at(-1)!; assert.ok(reply.type === 'tool-result');
		const receipt = JSON.parse(reply.text).review;
		assert.equal(typeof receipt, 'string');
		connection.emit({ type: 'turn-completed', turnId: 't', status: 'completed' });
		const commands = connection.commands.length;
		if (outcome === 'applied') { proposal.apply(); f.model.undo(); }
		else if (outcome === 'discarded') proposal.dispose();
		else if (outcome === 'stale') f.model.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- user\n' }]);
		else {
			t.mock.method(f.models.history, 'applyEdits', () => { throw new Error('History failure'); });
			assert.throws(() => proposal.apply(), /History failure/);
		}
		assert.equal(connection.commands.length, commands, 'review settlement cannot start inference or send provider commands');
		await c.sendPrompt('Continue 🐉');
		const followup = connection.commands.at(-1)!;
		assert.ok(followup.type === 'start'); assert.equal(followup.prompt, 'Continue 🐉');
		assert.deepEqual(followup.reviews, [{ review: receipt, state: outcome, reason: proposal.reason }]);
		connection.emit({ type: 'turn-completed', turnId: 'next', status: 'completed' });
		await c.sendPrompt('Another explicit prompt');
		const next = connection.commands.at(-1)!;
		assert.ok(next.type === 'start'); assert.equal(next.prompt, 'Another explicit prompt');
		assert.deepEqual(next.reviews, [], 'acknowledged outcomes are not replayed');
	});
}

test('a prompt snapshots pending reviews; settlement during admission remains for the following explicit prompt', async t => {
	const f = fixture(t), c = f.conversation; await c.connect(); await c.sendPrompt('Propose');
	const connection = f.connections[0], proposal = await propose(f);
	connection.emit({ type: 'turn-completed', turnId: 't', status: 'completed' });
	let release!: () => void;
	connection.pending = new Promise(resolve => { release = () => resolve(undefined); });
	const sending = c.sendPrompt('While pending');
	const command = connection.commands.at(-1)!; assert.ok(command.type === 'start');
	assert.equal(command.reviews[0].state, 'pending');
	proposal.dispose();
	assert.equal(command.reviews[0].state, 'pending', 'the submitted snapshot cannot mutate behind the transport');
	release(); await sending; connection.pending = undefined;
	connection.emit({ type: 'turn-completed', turnId: 'next', status: 'completed' });
	await c.sendPrompt('After Discard');
	const next = connection.commands.at(-1)!; assert.ok(next.type === 'start');
	assert.deepEqual(next.reviews, [{ review: command.reviews[0].review, state: 'discarded', reason: '' }]);
});

test('known prompt rejection retains outcome evidence without automatically retrying the prompt', async t => {
	const f = fixture(t), c = f.conversation; await c.connect(); await c.sendPrompt('Propose');
	const connection = f.connections[0], proposal = await propose(f);
	connection.emit({ type: 'turn-completed', turnId: 't', status: 'completed' }); proposal.dispose();
	connection.pending = Promise.reject(new Error('Admission denied'));
	await c.sendPrompt('Rejected prompt');
	const rejected = connection.commands.at(-1)!; assert.ok(rejected.type === 'start');
	assert.equal(connection.commands.filter(command => command.type === 'start').length, 2);
	connection.pending = undefined; await c.sendPrompt('Different, explicit prompt');
	const admitted = connection.commands.at(-1)!; assert.ok(admitted.type === 'start');
	assert.equal(admitted.reviews.length, 1); assert.deepEqual(admitted.reviews, rejected.reviews);
});

test('source-change publication during Apply is not prematurely reported as a successful review', async t => {
	const f = fixture(t), c = f.conversation; await c.connect(); await c.sendPrompt('Propose');
	const connection = f.connections[0], proposal = await propose(f);
	connection.emit({ type: 'turn-completed', turnId: 't', status: 'completed' });
	let submitted!: Promise<boolean>;
	const unbind = f.model.onDidChangeContent(() => { submitted = c.sendPrompt('Observe during history publication'); });
	proposal.apply(); unbind(); await submitted;
	const during = connection.commands.at(-1)!; assert.ok(during.type === 'start');
	assert.equal(during.reviews[0].state, 'applying');
	connection.emit({ type: 'turn-completed', turnId: 'next', status: 'completed' });
	await c.sendPrompt('Observe completed history');
	const after = connection.commands.at(-1)!; assert.ok(after.type === 'start');
	assert.deepEqual(after.reviews, [{ review: during.reviews[0].review, state: 'applied', reason: '' }]);
});

test('late admission acknowledgement cannot consume a replacement connection\'s outstanding review', async t => {
	const f = fixture(t), c = f.conversation; await c.connect(); await c.sendPrompt('Old proposal');
	const connection = f.connections[0], old = await propose(f);
	connection.emit({ type: 'turn-completed', turnId: 'old', status: 'completed' }); old.dispose();
	let release!: () => void;
	connection.pending = new Promise(resolve => { release = () => resolve(undefined); });
	const oldPrompt = c.sendPrompt('Old outcome');
	c.disconnect(); await c.connect(); await c.sendPrompt('Replacement proposal');
	const current = await propose(f); current.dispose();
	f.connections[1].emit({ type: 'turn-completed', turnId: 'current', status: 'completed' });
	release(); await oldPrompt;
	await c.sendPrompt('Replacement outcome');
	const update = f.connections[1].commands.at(-1)!; assert.ok(update.type === 'start');
	assert.equal(update.reviews.length, 1); assert.equal(update.reviews[0].state, 'discarded');
	const previous = connection.commands.at(-1)!; assert.ok(previous.type === 'start');
	assert.notEqual(update.reviews[0].review, previous.reviews[0].review);
});

test('applying one outstanding proposal reports its success and the competing proposal\'s actual staleness', async t => {
	const f = fixture(t), c = f.conversation; await c.connect(); await c.sendPrompt('First proposal');
	const connection = f.connections[0], first = await propose(f);
	connection.emit({ type: 'turn-completed', turnId: 'first', status: 'completed' });
	await c.sendPrompt('Second proposal, leave the first pending');
	const second = await propose(f);
	connection.emit({ type: 'turn-completed', turnId: 'second', status: 'completed' });
	first.apply();
	assert.equal(second.state, 'stale');
	await c.sendPrompt('Both review outcomes');
	const command = connection.commands.at(-1)!; assert.ok(command.type === 'start');
	assert.deepEqual(command.reviews.map(review => [review.state, review.reason]), [['applied', ''], ['stale', second.reason]]);
	assert.notEqual(command.reviews[0].review, command.reviews[1].review);
});

for (const transition of ['disconnect', 'account'] as const) {
	test(`${transition} retires review feedback along with source authority`, async t => {
		const f = fixture(t), c = f.conversation; await c.connect(); await c.sendPrompt('Propose');
		const connection = f.connections[0], proposal = await propose(f);
		connection.emit({ type: 'turn-completed', turnId: 't', status: 'completed' });
		if (transition === 'disconnect') { c.disconnect(); await c.connect(); }
		else {
			connection.emit({ type: 'account-refreshing' });
			connection.emit({ type: 'account-changed', account: { connected: false, requiresLogin: false } });
		}
		assert.equal(proposal.state, 'stale');
		await c.sendPrompt('New authority');
		const command = f.connections.at(-1)!.commands.at(-1)!;
		assert.ok(command.type === 'start'); assert.equal(command.prompt, 'New authority');
		assert.deepEqual(command.reviews, []);
	});
}

test('conversation hands off a source-backed proposal; completion preserves review and ordinary Undo', async t => {
	const f = fixture(t), c = f.conversation;
	assert.equal(f.connections.length, 0);
	await c.connect(); await c.sendPrompt('Make a reviewed edit');
	const proposal = await propose(f);
	f.connections[0].emit({ type: 'turn-completed', turnId: 'turn', status: 'completed' });
	assert.equal(c.state, 'ready'); assert.equal(proposal.state, 'pending');
	assert.equal(f.model.buffer.getText(), '-- unsaved\nreturn old\n');
	proposal.apply(); assert.equal(f.model.buffer.getText(), '-- unsaved\nreturn new\n');
	f.model.undo(); assert.equal(f.model.buffer.getText(), '-- unsaved\nreturn old\n');
	assert.equal(f.model.lastSavedSource, 'return old\n');
});

for (const outcome of ['applied', 'discarded', 'stale'] as const) {
	test(`conversation observes ${outcome} reviews without rereading transcript text or stealing selection`, async t => {
		const f = fixture(t), c = f.conversation;
		const input = new AssistantInput(c); afterTest(t, () => input.dispose());
		await c.connect(); await c.sendPrompt('Review'); const proposal = await propose(f);
		f.connections[0].emit({ type: 'turn-completed', turnId: 'turn', status: 'completed' });
		// A settled old proposal must not rewrap the much larger, unchanged later transcript.
		c.entries.push({ kind: 'assistant', index: c.entries.length, text: new PieceTreeBuffer('later '.repeat(10000)), resetRevision: 0 });
		const font = {}, measure = (_text: string, start: number, end: number) => end - start;
		input.transcript.update(c.entries, 40, measure, font); input.transcript.layout(0, 30);
		const index = c.entries.findIndex(entry => entry.proposal === proposal);
		const heading = input.transcript.rows.findIndex(row => row.entry === c.entries[index] && row.heading);
		assert.equal(input.transcript.rows[heading].text, 'REVIEW: PENDING');
		const rows = input.transcript.rows.slice();
		for (const entry of c.entries) entry.text.getTextRange = () => assert.fail('settlement cannot read unchanged message text');
		input.selection.select(c.entries[0]);
		const revision = c.revision;
		if (outcome === 'applied') proposal.apply();
		else if (outcome === 'discarded') proposal.dispose();
		else f.model.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- user\n' }]);
		assert.equal(c.revision, revision + 1);
		assert.equal(input.selection.entry, c.entries[0]);
		input.transcript.update(c.entries, 40, measure, font); input.transcript.layout(0, 30);
		assert.equal(input.transcript.rows[heading].text, `REVIEW: ${outcome.toUpperCase()}`);
		assert.ok(input.transcript.rows.every((row, index) => index === heading || row === rows[index]));
		for (let frame = 0; frame < 1000; frame++) assert.equal(input.transcript.update(c.entries, 40, measure, font), false);
		if (outcome === 'applied') { f.model.undo(); assert.equal(c.revision, revision + 1, 'Undo does not rearm a one-shot proposal'); }
	});
}

test('closing the transient input invalidates handed-off rights; reopening does not replay the conversation', async t => {
	const f = fixture(t), c = f.conversation;
	await c.connect(); await c.sendPrompt('Read'); const proposal = await propose(f);
	const group = createTestEditorGroup(); afterTest(t, () => group.dispose());
	const view = openAssistant(group, c)!; group.removeEditor(view);
	assert.equal(c.state, 'disconnected'); assert.equal(proposal.state, 'stale');
	assert.equal(f.connections[0].signal.aborted, true);
	const reopened = openAssistant(group, c)!;
	assert.ok(group.model.activeTab === reopened);
	assert.ok(c.entries.length > 0); assert.equal(f.connections.length, 1);
	await c.connect(); assert.equal(f.connections[1].commands.length, 0);
	assert.throws(() => proposal.apply(), /stale|closed/i);
});

for (const command of ['assistant.commands', 'assistant.history', 'assistant.new', 'assistant.signIn'] as const) {
	test(`${command} preserves the focused draft and conversation when editor admission is rejected`, async t => {
		configureFontVariant('tiny');
		const f = fixture(t), c = f.conversation;
		if (command !== 'assistant.signIn') await c.connect();
		const group = createTestEditorGroup(), current = new CodeEditorInput(f.model);
		group.openEditor(current);
		const control = new ValueInput(inputFocus.target!, INTEGER_INPUT_FORMAT, () => assert.fail('invalid draft cannot publish'));
		control.setValue(1); control.field.focusTarget.focus(); setFieldText(control.field, '-', false);
		const menuArea = { left: 0, top: 0, right: editorViewState.viewportWidth, bottom: editorViewState.viewportHeight };
		const contextMenu = new ContextMenuController(inputFocus, pointerCapture, menuArea), quickInput = new QuickInputController(contextMenu, undefined, undefined, { scope: inputFocus.workbenchScope, bounds: menuArea, kind: 'workspace' });
		const commands = new AssistantChatCommands(c, new HeadlessClipboard());
		afterTest(t, () => {
			control.cancel(); inputFocus.setTarget(null); control.dispose(); quickInput.dispose(); contextMenu.dispose(); group.dispose();
		});
		const state = c.state, source = f.model.buffer.getText();
		const requests = f.connections[0]?.commands.length;
		assert.equal(commands.isEnabled(command, group), true);
		commands.execute(command, group, quickInput);
		await setImmediate();
		assert.ok(group.model.activeTab === current); assert.ok(group.panes.activePane?.input === current);
		assert.equal(group.model.tabs.length, 1);
		assert.ok(inputFocus.target === control.field.focusTarget);
		assert.equal(control.pending, true); assert.equal(control.field.text, '-');
		assert.equal(quickInput.visible, false, 'the rejected editor cannot launch its follow-on picker');
		assert.equal(c.state, state, 'an unadmitted view cannot acquire or disconnect the workspace conversation');
		assert.equal(f.connections.length, command === 'assistant.signIn' ? 0 : 1);
		if (command !== 'assistant.signIn') {
			assert.equal(f.connections[0].signal.aborted, false);
			assert.equal(f.connections[0].commands.length, requests);
		}
		assert.equal(f.model.buffer.getText(), source);
	});
}

test('a rejected observer view neither disconnects the shared observer nor requests history', async t => {
	configureFontVariant('tiny');
	const f = fixture(t), connection = new AbortController();
	let requests = 0, closes = 0;
	const conversation = new ObservedConversation(async () => ({ signal: connection.signal,
		async send() { requests++; return { threads: [], nextCursor: null }; },
		close() { closes++; connection.abort(); },
	}));
	await conversation.history();
	const group = createTestEditorGroup(), current = new CodeEditorInput(f.model);
	group.openEditor(current);
	const control = new ValueInput(inputFocus.target!, INTEGER_INPUT_FORMAT, () => assert.fail('invalid draft cannot publish'));
	control.setValue(1); control.field.focusTarget.focus(); setFieldText(control.field, '-', false);
	const menuArea = { left: 0, top: 0, right: editorViewState.viewportWidth, bottom: editorViewState.viewportHeight };
	const contextMenu = new ContextMenuController(inputFocus, pointerCapture, menuArea), quickInput = new QuickInputController(contextMenu, undefined, undefined, { scope: inputFocus.workbenchScope, bounds: menuArea, kind: 'workspace' });
	afterTest(t, () => {
		control.cancel(); inputFocus.setTarget(null); control.dispose(); quickInput.dispose(); contextMenu.dispose(); group.dispose(); conversation.dispose();
	});
	openObservedConversation(group, conversation, quickInput);
	await setImmediate();
	assert.equal(requests, 1); assert.equal(closes, 0); assert.equal(connection.signal.aborted, false);
	assert.equal(group.model.tabs.length, 1); assert.ok(group.model.activeTab === current);
	assert.ok(inputFocus.target === control.field.focusTarget);
	assert.equal(control.pending, true); assert.equal(control.field.text, '-'); assert.equal(quickInput.visible, false);
	control.cancel();
	openObservedConversation(group, conversation, quickInput);
	await setImmediate();
	const admitted = group.model.activeTab!;
	assert.equal(admitted.kind, 'conversation_observer'); assert.equal(requests, 2);
	group.removeEditor(admitted);
	assert.equal(closes, 1); assert.equal(connection.signal.aborted, true, 'the admitted observer owns its eventual disconnect');
});

test('workspace clear retires an active connection synchronously', async t => {
	const f = fixture(t); await f.conversation.connect(); await f.conversation.sendPrompt('Read');
	f.models.clear(); assert.equal(f.conversation.state, 'disconnected'); assert.equal(f.connections[0].signal.aborted, true);
	assert.equal(f.conversation.entries.length, 0, 'no transcript or source proposals cross workspace teardown');
});

test('workspace clear resets detached projection identity before a same-sized replacement transcript', async t => {
	const f = fixture(t), c = f.conversation;
	const input = new AssistantInput(c); afterTest(t, () => input.dispose());
	await c.connect(); await c.sendPrompt('Old workspace '.repeat(100)); await propose(f);
	f.connections[0].emit({ type: 'turn-completed', turnId: 'old', status: 'completed' });
	const font = {}, measure = (_text: string, start: number, end: number) => end - start;
	input.transcript.update(c.entries, 40, measure, font); input.transcript.layout(0, 30);
	f.models.clear(); // No intervening view frame before new entries occupy the same indices.
	await c.connect(); await c.sendPrompt('New');
	f.connections[1].emit({ type: 'message', turnId: 'new', itemId: 'new', text: 'New reply' });
	f.connections[1].emit({ type: 'turn-completed', turnId: 'new', status: 'completed' });
	input.transcript.update(c.entries, 40, measure, font); input.transcript.layout(0, 30);
	assert.deepEqual(input.transcript.rows.map(row => row.text), ['New', '', 'New reply']);
	assert.equal(input.selection.entry, undefined);
});

test('old stream and delayed prompt failure cannot mutate a replacement conversation', async t => {
	const f = fixture(t), c = f.conversation; await c.connect();
	let fail!: (error: Error) => void;
	f.connections[0].pending = new Promise((_resolve, reject) => { fail = reject; });
	const sent = c.sendPrompt('Old'); c.disconnect(); await c.connect(); await c.sendPrompt('Current');
	fail(new Error('old failure')); await sent;
	f.connections[0].emit({ type: 'closed', error: 'old stream' });
	assert.equal(c.state, 'running'); assert.equal(c.entries.filter(entry => entry.kind === 'user').length, 2);
	assert.ok(!c.entries.some(entry => entry.text.getText().includes('old failure')));
});

test('login cancellation suppresses a late code; old sign-out completion cannot disconnect a replacement', async t => {
	const f = fixture(t), c = f.conversation; await c.connect();
	f.connections[0].account.requiresLogin = true;
	let release!: () => void;
	f.connections[0].pending = new Promise(resolve => { release = () => resolve(undefined); });
	const login = c.startLogin(); const cancel = c.cancelLogin();
	f.connections[0].emit({ type: 'login-started', url: 'https://login', code: 'LATE' });
	assert.equal(c.loginCode, undefined); c.openLoginPage(); assert.equal(f.connections[0].openedLogin, 0);
	release(); await login; await cancel; assert.equal(c.state, 'ready');
	f.connections[0].account.connected = true;
	f.connections[0].pending = new Promise(resolve => { release = () => resolve(undefined); });
	const logout = c.signOut(); c.disconnect(); await c.connect();
	release(); await logout; assert.equal(c.state, 'ready'); assert.equal(f.connections[1].signal.aborted, false);
});

test('message items retain identity, accept Unicode deltas and use the authoritative completed text', async t => {
	const f = fixture(t), c = f.conversation; await c.connect(); await c.sendPrompt('Hello');
	const emit = f.connections[0].emit;
	emit({ type: 'text-delta', turnId: 't', itemId: 'a', text: 'Hi 🐉' });
	const entry = c.entries[1];
	emit({ type: 'text-delta', turnId: 't', itemId: 'a', text: '\nnext' });
	emit({ type: 'message', turnId: 't', itemId: 'a', text: 'Hi 🐉\nnext' });
	assert.equal(entry.resetRevision, 0);
	emit({ type: 'message', turnId: 't', itemId: 'a', text: 'Final' });
	assert.equal(c.entries[1], entry); assert.equal(entry.text.getText(), 'Final'); assert.equal(entry.resetRevision, 1);
	emit({ type: 'text-delta', turnId: 't', itemId: 'b', text: 'Another' }); assert.equal(c.entries.length, 3);
});

test('the prompt captures source authority before asynchronous admission; a later edit is not silently included', async t => {
	const f = fixture(t); await f.conversation.connect();
	await f.conversation.sendPrompt('Use this working copy');
	f.model.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- later\n' }]);
	f.connections[0].emit({ type: 'tool-request', requestId: 'late', name: 'studio_list_sources', arguments: {} });
	await setImmediate();
	const reply = f.connections[0].commands.at(-1)!;
	assert.ok(reply.type === 'tool-result' && !reply.success);
	assert.match(reply.text, /changed|stale/i);
});

test('account transition retires pending reviews before the new account snapshot arrives', async t => {
	const f = fixture(t), c = f.conversation; await c.connect(); await c.sendPrompt('Propose');
	const proposal = await propose(f);
	f.connections[0].emit({ type: 'turn-completed', turnId: 'turn', status: 'completed' });
	f.connections[0].emit({ type: 'account-refreshing' });
	assert.equal(proposal.state, 'stale'); assert.equal(c.canSend, false);
	f.connections[0].emit({ type: 'account-refreshing' }); // Another notification while the read is pending.
	f.connections[0].emit({ type: 'account-changed', account: { connected: false, requiresLogin: true } });
	assert.equal(c.accountRefreshing, false); assert.equal(c.canSend, false);
});

test('implicit connection coalesces and a cancelled pending prompt cannot enter a replacement connection', async t => {
	let release!: () => void, openings = 0;
	const f = fixture(t, async () => { if (++openings === 1) await new Promise<void>(resolve => { release = resolve; }); });
	const c = f.conversation, old = c.sendPrompt('Old draft');
	const connecting = c.connect(); assert.equal(c.connect(), connecting);
	assert.equal(await c.sendPrompt('Duplicate'), false); assert.equal(openings, 1);
	c.disconnect();
	assert.equal(await c.sendPrompt('Current draft'), true);
	release(); assert.equal(await old, false); await connecting;
	assert.equal(openings, 2); assert.equal(f.connections[0].commands.length, 0);
	assert.equal(f.connections[1].commands.length, 1);
	const command = f.connections[1].commands[0];
	assert.ok(command.type === 'start'); assert.equal(command.prompt, 'Current draft');
	assert.equal(c.state, 'running'); assert.equal(c.submitting, false);
});

test('submission and history admission coalesce instead of spamming or retrying commands', async t => {
	const f = fixture(t), c = f.conversation; await c.connect(); const connection = f.connections[0];
	let release!: (reply: AssistantReply | undefined) => void;
	connection.pending = new Promise(resolve => { release = resolve; });
	const sent = c.sendPrompt('First');
	for (let index = 0; index < 100; index++) assert.equal(await c.sendPrompt('Duplicate'), false);
	assert.equal(connection.commands.length, 1); release(undefined); await sent;
	connection.emit({ type: 'turn-completed', turnId: 't', status: 'completed' });
	connection.pending = new Promise(resolve => { release = resolve; });
	const history = c.listHistory(), repeated = c.listHistory(); await setImmediate();
	assert.equal(connection.commands.filter(command => command.type === 'history').length, 1);
	const page = { threads: [], nextCursor: null }; release(page);
	assert.equal(await history, page); assert.equal(await repeated, page);
});

test('model catalog coalesces; settings only change from host events and never enter the transcript', async t => {
	const f = fixture(t), c = f.conversation; await c.connect(); const connection = f.connections[0];
	let release!: (reply: AssistantReply | undefined) => void;
	connection.pending = new Promise(resolve => { release = resolve; });
	const a = c.listModels(), b = c.listModels(); await setImmediate();
	assert.deepEqual(connection.commands, [{ type: 'models' }]);
	const models = { models: [] }; release(models); assert.equal(await a, models); assert.equal(await b, models);
	connection.pending = new Promise(resolve => { release = resolve; });
	const selection = { model: 'catalog-model', effort: 'high', serviceTier: 'priority' };
	const selected = c.configure(selection); await setImmediate();
	assert.equal(c.state, 'configuring'); assert.equal(c.configuration, undefined);
	assert.equal(await c.sendPrompt('Cannot race settings'), false); await assert.rejects(c.configure(selection), /Stop the current operation/);
	assert.deepEqual(connection.commands.at(-1), { type: 'configure', selection });
	connection.emit({ type: 'configuration', configuration: { agent: 'Codex', provider: 'openai', ...selection } });
	release(undefined); await selected; assert.equal(c.state, 'ready');
	assert.equal(c.configuration!.effort, 'high'); assert.equal(c.entries.length, 0);
	assert.equal(connection.commands.filter(command => command.type === 'start').length, 0);
});

test('late settings completion cannot reset work in a replacement connection', async t => {
	const f = fixture(t), c = f.conversation; await c.connect(); const old = f.connections[0];
	let release!: () => void;
	old.pending = new Promise(resolve => { release = () => resolve(undefined); });
	const changing = c.configure({ model: 'catalog-model', effort: 'high', serviceTier: null }); await setImmediate();
	c.disconnect(); await c.sendPrompt('Work in replacement connection'); release(); await changing;
	assert.equal(c.state, 'running'); assert.equal(c.configuration, undefined);
});

test('native queue notifications alone dispatch fresh source context; direct messages keep active turn context', async t => {
	const f = fixture(t), c = f.conversation; await c.sendPrompt('First'); const connection = f.connections[0];
	await c.sendPrompt('Queued'); await c.sendPrompt('Direct', true);
	assert.equal(connection.commands.length, 3);
	const queued = connection.commands[1], direct = connection.commands[2];
	assert.ok(queued.type === 'queue'); assert.equal(queued.prompt, 'Queued');
	assert.ok(direct.type === 'steer'); assert.equal(direct.prompt, 'Direct'); assert.equal(direct.turnId, 't');
	assert.deepEqual(c.entries.filter(entry => entry.kind === 'user').map(entry => entry.text.getText()), ['First'], 'accepted text is not falsely reported consumed');
	f.model.pushEditOperations([{ offset: 0, deleteLength: 0, text: '-- new source\n' }]);
	connection.emit({ type: 'tool-request', requestId: 'old-context', name: 'studio_list_sources', arguments: {} }); await setImmediate();
	let reply = connection.commands.at(-1)!; assert.ok(reply.type === 'tool-result' && !reply.success);
	connection.emit({ type: 'turn-completed', turnId: 't', status: 'completed' });
	const count = connection.commands.length; await setImmediate();
	assert.equal(connection.commands.length, count, 'completion never invokes a browser dequeue loop');
	connection.emit({ type: 'turn-started', turnId: 'queued' });
	connection.emit({ type: 'user-message', turnId: 'queued', itemId: 'queued-item', text: 'Queued' });
	connection.emit({ type: 'tool-request', requestId: 'fresh-context', name: 'studio_list_sources', arguments: {} }); await setImmediate();
	reply = connection.commands.at(-1)!; assert.ok(reply.type === 'tool-result' && reply.success);
	assert.equal(c.state, 'running'); assert.equal(connection.commands.filter(command => command.type === 'start').length, 1);
	connection.emit({ type: 'queue', messages: [{ id: 'waiting', text: 'Keep this' }] });
	await c.interrupt(); await c.interrupt();
	connection.emit({ type: 'turn-completed', turnId: 'queued', status: 'interrupted' });
	assert.equal(c.queuePaused, true); assert.equal(c.queued[0].text, 'Keep this');
	assert.equal(connection.commands.filter(command => command.type === 'interrupt').length, 1);
	assert.equal(connection.commands.filter(command => command.type === 'queue-continue').length, 0);
});

test('history pages are text only, revoke source proposals and retain existing buffers on older-page insertion', async t => {
	const f = fixture(t), c = f.conversation; await c.sendPrompt('Propose'); const connection = f.connections[0];
	const view = new AssistantInput(c); afterTest(t, () => view.dispose());
	const proposal = await propose(f);
	connection.emit({ type: 'turn-completed', turnId: 't', status: 'completed' });
	const thread = { id: 'saved', title: 'Saved conversation', updatedAt: 1 };
	const configuration = { agent: 'Codex', model: 'saved-model', provider: 'openai', effort: 'high', serviceTier: null };
	connection.pending = Promise.resolve({ thread, configuration, entries: [{ kind: 'user', text: 'Saved user' }, { kind: 'status', text: 'Historical tool: studio_propose_edits. No active source/edit rights.' }], nextCursor: 'older' });
	await c.openConversation(thread.id);
	assert.equal(c.configuration, configuration, 'history metadata supplies model/effort without a turn');
	assert.equal(proposal.state, 'stale'); assert.equal(c.thread, thread); assert.equal(c.queuePaused, true);
	assert.ok(c.entries.every(entry => entry.kind !== 'proposal')); assert.throws(() => proposal.apply(), /stale/);
	const retained = c.entries[0], buffer = retained.text;
	view.selection.select(c.entries[0]);
	connection.pending = Promise.resolve({ thread, configuration, entries: [{ kind: 'user', text: 'Older user' }], nextCursor: null });
	await c.loadOlder();
	assert.equal(c.entries[1], retained); assert.equal(c.entries[1].text, buffer); assert.equal(retained.index, 1);
	assert.equal(view.selection.entry, retained);
	assert.deepEqual(c.entries.map(entry => entry.index), [0, 1, 2]); assert.equal(c.olderCursor, null);
	connection.pending = Promise.resolve(configuration); await c.newConversation();
	assert.equal(c.entries.length, 0); assert.equal(c.thread, undefined);
	assert.equal(c.configuration, configuration, 'New receives the process-owned defaults rather than clearing or guessing them');
	assert.deepEqual(connection.commands.at(-1), { type: 'new' });
});

test('late Stop of an idle queue cannot reset a replacement connection with active work', async t => {
	const f = fixture(t), c = f.conversation; await c.connect(); const connection = f.connections[0];
	connection.emit({ type: 'queue', messages: [{ id: 'waiting', text: 'Pending' }] });
	let release!: () => void;
	connection.pending = new Promise(resolve => { release = () => resolve(undefined); });
	const stopping = c.interrupt(); c.disconnect(); await c.connect();
	f.connections[1].emit({ type: 'queue', messages: [] });
	await c.sendPrompt('Replacement work'); release(); await stopping;
	assert.equal(c.state, 'running');
});

test('footer layout is bounded, retained and command-free; activity follows the turn lifetime', async t => {
	const f = fixture(t), c = f.conversation;
	await c.connect(); const connection = f.connections[0];
	const configuration = { agent: 'Codex', model: 'gpt-5.4', provider: 'openai', effort: 'high', serviceTier: 'priority' };
	connection.emit({ type: 'configuration', configuration });
	connection.emit({ type: 'usage', usage: { weeklyRemaining: 63 } });
	connection.emit({ type: 'thread', thread: { id: 'thread', title: 'Steering the mijter enemy', updatedAt: 1 } });
	const measure = (_text: string, start: number, end: number) => end - start;
	const commands = connection.commands.length;
	const retained = new AssistantFooter(), font = {};
	for (const width of [40, 60, 100]) {
		retained.update(c, width, measure, font);
		assert.ok(retained.lines.every(line => line.length <= width));
	}
	assert.equal(connection.commands.length, commands, 'layout never requests a model or polls quota');
	retained.update(c, 100, measure, font); const lines = retained.lines;
	for (let frame = 0; frame < 1000; frame++) retained.update(c, 100, () => assert.fail('unchanged footer must not remeasure'), font);
	assert.equal(retained.lines, lines);
	await c.sendPrompt('Inspect actors');
	const since = c.workStartedAt;
	assert.notEqual(since, undefined);
	connection.emit({ type: 'activity', turnId: 't', label: 'Thinking' }); assert.equal(c.activity, 'Thinking');
	connection.emit({ type: 'activity', turnId: 'other', label: 'Stale' }); assert.equal(c.activity, 'Thinking');
	connection.emit({ type: 'activity', turnId: 't', label: 'Using studio_read_actors' }); assert.equal(c.workStartedAt, since);
	connection.emit({ type: 'turn-completed', turnId: 't', status: 'completed' });
	assert.equal(c.workStartedAt, undefined);
	c.disconnect();
	connection.emit({ type: 'configuration', configuration }); connection.emit({ type: 'usage', usage: { weeklyRemaining: 0 } });
	assert.equal(c.configuration, undefined); assert.equal(c.usage, undefined);
});


test('shared Assistant commands open the explicitly supplied group and picker rather than a stored primary group', t => {
	const f = fixture(t), view = createActualSourcePanes(t), commands = new AssistantChatCommands(f.conversation, new HeadlessClipboard());
	const first = view.firstGroup.model.activeTab, second = view.secondGroup;
	view.first.focus();
	commands.execute('assistant.commands', second, view.secondPart.quickInput);
	assert.ok(view.firstGroup.model.activeTab === first);
	assert.equal(second.model.activeTab?.kind, 'assistant');
	assert.equal(view.secondPart.quickInput.visible, true); assert.equal(view.firstPart.quickInput.visible, false);
	assert.ok(view.editor.editorParts.activeGroup === second);
});

test('late Assistant history stays in its captured group without taking newer sibling focus', async t => {
	const f = fixture(t), view = createActualSourcePanes(t), commands = new AssistantChatCommands(f.conversation, new HeadlessClipboard());
	const input = new AssistantInput(f.conversation), group = view.secondGroup, picker = view.secondPart.quickInput;
	group.openEditor(input); view.update();
	const page = Promise.withResolvers<Awaited<ReturnType<AssistantConversation['listHistory']>>>();
	t.mock.method(f.conversation, 'listHistory', () => page.promise);
	const history = commands.history(input, group, picker);
	view.firstPart.focus(); const focused = inputFocus.target;
	page.resolve({ threads: [], nextCursor: null }); await history;
	assert.equal(input.commandPending, false); assert.equal(picker.visible, true);
	assert.equal(picker.invocationOrigin, input.draft.focusTarget);
	assert.equal(view.firstPart.quickInput.visible, false);
	assert.ok(inputFocus.target === focused); assert.ok(view.editor.editorParts.activeGroup === view.firstGroup);
});

test('Assistant attachment retirement revokes pending history even when the same input is reactivated', async t => {
	const f = fixture(t), view = createActualSourcePanes(t), commands = new AssistantChatCommands(f.conversation, new HeadlessClipboard());
	const input = new AssistantInput(f.conversation), group = view.secondGroup, picker = view.secondPart.quickInput;
	group.openEditor(input); view.update();
	const page = Promise.withResolvers<Awaited<ReturnType<AssistantConversation['listHistory']>>>();
	t.mock.method(f.conversation, 'listHistory', () => page.promise);
	const history = commands.history(input, group, picker);
	group.openEditor(view.secondInput); group.openEditor(input); view.update();
	const focused = inputFocus.target;
	page.resolve({ threads: [], nextCursor: null }); await history;
	assert.equal(input.commandPending, false); assert.equal(picker.visible, false);
	assert.ok(group.model.activeTab === input); assert.ok(inputFocus.target === focused);
});
