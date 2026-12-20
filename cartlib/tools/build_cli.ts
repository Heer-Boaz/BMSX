#!/usr/bin/env tsx
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { spawnSync } from 'cross-spawn';
import { reportBuildDiagnostics } from 'bmsx-sdk/scripts/lib/build_reporter';
import { CART_ASSETS_DIRECTORY, convertCartAssets } from './build';
import { CART_RESOURCES_FILE } from './resources';

/** Where a cart keeps the artwork published with its builds: covers and icons for the hosts' menus. */
const ARTWORK_DIRECTORY = 'artwork';

/** Run the toolchain's ROM packer, the program `bmsx-rompacker` on the PATH. cross-spawn starts
 * the command shims npm installs on Windows, which Node's own spawn does not. */
function runRomPacker(args: readonly string[]): void {
	const result = spawnSync('bmsx-rompacker', args, { stdio: 'inherit' });
	if (result.error !== undefined) throw result.error;
	process.exitCode = result.status!;
}

/** cartlib's standard cart build: convert the project's `res` folder into objects, then link the cart
 * with the toolchain's ROM packer, attaching `resources.bin` and the project's artwork folder. */
async function main(): Promise<void> {
	const args = process.argv.slice(2);
	const project = args.length !== 0 && !args[0].startsWith('-') ? args.shift()! : '.';
	if (args.includes('--help') || args.includes('-h')) {
		process.stdout.write('Usage: cartlib-build [<project>] [ROM packer options]\n'
			+ '  Converts the res folder of the cart project <project> (default: the current directory) into\n'
			+ `  <project>/.bmsx/assets, then links the cart with bmsx-rompacker, which names it after its manifest,\n`
			+ `  attaching ${CART_RESOURCES_FILE} and <project>/${ARTWORK_DIRECTORY}. --force converts the assets again too.\n`
			+ `  Other options are the ROM packer's:\n\n`);
		runRomPacker(['--help']);
		return;
	}
	// Project paths are working-directory relative, as the ROM's index records them.
	const projectRoot = relative(process.cwd(), resolve(project)) || '.';
	const verbose = args.includes('--verbose') || args.includes('-v');
	// The converted assets are a disposable cache.
	if (args.includes('--force')) await rm(join(projectRoot, CART_ASSETS_DIRECTORY), { recursive: true, force: true });
	const assets = await convertCartAssets(projectRoot, { kind: 'filesystem' }, event => {
		if (event.type === 'diagnostic') reportBuildDiagnostics(event);
		else if (verbose || event.type === 'phase') process.stdout.write(`${event.message}\n`);
	});
	const artwork = join(projectRoot, ARTWORK_DIRECTORY);
	runRomPacker(['--project', projectRoot, '--manifest', join(projectRoot, 'res', 'manifest', 'manifest.rommanifest'),
		'--link-dir', assets, '--attach', join(assets, CART_RESOURCES_FILE), ...(existsSync(artwork) ? ['--attach', artwork] : []), ...args]);
}

main().catch(error => { process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
