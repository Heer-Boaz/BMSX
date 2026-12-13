import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { admitsAuthorizationUrl } from '../../hosts/node/codex/authorization';
import { CodexProfile } from '../../hosts/node/codex/profile';
import { CodexSession } from '../../hosts/node/codex/session';

test('profile lease excludes concurrent processes, keeps a private directory and filters ambient environment without copying credentials', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-profile-'));
	t.after(() => rm(root, { recursive: true }));
	const profile = await CodexProfile.acquire(root);
	try {
		assert.equal((await stat(root)).mode & 0o777, 0o700);
		assert.equal(profile.env.CODEX_HOME, join(root, 'account'));
		assert.equal(profile.env.HOME, join(root, 'lease', 'home'));
		assert.deepEqual(Object.keys(profile.env).sort(),
			['CODEX_HOME', 'HOME', 'PATH', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR', 'USERPROFILE', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME'].sort());
		assert.deepEqual(await readdir(profile.codexHome), []);
		// A held lease is refused and says how to recover, rather than surfacing a bare EEXIST.
		await assert.rejects(CodexProfile.acquire(root), /Another Studio owns the Codex account profile/);
	} finally { await profile.release(); }
	const next = await CodexProfile.acquire(root);
	await next.release();
	await assert.rejects(access(join(root, 'lease')), { code: 'ENOENT' });
});

// A binary that cannot speak the protocol must fail cleanly instead of stranding the profile.
test('an executable that does not speak App Server fails cleanly and releases its lease', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-codex-session-'));
	t.after(() => rm(root, { recursive: true }));
	const profileDirectory = join(root, 'studio'), executable = join(root, 'wrong-codex');
	await mkdir(join(profileDirectory, 'account'), { recursive: true });
	await writeFile(executable, '#!/bin/sh\necho "codex-cli 0.0.0"\n', { mode: 0o700 });
	// Which failure wins is a race between the child's exit and the first write, so the
	// guarantee is the clean refusal and the released lease, not the message.
	await assert.rejects(CodexSession.open({ profileDirectory, workspaceRoot: root, executable, signal: t.signal, tools: [],
		executeTool: () => assert.fail('No tool runs without a session'), onEvent: () => {} }));
	await assert.rejects(access(join(profileDirectory, 'lease')), { code: 'ENOENT' });
});

test('only an issuer authorization with a callback on this host is admitted as a browser destination', () => {
	const callback = (redirect: string) => `https://auth.openai.com/oauth/authorize?response_type=code&redirect_uri=${encodeURIComponent(redirect)}`;
	for (const [name, url] of [
		['a foreign issuer', 'https://auth.openai.com.evil.invalid/oauth/authorize?redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback'],
		['an off-host callback', callback('http://evil.invalid/auth/callback')],
		['a callback that only mentions localhost', callback('https://evil.invalid/?host=localhost/auth/callback')],
		['no callback at all', 'https://auth.openai.com/oauth/authorize?response_type=code'],
		['another issuer path', 'https://auth.openai.com/device?redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback'],
		['not a URL', 'auth.openai.com/oauth/authorize'],
	]) assert.equal(admitsAuthorizationUrl(url), false, name);
	// The port is the app-server's to choose.
	for (const redirect of ['http://localhost:1455/auth/callback', 'http://127.0.0.1:1457/auth/callback']) assert.equal(admitsAuthorizationUrl(callback(redirect)), true, redirect);
});
