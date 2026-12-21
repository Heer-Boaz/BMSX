import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { get } from 'node:http';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { existsSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

// Exercise the published CLI and its actual worker URLs, not the checkout's TypeScript loaders.
export async function buildWithStudio(project, target) {
	const kit = join(project, 'node_modules/bmsx-studio');
	const { bin } = JSON.parse(await readFile(join(kit, 'package.json'), 'utf8'));
	const env = { ...process.env, XDG_CONFIG_HOME: dirname(project) };
	const server = spawn(process.execPath, [join(kit, bin['bmsx-studio']), '--port', '0'],
		{ cwd: project, env, stdio: ['ignore', 'pipe', 'inherit'] });
	const stopped = once(server, 'close');
	const client = new Client({ name: 'studio-release', version: '1' });
	try {
		let origin;
		for await (const line of createInterface({ input: server.stdout })) {
			const match = line.match(/http:\/\/127\.0\.0\.1:(\d+)\//);
			if (match) { origin = 'http://127.0.0.1:' + match[1]; break; }
		}
		assert.ok(origin, 'Studio exited before listening');
		assert.equal(existsSync(join(env.XDG_CONFIG_HOME, 'bmsx/https')), false);
		const [rebound] = await once(get(origin, { headers: { Host: 'untrusted.invalid:' + new URL(origin).port } }), 'response');
		rebound.resume();
		assert.equal(rebound.statusCode, 403);
		const sessionUrl = origin + '/__bmsx__/mcp/session';
		assert.equal((await fetch(sessionUrl, { headers: { Origin: 'https://other.invalid', 'X-BMSX-Client': 'studio' } })).status, 403);
		assert.equal((await fetch(sessionUrl)).status, 403);
		assert.equal((await fetch(origin + '/__bmsx__/mcp')).status, 401);
		const page = await fetch(origin);
		assert.equal(page.headers.get('cross-origin-opener-policy'), 'same-origin');
		assert.equal(page.headers.get('cross-origin-embedder-policy'), 'require-corp');
		assert.equal(page.url, `${origin}/studio.debug.html?rom=${target}.rom`);
		const html = await page.text();
		assert.match(html, /&quot;kind&quot;:&quot;http&quot;/);
		const native = join(kit, 'node/server/bin', `process-scope-${process.platform}-${process.arch}${process.platform === 'win32' ? '.exe' : ''}`);
		assert.equal(html.includes('&quot;assistant&quot;:'), existsSync(native));
		const helper = join(kit, bin['bmsx-studio-mcp-headers']);
		const headers = JSON.parse(execFileSync(process.execPath, [helper, origin], { cwd: dirname(project), env }));
		await client.connect(new StreamableHTTPClientTransport(new URL('/__bmsx__/mcp', origin), { requestInit: { headers } }));
		const call = async (name, args) => {
			const reply = await client.callTool({ name, arguments: args });
			assert.ok(!reply.isError, reply.content[0].text);
			return reply.structuredContent.result;
		};
		const { workspaces: [{ workspace }] } = await call('studio_list_workspaces', {});
		// The project built the ROM before Studio started. There is no build job to look up.
		const { session } = await call('studio_start_headless', { workspace, requestId: crypto.randomUUID(), target });
		await call('studio_close_headless', { session: session.id, discardUnsaved: false });
		const requestId = crypto.randomUUID();
		await call('studio_build_cart', { workspace, requestId, target });
		let build;
		const deadline = AbortSignal.timeout(30000);
		do {
			deadline.throwIfAborted();
			await delay(150);
			build = await call('studio_read_build', { workspace, requestId, log: true });
		} while (build.job.state === 'running' || build.job.state === 'queued');
		assert.equal(build.job.state, 'completed', build.log);
	} finally {
		await client.close();
		server.kill();
		await stopped;
	}
}
