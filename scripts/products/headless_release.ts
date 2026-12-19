import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import { buildNodeBundle, buildNodePlayer } from './node_build';
import { javascriptProductFilename } from './targets';
import { packRelease, stageRelease } from './release_package';

const PACKAGE = 'bmsx-headless';

/** Keep the player free of tooling; only the test command needs the guest compiler and test services. */
export async function buildHeadlessRelease(): Promise<string> {
	await buildNodePlayer('headless', { debug: false, force: false });
	const stage = await stageRelease(PACKAGE);
	const player = await readFile(join('dist', javascriptProductFilename('node-headless-player', false)), 'utf8');
	await writeFile(join(stage, `${PACKAGE}.js`), `#!/usr/bin/env node\n${player}`);
	await buildNodeBundle(createRequire(import.meta.url).resolve('studio/node/tooling/test_entry'),
		join(stage, 'bmsx-test.js'), 'headless', false);
	return packRelease(stage, {
		name: PACKAGE,
		bin: { [PACKAGE]: `./${PACKAGE}.js`, 'bmsx-test': './bmsx-test.js' },
		engines: { node: '>=22.5' },
	});
}
