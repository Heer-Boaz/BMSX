import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { get } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { text } from 'node:stream/consumers';
import test from 'node:test';

test('Studio serves its own application but reads media, sources and MCP admission from the selected cart', async t => {
	const root = await realpath(await mkdtemp(join(tmpdir(), 'studio-cart-')));
	t.after(() => rm(root, { recursive: true, force: true }));
	const app = join(root, 'app'), cart = join(root, 'game'), exports = join(cart, 'dist');
	await mkdir(app);
	await mkdir(join(exports, 'demo.debug.d'), { recursive: true });
	await mkdir(join(exports, 'system'));
	await writeFile(join(app, 'studio.debug.js'), 'application');
	await writeFile(join(exports, 'studio.debug.js'), 'not the application');
	await writeFile(join(exports, 'demo.debug.rom'), 'cartridge');
	await writeFile(join(exports, 'demo.debug.d', 'index.bin'), 'symbols');
	await writeFile(join(exports, 'system', 'bmsx-bios.debug.rom'), 'system');
	await writeFile(join(cart, 'cart.lua'), 'module<entry>');

	const env = { ...process.env, XDG_CONFIG_HOME: root };
	execFileSync(process.execPath, ['studio/server/setup_https.mjs'], { env, stdio: 'pipe' });
	const ca = await readFile(join(root, 'bmsx/https/rootCA.pem'));
	const server = spawn(process.execPath, ['--import', 'tsx', 'studio/server/serve-dist.mjs', '--dir', app, '--workspace', cart, '--port', '0'],
		{ env, stdio: ['ignore', 'pipe', 'inherit'] });
	const stopped = once(server, 'close');
	try {
		for await (const line of createInterface({ input: server.stdout })) {
			const match = line.match(/https:\/\/localhost:(\d+)\//);
			if (!match) continue;
			const origin = 'https://127.0.0.1:' + match[1];
			const headers = JSON.parse(execFileSync(process.execPath, ['studio/server/studio-mcp-headers.mjs', origin, cart], { env, encoding: 'utf8' }));
			const read = async (path: string) => {
				const [response] = await once(get(origin + path, { ca, headers }), 'response');
				return text(response);
			};
			assert.equal(await read('/studio.debug.js'), 'application');
			assert.equal(await read('/demo.debug.rom'), 'cartridge');
			assert.equal(await read('/demo.debug.d/index.bin'), 'symbols');
			assert.equal(await read('/system/bmsx-bios.debug.rom'), 'system');
			assert.equal(JSON.parse(await read('/__bmsx__/lua?path=cart.lua')).contents, 'module<entry>');
			return;
		}
		assert.fail('Studio server exited before listening');
	} finally { server.kill(); await stopped; }
});
