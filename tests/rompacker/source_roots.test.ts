import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { collectSourceFiles } from '../../scripts/lib/file_scan';

test('source discovery selects literal roots, current tracked and unignored sources, and complete NUL-delimited names', () => {
	const root = mkdtempSync(join(tmpdir(), 'bmsx-source-roots-'));
	try {
		execFileSync('git', ['init', '-q'], { cwd: root });
		const selected = 'cart[us]';
		const newSource = process.platform === 'win32' ? 'game/new name.lua' : 'game/new\nline.lua';
		mkdirSync(join(root, selected, 'game'), {recursive: true});
		mkdirSync(join(root, 'cartu'));
		writeFileSync(join(root, '.gitignore'), '*.tmp.lua\n');
		for (const name of ['old.lua', 'removed.lua', 'kept.tmp.lua'])
			writeFileSync(join(root, selected, name), '');
		execFileSync('git', ['add', '-f', selected], { cwd: root });
		rmSync(join(root, selected, 'removed.lua'));
		for (const name of [newSource, 'ignored.tmp.lua', 'art.png'])
			writeFileSync(join(root, selected, name), '');
		writeFileSync(join(root, 'cartu/outside.lua'), '');
		const lua = new Set(['.lua']);
		assert.deepEqual(collectSourceFiles(root, [selected, selected + '/old.lua'], lua).sort(),
			[newSource, 'kept.tmp.lua', 'old.lua'].map(n => join(root, selected, n)));
		assert.deepEqual(collectSourceFiles(root, [selected + '/old.lua'], lua), [join(root, selected, 'old.lua')]);
	} finally {
		rmSync(root, {recursive: true, force: true});
	}
});
