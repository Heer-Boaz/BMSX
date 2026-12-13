import assert from 'node:assert/strict';
import test from 'node:test';
import { access } from 'node:fs/promises';
import { createStudioServer } from '../helpers/studio_server.mjs';

test('an unavailable native Codex daemon cannot take down the Studio server', { timeout: 15000 }, async t => {
	const server = await createStudioServer(t);
	for (let attempt = 0; attempt < 2; attempt++) {
		const viewer = await fetch(`${server.address}/__bmsx__/conversations/connect`, { method: 'POST', headers: server.headers });
		assert.equal(viewer.status, 503);
		await viewer.text();
		const session = await fetch(`${server.address}/__bmsx__/session`, { headers: { 'X-BMSX-Client': 'studio' } });
		assert.equal(session.status, 200);
		await session.body!.cancel();
	}
	await assert.rejects(access(server.trace), { code: 'ENOENT' });
});
