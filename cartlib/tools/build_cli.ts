import { basename, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createCliUi } from 'bmsx/scripts/lib/cli_ui';
import { DEFAULT_BUILD_STORE } from 'bmsx/scripts/rompacker/artifacts';
import { publishRomBuild } from 'bmsx/scripts/rompacker/publish';
import { prepareCartBuild } from './build';

const ui = createCliUi({ bannerTitle: 'CART BUILDER', labelWidth: 14 });

async function main(): Promise<void> {
	const args = process.argv.slice(2).map(arg => /^-O[0-3]$/.test(arg) ? `--opt=${arg[2]}` : arg);
	const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
		opt: { type: 'string', default: '3' }, debug: { type: 'boolean', default: false }, force: { type: 'boolean', default: false },
		verbose: { type: 'boolean', short: 'v', default: false },
		'output-dir': { type: 'string', default: process.env.ROM_OUTPUT_DIR ?? './dist' },
		'store-dir': { type: 'string', default: DEFAULT_BUILD_STORE },
		'system-rom': { type: 'string' },
		help: { type: 'boolean', short: 'h' },
	} });
	if (values.help) {
		ui.writeOut('Usage: cartlib-build [<project>] [--debug] [-O0..-O3] [--force]\n'
			+ '  Converts the res folder of the cart project <project> (default: the current directory) into\n'
			+ '  <project>/.bmsx/assets, then links the cart, named after the folder, against the BIOS.\n'
			+ '  --output-dir <dir>  Export the exact published files (default: dist)\n'
			+ `  --store-dir <dir>   Immutable artifact store (default: ${DEFAULT_BUILD_STORE})\n`
			+ '  --system-rom <rom>  Link against the BIOS build exported at <rom> (default: the toolchain\'s BIOS)\n'
			+ '  -v, --verbose       Print individual assets and build details\n');
		return;
	}
	if (positionals.length > 1) throw new Error('Specify at most one cart project.');
	// Project paths are working-directory relative, as the build index records them.
	const projectRoot = relative(process.cwd(), resolve(positionals[0] ?? '.')) || '.';
	const target = basename(resolve(projectRoot));
	if (!/^[a-z0-9_-]+$/.test(target)) throw new Error(`Not a cart name: ${target}.`);
	if (!['0', '1', '2', '3'].includes(values.opt)) throw new Error('Expected optimizer level 0..3');
	ui.printBanner(); ui.bullet('Target', target); ui.bullet('Recipe', `${values.debug ? 'debug' : 'release'} -O${values.opt}`);
	await publishRomBuild(ui, { outputDirectory: values['output-dir'], storeDirectory: values['store-dir'], verbose: values.verbose },
		(store, stage, progress) => prepareCartBuild({ target, projectRoot,
			systemRom: values['system-rom'],
			debug: values.debug, optLevel: Number(values.opt) as 0 | 1 | 2 | 3, force: values.force, inputAccess: { kind: 'filesystem' } }, store, stage, progress));
}

main().catch(error => { ui.writeOut(`${error instanceof Error ? error.message : String(error)}\n`, 'error'); process.exitCode = 1; });
