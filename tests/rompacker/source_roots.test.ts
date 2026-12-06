import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { collectSourceFiles } from '../../scripts/lib/file_scan';

test('source discovery selects literal roots, current tracked and unignored sources, and complete NUL-delimited names', () => {
	const cwd = process.cwd();
	const root = mkdtempSync(join(tmpdir(), 'bmsx-source-roots-'));
	try {
		process.chdir(root);
		execFileSync('git', ['init', '-q']);
		const selected = 'cart[us]';
		const newSource = process.platform === 'win32' ? 'game/new name.lua' : 'game/new\nline.lua';
		mkdirSync(join(selected, 'game'), {recursive: true});
		mkdirSync('cartu');
		writeFileSync('.gitignore', '*.tmp.lua\n');
		for (const name of ['old.lua', 'removed.lua', 'kept.tmp.lua'])
			writeFileSync(join(selected, name), '');
		execFileSync('git', ['add', '-f', selected]);
		rmSync(join(selected, 'removed.lua'));
		for (const name of [newSource, 'ignored.tmp.lua', 'art.png'])
			writeFileSync(join(selected, name), '');
		writeFileSync('cartu/outside.lua', '');
		const lua = new Set(['.lua']);
		assert.deepEqual(collectSourceFiles([selected, selected + '/old.lua'], lua).sort(),
			[newSource, 'kept.tmp.lua', 'old.lua'].map(n => join(root, selected, n)));
		assert.deepEqual(collectSourceFiles([selected + '/old.lua'], lua), [join(root, selected, 'old.lua')]);
	} finally {
		process.chdir(cwd);
		rmSync(root, {recursive: true, force: true});
	}
});
