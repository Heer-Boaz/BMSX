import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { renderStudioPage, STUDIO_CONFIGURATION_ELEMENT, STANDALONE_STUDIO_CONFIGURATION } from '../../scripts/products/studio_page.ts';
import { createAssistantEntryFixture as fixture } from '../helpers/assistant_entry_fixture.mjs';


test('the ordinary LAN server exposes Studio admission without starting Codex or opening its profile', { timeout: 15000 }, async t => {
	const f = await fixture(t, '0.0.0.0');
	assert.equal((await f.request('/index.html')).status, 200);
	assert.equal((await f.request('/__bmsx__/session', { headers: { 'X-BMSX-Client': 'studio', Origin: f.address } })).status, 200);
	assert.equal((await f.request('/__bmsx__/assistant/connect', { method: 'POST' })).status, 401);
	await assert.rejects(access(f.state), { code: 'ENOENT' });
	await assert.rejects(access(f.trace), { code: 'ENOENT' });
});

test('only the Studio application route supplies services; static pages and packaged standalone configuration stay unchanged', async t => {
	const f = await fixture(t);
	const response = await f.request('/studio.debug.html'), html = await response.text();
	const { chromium } = await import('playwright');
	const browser = await chromium.launch({ args: ['--no-sandbox'] });
	t.after(() => browser.close());
	const page = await browser.newPage();
	await page.setContent(html);
	assert.deepEqual(await page.evaluate(() => JSON.parse(document.getElementById('bmsx-studio-configuration').dataset.settings)),
		{ workspace: { kind: 'http', baseUrl: '' }, assistant: '', conversations: '', server: { baseUrl: '', tools: true, builds: true, projects: true } });
	const standalone = await readFile(join(f.dist, 'studio.debug.html'), 'utf8');
	await page.setContent(standalone);
	assert.deepEqual(await page.evaluate(() => JSON.parse(document.getElementById('bmsx-studio-configuration').dataset.settings)), STANDALONE_STUDIO_CONFIGURATION);
	assert.equal((await f.request('/studio.debug.html', { method: 'HEAD' })).headers.get('Content-Length'), response.headers.get('Content-Length'));
	await writeFile(join(f.dist, 'unrelated.html'), standalone);
	assert.equal(await (await f.request('/unrelated.html')).text(), standalone);
	// Quoted bootstrap data must stay data, not turn into HTML or another capability.
	const configuration = { workspace: { kind: 'browser' }, conversations: '/history?x="<&$&' };
	await page.setContent(renderStudioPage(`<!doctype html>${STUDIO_CONFIGURATION_ELEMENT}`, configuration));
	assert.deepEqual(await page.evaluate(() => JSON.parse(document.getElementById('bmsx-studio-configuration').dataset.settings)), configuration);
	await assert.rejects(access(f.trace), { code: 'ENOENT' });
});

test('the ordinary server authorizes first and opens Codex only on explicit Connect, without a launch flag or loader', { timeout: 15000 }, async t => {
	const f = await fixture(t), { address, child, exited } = f;
	const endpoint = `${address}/__bmsx__/assistant/connect`;
	assert.equal((await f.request('/index.html')).status, 200);
	assert.equal((await fetch(endpoint, { method: 'POST' })).status, 401);
	assert.equal((await fetch(endpoint, { method: 'POST', headers: { Origin: 'https://untrusted.example' } })).status, 403);
	await assert.rejects(access(f.state), { code: 'ENOENT' });
	const admission = await fetch(`${address}/__bmsx__/session`, { headers: { 'X-BMSX-Client': 'studio' } });
	const { workspaceToken } = await admission.json();
	assert.equal((await fetch(endpoint, { headers: { Authorization: `Bearer ${workspaceToken}` } })).status, 405);
	await assert.rejects(access(f.state), { code: 'ENOENT' });
	await assert.rejects(access(f.trace), { code: 'ENOENT' });
	const response = await fetch(endpoint, { method: 'POST', headers: { Authorization: `Bearer ${workspaceToken}` } });
	assert.equal(response.status, 503);
	assert.ok((await response.text()).length > 0, 'a CLI that cannot speak the protocol fails the connect with a reason');
	// initialize reports the native version; no unsupervised --version process
	// runs alongside the owned App Server, nor before an explicit Connect.
	const invocations = (await readFile(f.trace, 'utf8')).trim().split('\n');
	assert.equal(invocations.length, 1);
	assert.ok(invocations[0].startsWith('app-server --stdio'), invocations[0]);
	await access(join(f.state, 'bmsx', 'studio-codex', 'account'));
	await assert.rejects(access(join(f.state, 'bmsx', 'studio-codex', 'lease')), { code: 'ENOENT' });
	child.kill();
	assert.deepEqual(await exited, [0, null], 'the entry completes its joined shutdown instead of default signal termination');
});
