import { indexLuaLibraryFiles } from '../../scripts/rompacker/lua_inputs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { prepareRomInputs } from '../../scripts/rompacker/build_inputs';
import { collectCartSourceFiles } from '../../scripts/rompacker/cart_source_files';

test('source-only scenario roots retain library source without base compilation', async () => {
	const root = await mkdtemp(join(tmpdir(), 'bmsx-source-only-scenario-'));
	try {
		const projectRoot = join(root, 'project');
		const libraryRoot = join(root, 'cartlib');
		const scenarioPath = join(root, 'tests', 'scenario_assert.lua');
		await mkdir(projectRoot, { recursive: true });
		await mkdir(libraryRoot, { recursive: true });
		await mkdir(join(root, 'tests'), { recursive: true });
		await writeFile(join(projectRoot, 'entry.lua'), 'module<entry>\nreturn true');
		await writeFile(join(libraryRoot, 'trace.lua'), "return require('cartlib/trace_storage')");
		await writeFile(join(libraryRoot, 'trace_storage.lua'), 'return {}');
		await writeFile(join(libraryRoot, 'unused.lua'), 'return {}');
		await writeFile(scenarioPath, "return require('cartlib/trace')");

		const libraryFiles = collectCartSourceFiles([libraryRoot]);
		const inputs = await prepareRomInputs([], [join(projectRoot, 'entry.lua')], { kind: 'filesystem' },
			{ modules: indexLuaLibraryFiles(libraryFiles, root), scenarios: [scenarioPath], testRoots: [] });
		assert.ok(!inputs.files.has(join(libraryRoot, 'unused.lua')));
		assert.deepEqual(inputs.libraries!.program, []);
		assert.deepEqual([...inputs.libraries!.sourceOnly].sort(), [join(libraryRoot, 'trace.lua'), join(libraryRoot, 'trace_storage.lua')]);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
