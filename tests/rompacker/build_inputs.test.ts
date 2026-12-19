import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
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
});
