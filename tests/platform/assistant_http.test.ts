import { testCredentials } from '../helpers/https_fixture.mjs';
import { PNG } from 'pngjs';
import { randomBytes, randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:https';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AssistantHttpApi } from '../../hosts/node/assistant/http_api';
import type { AssistantProvider, AssistantProviderEvent, AssistantProviderOptions, Json } from '../../hosts/node/assistant/provider';
import { BUILD_TOOLS } from '../../hosts/node/builds/tools';
import { StudioBuildJobs } from '../../hosts/node/builds/jobs';
import { WorkspaceProjects } from '../../hosts/node/workspace/projects';
import { isBuildTerminal, type StudioBuildJob } from '../../hosts/common/studio_builds';
import type { AssistantConfiguration, AssistantEvent, AssistantSourceReference, AssistantToolResult } from '../../hosts/common/assistant_protocol';
import { AssistantHttpConnection } from '../../ide/browser/assistant_connection';
import { StudioHttpSession } from '../../ide/browser/http_session';
import { HttpWorkspaceRecordProvider } from '../../ide/browser/workspace_records';
import { WorkspaceHttpSession, HttpError } from '../../scripts/dev/http_security.mjs';
import { handleWorkspaceRequest } from '../../scripts/dev/workspace_api.mjs';
import { afterTest } from '../helpers/test_cleanup';

const tools = [{ name: 'studio_read', description: 'Read a Studio source', inputSchema: { type: 'object', properties: { resource: { type: 'string' } },
	required: ['resource'], additionalProperties: false } }];
const CONFIGURATION: AssistantConfiguration = { agent: 'scripted', model: 'scripted-model', provider: 'scripted', effort: null, serviceTier: null };

/** One provider turn as a test writes it: Studio tool calls and events, ended by returning or by interrupt. */
type ProviderTurn = { id: string; signal: AbortSignal; call: (tool: string, args: Json) => Promise<AssistantToolResult>; emit: (event: AssistantProviderEvent) => void };
type ProviderScript = (turn: ProviderTurn) => Promise<void>;

/**
 * A provider behind the real HTTP API. It starts, interrupts and closes turns, publishes
 * queued messages, and closes when the API retires its lifetime; anything else is unscripted.
 */
class ScriptedProvider implements AssistantProvider {
	public readonly configuration = CONFIGURATION;
	public readonly accountUsage = { weeklyRemaining: null };
	public readonly models = { list: async () => ({ models: [] }) };
	public readonly prompts: string[] = [];
	public readonly pauses: boolean[] = [];
	public readonly closed: Promise<void>;
	public isClosed = false;
	private readonly ended = Promise.withResolvers<void>();
	private turn: AbortController | undefined;

	public constructor(public readonly options: AssistantProviderOptions, private readonly script: ProviderScript) {
		this.closed = this.ended.promise;
		options.signal.addEventListener('abort', () => void this.close(), { once: true });
	}

	public async readAccount() { return { connected: true, requiresLogin: false }; }

	public async startTurn(prompt: string, _reviews: unknown, _queued?: boolean, references?: readonly AssistantSourceReference[], images?: readonly string[]): Promise<string> {
		const id = `turn-${this.prompts.push(prompt)}`, lifetime = this.turn = new AbortController();
		const emit = (event: AssistantProviderEvent) => { if (!this.isClosed) this.options.onEvent(event); };
		emit({ type: 'turn-started', turnId: id });
		emit({ type: 'user-message', turnId: id, itemId: `${id}:user`, text: prompt, references, images });
		void this.script({ id, signal: lifetime.signal, emit, call: (tool, args) => this.options.executeTool({ tool, arguments: args }, lifetime.signal) })
			.then(() => 'completed' as const, () => lifetime.signal.aborted ? 'interrupted' as const : 'failed' as const)
			.then(status => emit({ type: 'turn-completed', turnId: id, status }));
		return id;
	}

	public async enqueue(prompt: string, _reviews: unknown, references?: readonly AssistantSourceReference[], images?: readonly string[]): Promise<void> {
		this.options.onEvent({ type: 'queue', messages: [{ id: 'queued-1', text: prompt, references, images }] });
	}

	public async interrupt(): Promise<void> { this.turn?.abort(new Error('Interrupted')); }
	public setEventStreamPaused(paused: boolean): void { this.pauses.push(paused); }
	public async close(): Promise<void> {
		this.isClosed = true;
		this.turn?.abort(new Error('Provider closed'));
		this.ended.resolve();
	}

	public steer(): Promise<string> { throw new Error('Unscripted steer'); }
	public updateQueued(): Promise<void> { throw new Error('Unscripted queue update'); }
	public deleteQueued(): Promise<void> { throw new Error('Unscripted queue delete'); }
	public listHistory(): never { throw new Error('Unscripted history'); }
	public selectThread(): never { throw new Error('Unscripted thread selection'); }
	public readOlder(): never { throw new Error('Unscripted older history'); }
	public configure(): Promise<void> { throw new Error('Unscripted configuration'); }
	public startLogin(): Promise<void> { throw new Error('Unscripted login'); }
	public cancelLogin(): Promise<void> { throw new Error('Unscripted login cancel'); }
	public signOut(): Promise<void> { throw new Error('Unscripted sign-out'); }
}

async function fixture(t: TestContext, script: ProviderScript = async () => {}, buildJobs?: StudioBuildJobs) {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-assistant-http-'));
	const providers: ScriptedProvider[] = [];
	const api = new AssistantHttpApi({ tools, openLoginPage: () => assert.fail('No browser is opened in the transport fixture'),
		open: async options => { const provider = new ScriptedProvider(options, script); providers.push(provider); return provider; } }, buildJobs);
	const authority = new WorkspaceHttpSession('127.0.0.1', root);
	const requests = new Map<string, number>();
	const server = createServer(testCredentials, async (request, response) => {
		try {
			const url = new URL(request.url!, 'https://local');
			requests.set(url.pathname, (requests.get(url.pathname) ?? 0) + 1);
			if (url.pathname === '/__bmsx__/session') authority.bootstrap(request, response);
			else {
				authority.authorize(request);
				if (url.pathname === '/__bmsx__/lua') await handleWorkspaceRequest(root, request, response, url);
				else await api.handle(request, response, url.pathname);
			}
		} catch (error) {
			if (response.headersSent) response.destroy(error as Error);
			else response.writeHead(error instanceof HttpError ? error.status : 500).end(String(error));
		}
	});
	server.listen(0, '127.0.0.1'); await once(server, 'listening');
	const address = `https://127.0.0.1:${(server.address() as { port: number }).port}`;
	const session = new StudioHttpSession(address);
	afterTest(t, async () => {
		await api.close(); server.closeAllConnections();
		await new Promise<void>(resolve => server.close(() => resolve()));
		await rm(root, { recursive: true });
	});
	const open = async (http = session) => {
		const events: AssistantEvent[] = [], waiting: { predicate: (event: AssistantEvent) => boolean; resolve: (event: AssistantEvent) => void }[] = [];
		const client = await AssistantHttpConnection.open(http, t.signal, event => {
			events.push(event);
			for (let i = waiting.length - 1; i >= 0; --i) {
				if (waiting[i].predicate(event)) { waiting[i].resolve(event); waiting.splice(i, 1); }
			}
		});
		const connected = events[0]; assert.ok(connected.type === 'connected');
		return { client, events, lease: connected.lease,
			wait(predicate: (event: AssistantEvent) => boolean) {
				const event = events.find(predicate);
				return event ? Promise.resolve(event) : new Promise<AssistantEvent>(resolve => waiting.push({ predicate, resolve }));
			} };
	};
	const command = async (lease: string, data: unknown) => fetch(`${address}/__bmsx__/assistant/command`, { method: 'POST',
		headers: { Authorization: `Bearer ${await session.connect()}`, 'X-BMSX-Assistant-Lease': lease, 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
	const prompts = () => providers.flatMap(provider => provider.prompts);
	return { address, api, providers, prompts, root, requests, open, command, session };
}

/** A turn that asks Studio for one source and waits for the reply. */
const readSource = (results: AssistantToolResult[] = []): ProviderScript => async turn => { results.push(await turn.call('studio_read', { resource: 'cart.lua' })); };

test('origin/session admission precedes provider access; no provider exists merely because the endpoint is enabled', async t => {
	const f = await fixture(t);
	const endpoint = `${f.address}/__bmsx__/assistant/connect`;
	assert.equal((await fetch(endpoint, { method: 'POST' })).status, 401);
	assert.equal((await fetch(endpoint, { method: 'POST', headers: { Origin: 'https://hostile.example' } })).status, 403);
	assert.equal((await fetch(endpoint, { method: 'POST', headers: { Authorization: `Bearer ${await f.session.connect()}`, Origin: 'null' } })).status, 403);
	assert.equal(f.providers.length, 0);
});

test('one lease multiplexes a Studio tool and rejects wrong/replayed replies or arbitrary provider operations', async t => {
	const results: AssistantToolResult[] = [];
	const f = await fixture(t, readSource(results));
	const c = await f.open();
	assert.equal(c.client.account.requiresLogin, false);
	assert.deepEqual(f.providers[0].options.tools.map(tool => tool.name), ['studio_read'], 'the provider receives exactly the tools the composition supplies');
	await assert.rejects(f.open(), /409/);
	assert.equal((await f.command(c.lease, { type: 'config/value/write', keyPath: 'sandbox_mode', value: 'danger-full-access' })).status, 400);
	const turn = await c.client.send({ type: 'start', reviews: [], prompt: 'Read source through Studio' });
	const call = await c.wait(event => event.type === 'tool-request'); assert.ok(call.type === 'tool-request');
	assert.deepEqual(call.arguments, { resource: 'cart.lua' });
	assert.equal((await f.command('another-tab', { type: 'tool-result', requestId: call.requestId, success: true, text: 'WRONG' })).status, 410);
	await c.client.send({ type: 'tool-result', requestId: call.requestId, success: true, text: 'UNSAVED RECEIPT FROM BROWSER' });
	const completed = await c.wait(event => event.type === 'turn-completed'); assert.ok(completed.type === 'turn-completed');
	assert.ok(turn && 'turnId' in turn); assert.equal(completed.turnId, turn.turnId); assert.equal(completed.status, 'completed');
	assert.deepEqual(results, [{ success: true, text: 'UNSAVED RECEIPT FROM BROWSER', images: undefined }]);
	assert.equal((await f.command(c.lease, { type: 'tool-result', requestId: call.requestId, success: true, text: 'REPLAY' })).status, 409);
	c.client.close(); await c.client.closed;
	assert.equal(c.client.signal.aborted, true);
	await f.providers[0].closed;
});

test('interrupt retires the pending browser tool before turn completion; a late reply cannot be accepted', async t => {
	const f = await fixture(t, readSource()), c = await f.open();
	await c.client.send({ type: 'start', reviews: [], prompt: 'Wait on a tool' });
	const call = await c.wait(event => event.type === 'tool-request'); assert.ok(call.type === 'tool-request');
	await c.client.send({ type: 'interrupt' });
	const cancelled = await c.wait(event => event.type === 'tool-cancelled'); assert.ok(cancelled.type === 'tool-cancelled');
	assert.equal(cancelled.requestId, call.requestId);
	const completed = await c.wait(event => event.type === 'turn-completed'); assert.ok(completed.type === 'turn-completed');
	assert.equal(completed.status, 'interrupted');
	assert.equal((await f.command(c.lease, { type: 'tool-result', requestId: call.requestId, success: true, text: 'LATE' })).status, 409);
	c.client.close(); await c.client.closed;
});

test('event-stream disconnect closes the provider; explicit reconnect gets new rights and cannot resurrect the old tool', async t => {
	const f = await fixture(t, readSource()), first = await f.open();
	await first.client.send({ type: 'start', reviews: [], prompt: 'Wait on the first connection' });
	const call = await first.wait(event => event.type === 'tool-request'); assert.ok(call.type === 'tool-request');
	first.client.close(); await first.client.closed;
	await f.providers[0].closed;
	const second = await f.open();
	assert.notEqual(second.lease, first.lease);
	assert.equal((await f.command(first.lease, { type: 'tool-result', requestId: call.requestId, success: true, text: 'OLD' })).status, 410);
	assert.equal((await f.command(second.lease, { type: 'tool-result', requestId: call.requestId, success: true, text: 'RETARGET' })).status, 409);
	assert.deepEqual(f.prompts(), ['Wait on the first connection'], 'reconnect never replays the previous prompt');
	second.client.close(); await second.client.closed;
});

test('losing the HTTP response after an accepted start closes the lease and never repeats the prompt', async t => {
	const f = await fixture(t, readSource()), c = await f.open();
	const fetch = globalThis.fetch;
	let commands = 0;
	t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
		const response = await fetch(url, init);
		if (String(url).endsWith('/assistant/command')) {
			commands++;
			await response.text();
			await c.wait(event => event.type === 'tool-request');
			throw new TypeError('Simulated lost response after accepted start');
		}
		return response;
	});
	await assert.rejects(c.client.send({ type: 'start', reviews: [], prompt: 'Exactly one accepted prompt' }), /lost response/);
	await c.client.closed;
	assert.equal(c.client.signal.aborted, true);
	assert.equal(commands, 1); assert.deepEqual(f.prompts(), ['Exactly one accepted prompt']);
});

test('platform shutdown joins a provider with a pending tool', async t => {
	const f = await fixture(t, readSource()), c = await f.open();
	await c.client.send({ type: 'start', reviews: [], prompt: 'Wait until server shutdown' });
	await c.wait(event => event.type === 'tool-request');
	await f.api.close(); await c.client.closed;
	assert.equal(c.client.signal.aborted, true);
	assert.equal(f.providers[0].isClosed, true);
	assert.equal(f.prompts().length, 1);
});

test('an interrupted accepted response body retires the lease just like losing the response headers', async t => {
	const f = await fixture(t, readSource()), c = await f.open();
	const fetch = globalThis.fetch;
	let commands = 0;
	t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
		const response = await fetch(url, init);
		if (String(url).endsWith('/assistant/command')) {
			commands++;
			await response.text();
			await c.wait(event => event.type === 'tool-request');
			return new Response('{"turnId":', { status: 200, headers: { 'Content-Type': 'application/json' } });
		}
		return response;
	});
	await assert.rejects(c.client.send({ type: 'start', reviews: [], prompt: 'Exactly one accepted prompt, incomplete response body' }), SyntaxError);
	await c.client.closed;
	assert.equal(c.client.signal.aborted, true);
	assert.equal(commands, 1); assert.equal(f.prompts().length, 1);
});

test('capability rejection expires shared admission but does not renew or replay an assistant command', async t => {
	const f = await fixture(t), c = await f.open();
	const fetch = globalThis.fetch, paths: string[] = [];
	t.mock.method(globalThis, 'fetch', (url: string, init: RequestInit) => {
		const path = new URL(String(url)).pathname; paths.push(path);
		return path.endsWith('/command') ? Promise.resolve(new Response('Expired capability', { status: 401 })) : fetch(url, init);
	});
	await assert.rejects(c.client.send({ type: 'start', reviews: [], prompt: 'Do not repeat this prompt' }), /401/);
	await c.client.closed;
	assert.equal(c.client.signal.aborted, true);
	assert.deepEqual(paths, ['/__bmsx__/assistant/command']);
	assert.equal(f.prompts().length, 0);
	await f.session.connect();
	assert.deepEqual(paths, ['/__bmsx__/assistant/command', '/__bmsx__/session'], 'only a subsequent explicit operation renews platform admission');
});

test('large framed messages backpressure the stream without revoking the lease', async t => {
	const text = 'X'.repeat(9 * 1024 * 1024);
	const f = await fixture(t, async turn => turn.emit({ type: 'message', turnId: turn.id, itemId: 'large', text }));
	const c = await f.open();
	await c.client.send({ type: 'start', reviews: [], prompt: 'Exercise a large framed event' });
	await c.wait(event => event.type === 'turn-completed');
	assert.ok(c.events.some(event => event.type === 'message' && event.text === text));
	assert.equal(c.client.signal.aborted, false);
	assert.ok(f.providers[0].pauses.includes(true) && f.providers[0].pauses.at(-1) === false, 'the provider is paused for the full stream and resumed on drain');
	await f.api.close(); await c.client.closed;
});

test('the assistant connection and source IO share one platform admission; disconnecting the assistant keeps the file transport', async t => {
	const f = await fixture(t, readSource());
	await writeFile(join(f.root, 'source.lua'), 'return 1');
	const session = new StudioHttpSession(f.address), records = new HttpWorkspaceRecordProvider(session);
	const [c, source] = await Promise.all([f.open(session), records.read('source.lua')]);
	assert.equal(f.requests.get('/__bmsx__/session'), 1, 'simultaneous file and assistant admission share one capability request');
	await c.client.send({ type: 'start', reviews: [], prompt: 'Read a browser-owned source receipt' });
	const call = await c.wait(event => event.type === 'tool-request'); assert.ok(call.type === 'tool-request');
	await c.client.send({ type: 'tool-result', requestId: call.requestId, success: true, text: '-- UNSAVED 🐉 browser receipt\n' + source!.contents });
	await c.wait(event => event.type === 'turn-completed');
	c.client.close(); await c.client.closed;
	await records.write('source.lua', { contents: 'return 2', updatedAt: 1234567890000 }, true);
	assert.equal((await records.read('source.lua'))!.contents, 'return 2');
	assert.equal(await readFile(join(f.root, 'source.lua'), 'utf8'), 'return 2');
	assert.equal(f.requests.get('/__bmsx__/session'), 1);
});

test('a large screenshot crosses HTTP commands and queue events without revoking the connection', async t => {
	const png = new PNG({ width: 2048, height: 1152 }); png.data.set(randomBytes(png.data.length));
	for (let offset = 3; offset < png.data.length; offset += 4) png.data[offset] = 255;
	const image = `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`;
	assert.ok(image.length > 8 * 1024 * 1024);
	const f = await fixture(t, turn => new Promise((_resolve, reject) => turn.signal.addEventListener('abort', () => reject(turn.signal.reason), { once: true })));
	const c = await f.open();
	await c.client.send({ type: 'start', reviews: [], prompt: '', images: [image] });
	const message = await c.wait(event => event.type === 'user-message');
	assert.ok(message.type === 'user-message'); assert.equal(message.images![0], image);
	await c.client.send({ type: 'queue', reviews: [], prompt: 'Same screenshot later', images: [image] });
	const queued = await c.wait(event => event.type === 'queue' && event.messages.length === 1);
	assert.ok(queued.type === 'queue'); assert.equal(queued.messages[0].images![0], image);
	assert.equal(c.client.signal.aborted, false);
	await c.client.send({ type: 'interrupt' }); await c.wait(event => event.type === 'turn-completed');
	c.client.close(); await c.client.closed;
});

test('the provider calls server-owned build tools; disconnecting chat does not cancel the admitted producer', { timeout: 30000 }, async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-assistant-build-'));
	const projects = new WorkspaceProjects(process.cwd(), join(root, 'workspace'));
	const jobs = await StudioBuildJobs.open(process.cwd(), root, projects);
	afterTest(t, async () => { await jobs.close(); await projects.close(); await rm(root, { recursive: true, force: true }); });
	const request = { requestId: randomUUID(), target: 'cpu_soak', debug: true, optLevel: 0 };
	const completed = Promise.withResolvers<StudioBuildJob>();
	jobs.subscribe(({ job }) => { if (job.request.requestId === request.requestId && isBuildTerminal(job.state)) completed.resolve(job); });
	const receipt = Promise.withResolvers<AssistantToolResult>();
	const f = await fixture(t, async turn => {
		receipt.resolve(await turn.call('studio_build_cart', request));
		await new Promise((_resolve, reject) => turn.signal.addEventListener('abort', () => reject(turn.signal.reason), { once: true }));
	}, jobs);
	const c = await f.open();
	assert.deepEqual(f.providers[0].options.tools.map(tool => tool.name), ['studio_read', ...BUILD_TOOLS.map(tool => tool.name)]);
	await c.client.send({ type: 'start', reviews: [], prompt: 'Build the saved cartridge without installing or resetting it.' });
	const result = await receipt.promise;
	assert.equal(result.success, true);
	assert.deepEqual(JSON.parse(result.text).request, request);
	assert.equal(c.events.some(event => event.type === 'tool-request'), false, 'server-owned tools never reach the browser');
	c.client.close(); await c.client.closed;
	const job = await completed.promise;
	assert.equal(job.state, 'completed', job.error);
	const artifact = await jobs.artifacts.read(job.artifact!);
	assert.equal(artifact.recipe.domain, 'cart');
	assert.equal(artifact.target, request.target);
});
