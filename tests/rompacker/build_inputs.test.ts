import assert from 'node:assert/strict';
import { mkdtemp, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { prepareRomInputs } from '../../scripts/rompacker/build_inputs';
import { lintCartSources } from '../../scripts/lint/cart_lua_linter';
import { afterTest } from '../helpers/test_cleanup';

test('lint and the build consume captured source bytes after disk changes', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-build-inputs-'));
	afterTest(t, () => rm(root, { recursive: true, force: true }));
	const path = join(root, 'entry.lua');
	const source = 'module<entry>\nreturn 42';
	await writeFile(path, source);
	const inputs = await prepareRomInputs([root], [path], { kind: 'filesystem' });
	await writeFile(path, 'module<entry>\nreturn (');
	await lintCartSources({ sources: [inputs.files.get(path)!], profile: 'cart' });
	assert.equal(inputs.files.get(path)!.text, source);
	assert.notEqual((await prepareRomInputs([root], [], { kind: 'filesystem' })).identity, inputs.identity);
});

test('content and membership changes invalidate even when mtimes do not advance', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-build-membership-'));
	afterTest(t, () => rm(root, { recursive: true, force: true }));
	const path = join(root, 'data.o');
	await writeFile(path, 'first');
	const initial = await prepareRomInputs([root], [], { kind: 'filesystem' });
	const metadata = await stat(path);
	assert.equal((await prepareRomInputs([root], [], { kind: 'filesystem' })).identity, initial.identity);
	assert.notEqual((await prepareRomInputs([], [path], { kind: 'filesystem' })).identity, initial.identity);
	await writeFile(path, 'other');
	await utimes(path, metadata.atime, metadata.mtime);
	const edited = await prepareRomInputs([root], [], { kind: 'filesystem' });
	assert.notEqual(edited.identity, initial.identity);
	const moved = join(root, 'moved.o');
	await rename(path, moved);
	const renamed = await prepareRomInputs([root], [], { kind: 'filesystem' });
	assert.notEqual(renamed.identity, edited.identity);
	await rm(moved);
	assert.notEqual((await prepareRomInputs([root], [], { kind: 'filesystem' })).identity, renamed.identity);
});
