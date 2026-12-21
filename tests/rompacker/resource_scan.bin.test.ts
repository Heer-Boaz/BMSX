import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { prepareRomInputs } from '../../scripts/rompacker/build_inputs';

test('neither libraries nor link directories contribute scenario inputs', async () => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-source-only-scenario-'));
	try {
		const library = join(root, 'cartlib');
		const generated = join(root, 'generated');
		for (const directory of [library, generated]) {
			await mkdir(directory);
			await writeFile(join(directory, 'module.lua'), 'return {}');
			await writeFile(join(directory, 'scenario_assert.lua'), 'invalid syntax end');
		}
		const inputs = await prepareRomInputs([generated], [], { kind: 'filesystem' }, [{ name: 'cartlib', path: library }]);
		assert.deepEqual([...inputs.files.keys()].sort(), [join(library, 'module.lua'), join(generated, 'module.lua')]);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
