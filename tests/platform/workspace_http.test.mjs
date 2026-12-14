import { testConfig } from '../helpers/https_fixture.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { request as httpsRequest } from 'node:https';
import { mkdtemp, mkdir, readFile, writeFile, symlink, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { hostname, tmpdir } from 'node:os';

async function fixture(t, host, site = false) {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-http-boundary-'));
	const root = join(directory, 'workspace'), dist = join(root, 'dist');
	await mkdir(dist, { recursive: true });
	await writeFile(join(dist, 'index.html'), '<!doctype html><p>Studio</p>');
	await writeFile(join(dist, 'cart.rom'), 'ROM');
	await writeFile(join(root, 'source.lua'), 'return 1');
	await writeFile(join(directory, 'outside.lua'), 'outside');
	await symlink(directory, join(root, 'escape'));
	await symlink(join(directory, 'outside.lua'), join(dist, 'escape.lua'));
	if (site) {
		await mkdir(join(dist, 'site/game'), { recursive: true });
		await writeFile(join(dist, 'site/index.html'), '<a href="game/">Library</a>');
		await writeFile(join(dist, 'site/game/index.html'), '<body data-default-rom="cart.rom">');
		await writeFile(join(dist, 'site/game/manifest.webmanifest'), '{"start_url":"./"}');
	}
	const child = spawn(process.execPath, [resolve('scripts/serve-dist.mjs'), '--dir', dist, '--port', '0',
		...(site ? ['--site', join(dist, 'site')] : []), ...(host === undefined ? [] : ['--host', host])], { cwd: root, env: { ...process.env, XDG_CONFIG_HOME: testConfig }, stdio: ['ignore', 'pipe', 'pipe'] });
	t.after(async () => {
		const exited = once(child, 'exit'); child.kill(); await exited;
		await rm(directory, { recursive: true, force: true });
	});
	let output = '';
	const address = await new Promise((resolveAddress, reject) => {
		child.on('error', reject);
		child.on('exit', code => reject(new Error(`Server exited ${code}: ${output}`)));
		child.stderr.on('data', bytes => { output += bytes; });
		child.stdout.on('data', bytes => {
			output += bytes;
			const match = (host === '0.0.0.0' ? /On your LAN:\n\s+(https:\/\/[\d.]+:\d+)/ : /(https:\/\/localhost:\d+)/).exec(output);
			if (match) resolveAddress(match[1].replace('localhost', '127.0.0.1'));
		});
	});
	const request = (route, init = {}) => fetch(address + route, init);
	const session = async () => {
		const response = await request('/__bmsx__/session', { headers: { 'X-BMSX-Client': 'studio', Origin: address } });
		assert.equal(response.status, 200);
		assert.equal(response.headers.get('cache-control'), 'no-store');
		return { Authorization: `Bearer ${(await response.json()).workspaceToken}`, Origin: address };
	};
	return { root, directory, address, request, session };
}

test('the site owns library and game URLs while explicit ROM launches retain the development player', async t => {
	const { request } = await fixture(t, '127.0.0.1', true);
	for (const path of ['/', '/index.html']) assert.match(await (await request(path)).text(), /href="game\/"/);
	assert.match(await (await request('/index.html?rom=cart.rom')).text(), /Studio/);
	const game = await request('/game');
	assert.equal(new URL(game.url).pathname, '/game/');
	assert.match(await game.text(), /data-default-rom="cart.rom"/);
	const manifest = await request('/game/manifest.webmanifest');
	assert.equal(manifest.headers.get('content-type'), 'application/manifest+json');
	assert.equal(new URL((await manifest.json()).start_url, manifest.url).href, game.url);
	assert.equal((await request('/game/cart.rom')).status, 404);
});

test('workspace API rejects unauthenticated reads, enumeration and writes before touching files', async t => {
	const { request, root } = await fixture(t);
	for (const route of ['?path=source.lua', '?directory=']) {
		assert.equal((await request('/__bmsx__/lua' + route)).status, 401);
	}
	const response = await request('/__bmsx__/lua', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ path: 'source.lua', contents: 'unauthorized', updatedAt: 1 }) });
	assert.equal(response.status, 401);
	assert.equal((await request('/__bmsx__/assistant/connect', { method: 'POST' })).status, 401);
	assert.equal(await readFile(join(root, 'source.lua'), 'utf8'), 'return 1');
});

test('authorized source CRUD preserves timestamps and exclusive creation', async t => {
	const { request, session } = await fixture(t);
	const headers = await session();
	assert.equal((await request('/__bmsx__/assistant/command', { method: 'POST', headers })).status, 410, 'the ordinary server owns the endpoint, but only Connect opens a process lease');
	const put = (contents, extra = {}) => request('/__bmsx__/lua', { method: 'PUT',
		headers: { ...headers, 'Content-Type': 'application/json', ...extra },
		body: JSON.stringify({ path: 'new/nested/source.lua', contents, updatedAt: 1234567890000 }) });
	assert.equal((await put('return 2', { 'If-None-Match': '*' })).status, 204);
	assert.equal((await put('overwrite', { 'If-None-Match': '*' })).status, 412);
	assert.equal((await put('return 3')).status, 204);
	const response = await request('/__bmsx__/lua?path=new/nested/source.lua', { headers });
	assert.equal(response.headers.get('access-control-allow-origin'), null);
	assert.deepEqual(await response.json(), { path: 'new/nested/source.lua', contents: 'return 3', updatedAt: 1234567890000 });
	const entries = await request('/__bmsx__/lua?directory=new/nested', { headers });
	assert.deepEqual(await entries.json(), [{ name: '.bmsx', type: 'directory' }, { name: 'source.lua', type: 'file' }]);
	assert.equal((await request('/__bmsx__/lua?path=new/nested/source.lua', { method: 'DELETE', headers })).status, 204);
	assert.equal((await request('/__bmsx__/lua?path=new/nested/source.lua', { headers })).status, 404);
});

test('file imports preserve binary bytes, reject replacement and use the same workspace admission', async t => {
	const { request, session, root } = await fixture(t);
	const headers = { ...await session(), 'Content-Type': 'application/octet-stream', 'If-None-Match': '*' };
	const bytes = Buffer.from([0, 255, 128, 13, 10, 1]);
	const path = 'carts/new/res/picture.png';
	const put = (destination, authorization = headers) => request('/__bmsx__/files?path=' + encodeURIComponent(destination), {
		method: 'PUT', headers: authorization, body: bytes,
	});
	assert.equal((await put(path, {})).status, 401);
	assert.equal((await put('../outside.png')).status, 403);
	assert.equal((await put('escape/outside.png')).status, 403);
	assert.equal((await put(path, { ...headers, 'If-None-Match': '' })).status, 428);
	assert.equal((await put(path)).status, 201);
	assert.deepEqual(await readFile(join(root, path)), bytes);
	assert.equal((await put(path)).status, 412);
	assert.equal((await put('source.lua')).status, 412);
	assert.equal(await readFile(join(root, 'source.lua'), 'utf8'), 'return 1');
});

test('concurrent Studio Saves compare the acknowledged source, not the latest file read', async t => {
	const { request, session, root } = await fixture(t), headers = await session();
	const put = (path, contents, expectedSource) => request('/__bmsx__/lua', { method: 'PUT',
		headers: { ...headers, 'Content-Type': 'application/json' },
		body: JSON.stringify({ path, contents, expectedSource, updatedAt: Date.now() }) });
	const results = await Promise.all([put('source.lua', 'first edit', 'return 1'), put('source.lua', 'second edit', 'return 1')]);
	assert.deepEqual(results.map(response => response.status).sort(), [204, 409]);
	const acknowledged = results[0].status === 204 ? 'first edit' : 'second edit';
	assert.equal(await readFile(join(root, 'source.lua'), 'utf8'), acknowledged);
	assert.equal((await put('source.lua', 'stale edit', 'return 1')).status, 409);
	assert.equal((await put('source.lua', 'next edit', acknowledged)).status, 204);
	assert.equal((await put('missing.lua', 'create', null)).status, 204);
	assert.equal((await put('missing.lua', 'replace unexpectedly', null)).status, 409);
	assert.equal((await put('removed.lua', 'recreate unexpectedly', 'old source')).status, 409);
});

test('cross-origin, opaque-origin, rebinding and preflight requests cannot acquire or use workspace authority', async t => {
	const { request, session, address, root } = await fixture(t);
	const authorized = await session();
	for (const origin of ['https://untrusted.example', address.replace('https:', 'http:'), 'null', address.replace('127.0.0.1', 'localhost')]) {
		assert.equal((await request('/__bmsx__/session', { headers: { 'X-BMSX-Client': 'studio', Origin: origin } })).status, 403);
		assert.equal((await request('/__bmsx__/lua?path=source.lua', { headers: { ...authorized, Origin: origin } })).status, 403);
		assert.equal((await request('/__bmsx__/lua?path=source.lua', { method: 'DELETE', headers: { ...authorized, Origin: origin } })).status, 403);
	}
	const rebindingStatus = await new Promise((resolveStatus, reject) => {
		const req = httpsRequest(address + '/__bmsx__/session', { servername: 'localhost', headers: { 'X-BMSX-Client': 'studio', Host: `rebinding.example:${new URL(address).port}` } }, res => {
			res.resume(); resolveStatus(res.statusCode);
		});
		req.on('error', reject); req.end();
	});
	assert.equal(rebindingStatus, 403);
	assert.equal((await request('/__bmsx__/session')).status, 403, 'bootstrap requires a non-simple client request');
	assert.equal((await request('/__bmsx__/session', { method: 'OPTIONS', headers: { Origin: 'https://untrusted.example' } })).status, 403);
	assert.equal(await readFile(join(root, 'source.lua'), 'utf8'), 'return 1');
});

test('workspace and static paths reject traversal and symlink escapes, including creation', async t => {
	const { request, session, directory } = await fixture(t);
	const headers = await session();
	for (const path of ['../outside.lua', 'escape/outside.lua']) {
		assert.equal((await request('/__bmsx__/lua?path=' + encodeURIComponent(path), { headers })).status, 403);
		assert.equal((await request('/__bmsx__/lua', { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' },
			body: JSON.stringify({ path, contents: 'escape write', updatedAt: 1 }) })).status, 403);
		assert.equal((await request('/__bmsx__/lua?path=' + encodeURIComponent(path), { method: 'DELETE', headers })).status, 403);
	}
	assert.equal((await request('/__bmsx__/lua?directory=escape', { headers })).status, 403);
	assert.equal((await request('/escape.lua')).status, 403);
	assert.equal((await request('/..%2foutside.lua')).status, 403);
	assert.equal(await readFile(join(directory, 'outside.lua'), 'utf8'), 'outside');
});

test('LAN Studio shares source and Codex admission through the actual advertised network interface', async t => {
	const { request, session, root } = await fixture(t, '0.0.0.0');
	assert.equal((await request('/index.html')).status, 200);
	assert.equal((await request('/__bmsx__/carts')).status, 200);
	assert.equal((await request('/__bmsx__/lua?path=source.lua')).status, 401);
	assert.equal((await request('/__bmsx__/assistant/connect', { method: 'POST' })).status, 401);
	const headers = await session();
	assert.equal((await request('/__bmsx__/lua', { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' },
		body: JSON.stringify({ path: 'source.lua', contents: 'return 9', updatedAt: 1234567890000 }) })).status, 204);
	assert.equal(await readFile(join(root, 'source.lua'), 'utf8'), 'return 9');
	assert.equal((await request('/__bmsx__/assistant/command', { method: 'POST', headers })).status, 410, 'only an explicit Connect creates the Codex process');
	assert.equal((await request('/__bmsx__/session', { headers: { 'X-BMSX-Client': 'studio', Origin: 'https://hostile.example' } })).status, 403);
	assert.equal((await request('/__bmsx__/lua?path=source.lua', { headers: { ...headers, Origin: 'https://hostile.example' } })).status, 403);
});

test('server host admission accepts literal LAN/IPv6 addresses and its machine name, not rebinding or mismatched ports', async t => {
	const { address } = await fixture(t, '0.0.0.0'), port = new URL(address).port;
	for (const [host, status] of [[`192.0.2.10:${port}`, 200], [`[2001:db8::10]:${port}`, 200], [`${hostname().toLowerCase()}:${port}`, 200], [`${hostname().toLowerCase()}.local:${port}`, 200],
		[`rebinding.example:${port}`, 403], ['192.0.2.10:1', 403]]) {
		const actual = await new Promise((resolveStatus, reject) => {
			const req = httpsRequest(address + '/__bmsx__/session', { servername: 'localhost', headers: { 'X-BMSX-Client': 'studio', Host: host, Origin: `https://${host}` } }, res => {
				res.resume(); resolveStatus(res.statusCode);
			});
			req.on('error', reject); req.end();
		});
		assert.equal(actual, status, host);
	}
});

test('capabilities are process-local; static presentation has no cross-origin or embedding permission', async t => {
	const first = await fixture(t), second = await fixture(t);
	const headers = await first.session();
	assert.equal((await second.request('/__bmsx__/lua?path=source.lua', { headers: { ...headers, Origin: second.address } })).status, 401);
	const response = await first.request('/index.html');
	assert.equal(response.headers.get('access-control-allow-origin'), null);
	assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
	assert.equal(response.headers.get('x-frame-options'), 'DENY');
	assert.equal(response.headers.get('cross-origin-opener-policy'), 'same-origin');
	assert.equal((await first.request('/index.html', { method: 'PUT' })).status, 405);
});
