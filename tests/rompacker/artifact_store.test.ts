import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test, { type TestContext } from 'node:test';
import { RomArtifactStore } from '../../scripts/rompacker/artifacts';
import { withArtifactStoreLock } from '../../scripts/rompacker/artifact_lock';
import { publishArtifact as publish } from '../helpers/rom_artifact';
import { afterTest } from '../helpers/test_cleanup';

async function fixture(t: TestContext) {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-artifact-store-'));
	afterTest(t, () => rm(root, { recursive: true, force: true }));
	return new RomArtifactStore(root);
}

test('collection keeps only the current build of each target and recipe', async t => {
	const store = await fixture(t);
	await publish(store, 1);
	const next = await publish(store, 2);
	assert.deepEqual(await store.prune(), new Set([next.id]));
	assert.deepEqual(await readdir(join(store.root, 'artifacts')), [next.id]);
	assert.deepEqual((await store.currentArtifacts()).map(artifact => artifact.id), [next.id]);
});

test('concurrent identical publication converges on one immutable bundle', async t => {
	const store = await fixture(t);
	const [first, second] = await Promise.all([publish(store, 1), publish(store, 1)]);
	assert.equal(first.id, second.id); assert.equal((await readdir(join(store.root, 'artifacts'))).length, 1);
	assert.equal(await readFile(join(store.directory(first.id), 'test.rom'), 'utf8'), 'cartridge test 1');
});

test('parallel readers coexist and exclusive collection waits without blocking the event loop', async t => {
	const store = await fixture(t), a = Promise.withResolvers<void>(), b = Promise.withResolvers<void>();
	const firstReady = Promise.withResolvers<void>(), secondReady = Promise.withResolvers<void>();
	const first = store.withSharedAccess(async () => { firstReady.resolve(); await a.promise; }); await firstReady.promise;
	const second = store.withSharedAccess(async () => { secondReady.resolve(); await b.promise; }); await secondReady.promise;
	let collected = false;
	const collection = withArtifactStoreLock(store.root, 'exclusive', async () => { collected = true; });
	a.resolve(); await first; assert.equal(collected, false);
	b.resolve(); await second; await collection; assert.equal(collected, true);
});

test('a killed reader process releases its collection lock without a stale PID file or manual recovery', { timeout: 10000 }, async t => {
	const store = await fixture(t), module = pathToFileURL(resolve('scripts/rompacker/artifact_lock.ts')).href;
	const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `
		import { withArtifactStoreLock } from ${JSON.stringify(module)};
		await withArtifactStoreLock(${JSON.stringify(store.root)}, 'shared', async () => {
			process.send('ready'); setInterval(() => {}, 1000); await new Promise(() => {});
		});
	`], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
	const exited = once(child, 'exit');
	afterTest(t, async () => { child.kill('SIGKILL'); await exited; });
	await once(child, 'message');
	const collection = store.prune();
	child.kill('SIGKILL'); await exited; await collection;
	assert.equal((await store.prune()).size, 0);
});
