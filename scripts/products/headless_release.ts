import { spawnSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { buildNodePlayer } from './node_build';
import { javascriptProductFilename } from './targets';

/** The headless host as a cart project installs it: the release Node player, which plays BMSX ROMs,
 * replays input timelines with captures and serves host control. It knows no toolchain or cartlib. */
const PACKAGE = 'bmsx-headless';
const RELEASE_DIRECTORY = 'dist/release';

/** Build the release headless player and pack it. Returns the tarball's path. */
export async function buildHeadlessRelease(): Promise<string> {
	await buildNodePlayer('headless', { debug: false, force: false });
	const stage = join(RELEASE_DIRECTORY, PACKAGE);
	await rm(stage, { recursive: true, force: true });
	await mkdir(stage, { recursive: true });
	const player = await readFile(join('dist', javascriptProductFilename('node-headless-player', false)), 'utf8');
	await writeFile(join(stage, `${PACKAGE}.js`), `#!/usr/bin/env node\n${player}`);
	await writeFile(join(stage, 'package.json'), `${JSON.stringify({
		name: PACKAGE,
		version: '0.0.0',
		bin: { [PACKAGE]: `./${PACKAGE}.js` },
		engines: { node: '>=22.5' },
	}, null, '\t')}\n`);
	const packed = spawnSync('npm', ['pack', '--json', '--pack-destination', resolve(RELEASE_DIRECTORY)], { cwd: stage, encoding: 'utf8' });
	if (packed.status !== 0) throw new Error(packed.stderr);
	return join(RELEASE_DIRECTORY, (JSON.parse(packed.stdout) as Record<string, { filename: string }>)[PACKAGE].filename);
}
