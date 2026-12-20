import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { setDefaultCACertificates } from 'node:tls';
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
			const match = line.match(/https:\/\/localhost:(\d+)\//);
			if (match) { origin = 'https://127.0.0.1:' + match[1]; break; }
		}
		assert.ok(origin, 'Studio exited before listening');
		setDefaultCACertificates([await readFile(join(env.XDG_CONFIG_HOME, 'bmsx/https/rootCA.pem'), 'utf8')]);
		const page = await fetch(origin);
		assert.equal(page.url, `${origin}/studio.debug.html?rom=${target}.debug.rom`);
		assert.match(await page.text(), /&quot;kind&quot;:&quot;http&quot;/);
		const helper = join(kit, dirname(bin['bmsx-studio-codex']), 'studio-mcp-headers.mjs');
		const headers = JSON.parse(execFileSync(process.execPath, [helper, origin], { cwd: project, env }));
		await client.connect(new StreamableHTTPClientTransport(new URL('/__bmsx__/mcp', origin), { requestInit: { headers } }));
		const call = async (name, args) => {
			const reply = await client.callTool({ name, arguments: args });
			assert.ok(!reply.isError, reply.content[0].text);
			return reply.structuredContent.result;
		};
		const requestId = crypto.randomUUID();
		await call('studio_build_cart', { requestId, target });
		let build;
		const deadline = AbortSignal.timeout(30000);
		do {
			deadline.throwIfAborted();
			await delay(150);
			build = await call('studio_read_build', { requestId, log: true });
		} while (build.job.state === 'running' || build.job.state === 'queued');
		assert.equal(build.job.state, 'completed', build.log);
		const { session } = await call('studio_start_headless', { requestId: crypto.randomUUID(), buildRequestId: requestId, sourceAccess: 'review' });
		await call('studio_close_headless', { session: session.id, discardUnsaved: false });
	} finally {
		await client.close();
		server.kill();
		await stopped;
	}
}
