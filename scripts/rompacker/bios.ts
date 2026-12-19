import { parseArgs } from 'node:util';
import { createCliUi } from '../lib/cli_ui';
import { captureBios } from './bios_build';
import { publishRomBuild } from './publish';

const ui = createCliUi({ bannerTitle: 'BIOS BUILDER', labelWidth: 14 });

async function main(): Promise<void> {
	const args = process.argv.slice(2).map(arg => /^-O[0-3]$/.test(arg) ? `--opt=${arg[2]}` : arg);
	const { values } = parseArgs({ args, options: {
		opt: { type: 'string', default: '3' }, debug: { type: 'boolean', default: false }, force: { type: 'boolean', default: false },
		verbose: { type: 'boolean', short: 'v', default: false },
		'output-dir': { type: 'string', default: process.env.ROM_OUTPUT_DIR ?? './dist' },
		help: { type: 'boolean', short: 'h' },
	} });
	if (values.help) {
		ui.writeOut('Usage: build:bios -- [--debug] [-O0..-O3] [--force]\n'
			+ '  --output-dir <dir>  Write the BIOS under <dir>/system (default: dist)\n'
			+ '  --force             Compile and link even when nothing changed since the last build\n'
			+ '  -v, --verbose       Print build details\n');
		return;
	}
	if (!['0', '1', '2', '3'].includes(values.opt)) throw new Error('Expected optimizer level 0..3');
	ui.printBanner(); ui.bullet('Recipe', `${values.debug ? 'debug' : 'release'} -O${values.opt}`);
	await publishRomBuild(ui, { outputDirectory: values['output-dir'], verbose: values.verbose, force: values.force },
		progress => captureBios({ debug: values.debug, optLevel: Number(values.opt) as 0 | 1 | 2 | 3 }, progress));
}

main().catch(error => { ui.writeOut(`${error instanceof Error ? error.message : String(error)}\n`, 'error'); process.exitCode = 1; });
