#!/usr/bin/env tsx
import { parseArgs } from 'node:util';
import { createCliUi } from '../lib/cli_ui';
import { captureCart } from './build';
import { publishRomBuild } from './publish';

const ui = createCliUi({ bannerTitle: 'BMSX ROM PACKER', labelWidth: 14 });

async function main(): Promise<void> {
	// Preserve the repository's -O convention at the CLI boundary.
	const args = process.argv.slice(2).map(arg => /^-O[0-3]$/.test(arg) ? `--opt=${arg[2]}` : arg);
	const { values } = parseArgs({ args, options: {
		project: { type: 'string', default: '.' }, manifest: { type: 'string' }, 'link-dir': { type: 'string' },
		attach: { type: 'string', multiple: true, default: [] },
		opt: { type: 'string', default: '3' }, debug: { type: 'boolean', default: false }, force: { type: 'boolean', default: false },
		verbose: { type: 'boolean', short: 'v', default: false },
		'output-dir': { type: 'string', default: process.env.ROM_OUTPUT_DIR ?? './dist' },
		'system-rom': { type: 'string' },
		help: { type: 'boolean', short: 'h' },
	} });
	if (values.help) {
		ui.writeOut('Usage: rompacker --manifest <rommanifest> [--project <dir>] [--link-dir <dir>] [--attach <path>]... [--debug] [-O0..-O3] [--force]\n'
			+ '  --project <dir>     The cart project whose Lua is the program (default: the current folder)\n'
			+ '  --manifest <file>   The cart\'s ROM manifest, whose shortname names the cart\n'
			+ '  --link-dir <dir>    Lua sources and object files made before the link (e.g. by an asset build)\n'
			+ '  --attach <path>     Publish this file, or this folder\'s files, in the ROM\'s companion folder (not compiled)\n'
			+ '  --output-dir <dir>  Write the build and the BIOS it links against here (default: dist)\n'
			+ '  --system-rom <rom>  Link against the BIOS build exported at <rom> (default: the toolchain\'s BIOS)\n'
			+ '  --force             Compile and link even when nothing changed since the last build\n'
			+ '  -v, --verbose       Print build details\n'
			+ 'The cartridge is written as <output-dir>/<cart>[.debug].rom with its index and attachments in the companion folder\n'
			+ '<output-dir>/<cart>[.debug].d/, which the build replaces whole; its BIOS under <output-dir>/system/. A build whose\n'
			+ 'inputs are those of the last one, with every output in place, does nothing.\n');
		return;
	}
	if (!['0', '1', '2', '3'].includes(values.opt)) throw new Error('Expected optimizer level 0..3');
	if (values.manifest === undefined) throw new Error('Specify --manifest <rommanifest>.');
	ui.printBanner(); ui.bullet('Recipe', `${values.debug ? 'debug' : 'release'} -O${values.opt}`);
	await publishRomBuild(ui, { outputDirectory: values['output-dir'], verbose: values.verbose, force: values.force },
		progress => captureCart({ projectRoot: values.project, manifest: values.manifest!, linkRoot: values['link-dir'], attachments: values.attach,
			systemRom: values['system-rom'], debug: values.debug, optLevel: Number(values.opt) as 0 | 1 | 2 | 3,
			inputAccess: { kind: 'filesystem' } }, progress));
}

main().catch(error => { ui.writeOut(`${error instanceof Error ? error.message : String(error)}\n`, 'error'); process.exitCode = 1; });
