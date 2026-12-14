import { testCredentials, testConfig } from '../helpers/https_fixture.mjs';
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:https';
import { createServer as createTcpServer, type Socket } from 'node:net';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { WorkspaceHttpSession } from '../../scripts/dev/http_security.mjs';
import { afterTest } from '../helpers/test_cleanup';

const helper = resolve('scripts/dev/studio-mcp-headers.mjs');

/** Codex runs the headers helper as a one-shot child; it owns its only connection. */
function runHelper(args: string[]) {
	return new Promise<{ code: number; signal: NodeJS.Signals | null; stdout: string; stderr: string; elapsedMs: number }>(resolve => {
		const started = performance.now();
		const child = execFile(process.execPath, [helper, ...args], { env: { XDG_CONFIG_HOME: testConfig, PATH: process.env.PATH, NODE_OPTIONS: '' } }, (error, stdout, stderr) => {
			clearTimeout(deadline);
			resolve({ code: error === null ? 0 : Number(error.code), signal: error?.signal ?? null, stdout, stderr, elapsedMs: performance.now() - started });
		});
		const deadline = setTimeout(() => child.kill('SIGKILL'), 25000);
	});
}

async function studioSession(t: TestContext) {
	const root = await realpath(await mkdtemp(join(tmpdir(), 'bmsx-mcp-headers-')));
	const session = new WorkspaceHttpSession('127.0.0.1', root);
	const server = createServer(testCredentials, (request, response) => {
		try { session.bootstrap(request, response); }
		catch (error) { response.writeHead((error as { status?: number }).status ?? 500).end(String(error)); }
	});
	server.listen(0, '127.0.0.1'); await once(server, 'listening');
	afterTest(t, async () => {
		server.closeAllConnections();
		await new Promise<void>(resolve => server.close(() => resolve()));
		await rm(root, { recursive: true });
	});
	return { root, address: `https://127.0.0.1:${(server.address() as { port: number }).port}` };
}

test('the headers helper emits the workspace capability only for the workspace the server serves', async t => {
	const f = await studioSession(t);
	const admitted = await runHelper([f.address, f.root]);
	assert.equal(admitted.code, 0, admitted.stderr);
	const { workspaceToken } = await (await fetch(`${f.address}/__bmsx__/session`, { headers: { 'X-BMSX-Client': 'studio' } })).json();
	assert.deepEqual(JSON.parse(admitted.stdout), { Authorization: `Bearer ${workspaceToken}` });
	const other = await runHelper([f.address, tmpdir()]);
	assert.notEqual(other.code, 0);
	assert.equal(other.stdout, '');
	assert.match(other.stderr, /workspace mismatch/);
	assert.doesNotMatch(other.stderr, /Authorization|Bearer/);
});

test('a stalled TLS connection releases the helper before native MCP startup expires', async t => {
	const sockets = new Set<Socket>();
	const stalled = createTcpServer(socket => {
		sockets.add(socket);
		socket.on('data', () => {});
		socket.on('error', () => {});
		socket.once('close', () => sockets.delete(socket));
	});
	stalled.listen(0, '127.0.0.1'); await once(stalled, 'listening');
	afterTest(t, async () => {
		for (const socket of sockets) socket.destroy();
		await new Promise<void>(resolve => stalled.close(() => resolve()));
	});
	const result = await runHelper([`https://127.0.0.1:${(stalled.address() as { port: number }).port}`, process.cwd()]);
	assert.equal(result.code, 1, result.stderr);
	assert.equal(result.signal, null, 'admission failure must close its socket without deadline termination');
	assert.ok(result.elapsedMs < 8500, `admission retained its connection for ${result.elapsedMs} ms`);
	assert.equal(result.stdout, '', 'failed admission must not emit capability headers');
});
