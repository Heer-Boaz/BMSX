import { join } from 'node:path';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import { parseArgs } from 'node:util';
import { createCliUi } from '../lib/cli_ui';
import { DEFAULT_BUILD_STORE } from './artifacts';
import { prepareMediaBuild, type CartBuildSelection } from './build';
import { publishRomBuild } from './publish';

const ui = createCliUi({ bannerTitle: 'BMSX BUILDER', labelWidth: 14 });

async function main(): Promise<void> {
	// Preserve the repository's -romname/-O conventions at the CLI boundary.
	const args = process.argv.slice(2).map(arg => /^-romname$/.test(arg) ? `-${arg}` : /^-O[0-3]$/.test(arg) ? `--opt=${arg[2]}` : arg);
	const { values } = parseArgs({ args, options: {
		romname: { type: 'string' }, mode: { type: 'string', default: 'rompack' },
		project: { type: 'string' }, manifest: { type: 'string' }, 'link-dir': { type: 'string' },
		opt: { type: 'string', default: '3' }, debug: { type: 'boolean', default: false }, force: { type: 'boolean', default: false },
		verbose: { type: 'boolean', short: 'v', default: false },
		'output-dir': { type: 'string', default: process.env.ROM_OUTPUT_DIR ?? './dist' },
		'store-dir': { type: 'string', default: DEFAULT_BUILD_STORE },
		'system-rom': { type: 'string' },
		help: { type: 'boolean', short: 'h' },
	} });
	if (values.help) {
		ui.writeOut('Usage: rompacker --mode bios [--debug] [-O0..-O3] [--force]\n'
			+ '       rompacker --mode rompack -romname <cart> --manifest <rommanifest> [--project <dir>] [--link-dir <dir>] [--debug] [-O0..-O3] [--force]\n'
			+ '  --project <dir>     The cart project whose Lua is the program (default: carts/<cart>)\n'
			+ '  --manifest <file>   The cart\'s ROM manifest\n'
			+ '  --link-dir <dir>    Lua sources and object files made before the link (e.g. by an asset build)\n'
			+ '  --output-dir <dir>  Export the exact published files (default: dist)\n'
			+ `  --store-dir <dir>   Immutable artifact store (default: ${DEFAULT_BUILD_STORE})\n`
			+ '  --system-rom <rom>  The exported BIOS build a cart links against (default: <output-dir>/system/bmsx-bios[.debug].rom)\n'
			+ '  -v, --verbose       Print build details\n'
			+ 'BIOS files live under <output-dir>/system; cartridges live directly under <output-dir>.\n'
			+ 'Build the BIOS first with --mode bios; a cart build never builds it.\n');
		return;
	}
	if (values.mode !== 'bios' && values.mode !== 'rompack') throw new Error('Expected --mode bios or rompack');
	if (!['0', '1', '2', '3'].includes(values.opt)) throw new Error('Expected optimizer level 0..3');
	let selection: { domain: 'system' } | CartBuildSelection = { domain: 'system' };
	if (values.mode === 'rompack') {
		const target = (values.romname ?? '').toLowerCase();
		if (!/^[a-z0-9_-]+$/.test(target)) throw new Error('Specify -romname <cart> (letters, digits, underscore or hyphen).');
		if (values.manifest === undefined) throw new Error('Specify --manifest <rommanifest>.');
		selection = { domain: 'cart', target, projectRoot: values.project ?? join('carts', target), manifest: values.manifest, linkRoot: values['link-dir'],
			systemRom: values['system-rom'] ?? join(values['output-dir'], 'system', `${SYSTEM_ROM_NAME}${values.debug ? '.debug' : ''}.rom`) };
	}
	ui.printBanner(); ui.bullet('Target', selection.domain === 'cart' ? selection.target : 'system'); ui.bullet('Recipe', `${values.debug ? 'debug' : 'release'} -O${values.opt}`);
	await publishRomBuild(ui, { outputDirectory: values['output-dir'], storeDirectory: values['store-dir'], verbose: values.verbose },
		(store, stage, progress) => prepareMediaBuild({ ...selection, debug: values.debug, optLevel: Number(values.opt) as 0 | 1 | 2 | 3, force: values.force,
			inputAccess: { kind: 'filesystem' } }, store, stage, progress));
}

main().catch(error => { ui.writeOut(`${error instanceof Error ? error.message : String(error)}\n`, 'error'); process.exitCode = 1; });
