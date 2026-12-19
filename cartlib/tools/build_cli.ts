import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { reportBuildDiagnostics } from 'bmsx/scripts/lib/build_reporter';
import { convertCartAssets } from './build';
import { CART_RESOURCES_FILE } from './resources';

/** Where a cart keeps the artwork published with its builds: covers and icons for the hosts' menus. */
const ARTWORK_DIRECTORY = 'artwork';

/** Run the toolchain's ROM packer as this process runs: the release's JavaScript directly, a
 * checkout's TypeScript through the loader this process runs under. */
function runRomPacker(args: readonly string[]): void {
	const manifest = createRequire(import.meta.url).resolve('bmsx/package.json');
	const packer = join(dirname(manifest), JSON.parse(readFileSync(manifest, 'utf8')).bin['bmsx-rompacker']);
	const result = spawnSync(process.execPath, [...process.execArgv, packer, ...args], { stdio: 'inherit' });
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
			+ `  <project>/.bmsx/assets, then links the cart, named after the folder, with bmsx-rompacker,\n`
			+ `  attaching ${CART_RESOURCES_FILE} and <project>/${ARTWORK_DIRECTORY}. Other options are the ROM packer's:\n\n`);
		runRomPacker(['--help']);
		return;
	}
	// Project paths are working-directory relative, as the build cache records them.
	const projectRoot = relative(process.cwd(), resolve(project)) || '.';
	const target = basename(resolve(projectRoot));
	if (!/^[a-z0-9_-]+$/.test(target)) throw new Error(`Not a cart name: ${target}.`);
	const verbose = args.includes('--verbose') || args.includes('-v');
	const assets = await convertCartAssets(projectRoot, { kind: 'filesystem' }, event => {
		if (event.type === 'diagnostic') reportBuildDiagnostics(event);
		else if (verbose || event.type === 'phase') process.stdout.write(`${event.message}\n`);
	});
	const artwork = join(projectRoot, ARTWORK_DIRECTORY);
	runRomPacker(['--romname', target, '--project', projectRoot, '--manifest', join(projectRoot, 'res', 'manifest', 'manifest.rommanifest'),
		'--link-dir', assets, '--attach', join(assets, CART_RESOURCES_FILE), ...(existsSync(artwork) ? ['--attach', artwork] : []), ...args]);
}

main().catch(error => { process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
