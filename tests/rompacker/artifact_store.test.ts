import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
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

test('exports are independent writable ROMs and never pin stale compiler outputs', async t => {
	const store = await fixture(t), first = await publish(store, 1);
	const output = join(store.root, 'export'); await store.withSharedAccess(() => store.export(first, output));
	const copy = join(output, 'test.rom'), original = join(store.directory(first.id), 'test.rom');
	assert.deepEqual(await readdir(output), ['test.rom']);
	assert.notEqual((await stat(copy)).ino, (await stat(original)).ino); assert.ok(((await stat(copy)).mode & 0o200) !== 0);
	await writeFile(copy, 'an external mutable export');
	assert.equal(await readFile(original, 'utf8'), 'cartridge test 1');
	await store.recordExport(first, output);
	const next = await publish(store, 2);
	assert.deepEqual(await store.prune(), new Set([next.id]));
	assert.deepEqual(await readdir(join(store.root, 'artifacts')), [next.id]);
	assert.equal(await readFile(copy, 'utf8'), 'an external mutable export');
	await assert.rejects(store.readExportFile(copy, 'index.bin'));
	assert.equal(await store.find(first.target, first.recipe, first.key), undefined);
	assert.equal((await store.find(next.target, next.recipe, next.key))!.id, next.id);
});

test('concurrent identical publication converges on one immutable bundle', async t => {
	const store = await fixture(t);
	const [first, second] = await Promise.all([publish(store, 1), publish(store, 1)]);
	assert.equal(first.id, second.id); assert.equal((await readdir(join(store.root, 'artifacts'))).length, 1);
	assert.equal(await readFile(join(store.directory(first.id), 'test.rom'), 'utf8'), 'cartridge test 1');
});

test('a rejected export removes its private temporary copy without changing an existing destination', async t => {
	const store = await fixture(t), artifact = await publish(store, 1), output = join(store.root, 'export');
	await mkdir(join(output, 'test.rom'), { recursive: true });
	await assert.rejects(store.withSharedAccess(() => store.export(artifact, output)));
	assert.equal((await stat(join(output, 'test.rom'))).isDirectory(), true);
	assert.equal((await readdir(output)).some(name => name.endsWith('.tmp')), false);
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
