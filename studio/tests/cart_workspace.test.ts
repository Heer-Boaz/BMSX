import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { get } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { json, text } from 'node:stream/consumers';
import test from 'node:test';

test('Studio serves one MCP endpoint and keeps browser files and sessions scoped to each cart', async t => {
	const root = await realpath(await mkdtemp(join(tmpdir(), 'studio-cart-')));
	t.after(() => rm(root, { recursive: true, force: true }));
	const app = join(root, 'app'), cart = join(root, 'game'), exports = join(cart, 'dist');
	const second = join(root, 'second');
	await mkdir(join(second, 'dist'), { recursive: true });
	await writeFile(join(second, 'dist/demo.rom'), 'other cartridge');
	await mkdir(app);
	await mkdir(join(exports, 'demo.d'), { recursive: true });
	await mkdir(join(exports, 'system'));
	await writeFile(join(app, 'studio.debug.js'), 'application');
	await writeFile(join(exports, 'studio.debug.js'), 'not the application');
	await writeFile(join(exports, 'demo.rom'), 'cartridge');
	await writeFile(join(exports, 'demo.d', 'index.bin'), 'symbols');
	await writeFile(join(exports, 'system', 'bmsx-bios.rom'), 'system');
	await writeFile(join(cart, 'cart.lua'), 'module<entry>');

	const env = { ...process.env, XDG_CONFIG_HOME: root };
	const server = spawn(process.execPath, ['--import', 'tsx', 'studio/server/serve-dist.mjs', '--https', '--dir', app, '--workspace', cart, '--workspace', second, '--port', '0'],
		{ env, stdio: ['ignore', 'pipe', 'inherit'] });
	const stopped = once(server, 'close');
	try {
		for await (const line of createInterface({ input: server.stdout })) {
			const match = line.match(/https:\/\/127\.0\.0\.1:(\d+)\//);
			if (!match) continue;
			const origin = 'https://127.0.0.1:' + match[1];
			const workspace = origin + '/game';
			const ca = await readFile(join(root, 'bmsx/https/rootCA.pem'));
			const [browser] = await once(get(workspace + '/__bmsx__/session', { ca, headers: { 'X-BMSX-Client': 'studio' } }), 'response');
			const headers = { Authorization: 'Bearer ' + (await json(browser) as { token: string }).token };
			const mcp = JSON.parse(execFileSync(process.execPath, ['studio/server/studio-mcp-headers.mjs', origin], { env, encoding: 'utf8' }));
			const [wrongScope] = await once(get(origin + '/__bmsx__/mcp', { ca, headers }), 'response');
			wrongScope.resume();
			assert.equal(wrongScope.statusCode, 401);
			const [wrongApi] = await once(get(workspace + '/__bmsx__/lua?path=cart.lua', { ca, headers: mcp }), 'response');
			wrongApi.resume();
			assert.equal(wrongApi.statusCode, 401);
			const read = async (path: string) => {
				const [response] = await once(get(workspace + path, { ca, headers }), 'response');
				return text(response);
			};
			assert.equal(await read('/studio.debug.js'), 'application');
			assert.equal(await read('/demo.rom'), 'cartridge');
			const [other] = await once(get(origin + '/second/demo.rom', { ca }), 'response');
			assert.equal(await text(other), 'other cartridge');
			const [wrongProject] = await once(get(origin + '/second/__bmsx__/lua?path=cart.lua', { ca, headers }), 'response');
			wrongProject.resume();
			assert.equal(wrongProject.statusCode, 401);
			assert.equal(await read('/demo.d/index.bin'), 'symbols');
			assert.equal(await read('/system/bmsx-bios.rom'), 'system');
			assert.equal(JSON.parse(await read('/__bmsx__/lua?path=cart.lua')).contents, 'module<entry>');
			return;
		}
		assert.fail('Studio server exited before listening');
	} finally { server.kill(); await stopped; }
});
