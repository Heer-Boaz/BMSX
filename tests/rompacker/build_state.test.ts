import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { sourceTreeIdentity, TOOLCHAIN_ROOTS } from '../../scripts/rompacker/build_state';
import { afterTest } from '../helpers/test_cleanup';

test('ROM recipe ignores npm commands, not module resolution or locked dependencies', async t => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-toolchain-identity-'));
	afterTest(t, () => rm(root, { recursive: true, force: true }));
	execFileSync('git', ['init', '-q'], { cwd: root });
	const manifest = {
		name: 'build-state-probe', type: 'commonjs',
		scripts: { test: 'node --test before.mjs' },
		imports: { '#source': { node: './node.js', default: './generic.js' } },
	};
	const lock = { lockfileVersion: 3, packages: { 'node_modules/probe': { version: '1.0.0' } } };
	const variants = [
		[manifest, lock],
		[{ ...manifest, scripts: { test: 'node --test after.mjs' } }, lock],
		[{ ...manifest, type: 'module' }, lock],
		[{ ...manifest, imports: { '#source': { default: './generic.js', node: './node.js' } } }, lock],
		[manifest, { ...lock, packages: { 'node_modules/probe': { version: '1.1.0' } } }],
	];
	const identities: string[] = [];
	for (const [variantManifest, variantLock] of variants) {
		await writeFile(join(root, 'package.json'), JSON.stringify(variantManifest));
		await writeFile(join(root, 'package-lock.json'), JSON.stringify(variantLock));
		identities.push(sourceTreeIdentity(root, TOOLCHAIN_ROOTS));
	}
	const [initial, commandEdit, moduleType, importOrder, lockEdit] = identities;
	assert.equal(commandEdit, initial, 'a test command does not change the ROM recipe');
	assert.notEqual(moduleType, initial, 'Node module format remains an input');
	assert.notEqual(importOrder, initial, 'the first matching import condition owns resolution');
	assert.notEqual(lockEdit, initial, 'the dependency lock remains an input');
});
