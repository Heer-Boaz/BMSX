import { resolve } from 'node:path';
import { packageBrowserGame } from './browser_package';
import { parseArgs } from 'node:util';
import { cartDistribution } from './cart_distribution';
import { createCliUi } from '../lib/cli_ui';

const ui = createCliUi({ bannerTitle: 'BMSX PACKAGE', labelWidth: 14 });

/** Package one exported cart build and an explicitly selected existing browser host product. No builds. */
async function main(): Promise<void> {
	const { values } = parseArgs({ options: {
		rom: { type: 'string' }, 'host-dir': { type: 'string' }, 'output-dir': { type: 'string' },
		'media-base-url': { type: 'string' }, 'media-output-dir': { type: 'string' },
		'input-trace': { type: 'boolean', default: false },
		help: { type: 'boolean', short: 'h' },
	} });
	if (values.help) {
		ui.writeOut('Usage: npx tsx scripts/products/deploy_builder.ts --rom <exported-cart.rom> --host-dir <built-player-dir> --output-dir <new-export-dir>\n'
			+ '  --media-base-url <https://host/path/> --media-output-dir <dir>  Export media separately and use its public URLs.\n');
		ui.writeOut('  --input-trace  Package the built native-input trace page and its early diagnostic script.\n');
		return;
	}
	if (values.rom === undefined || values['host-dir'] === undefined || values['output-dir'] === undefined) throw new Error('Specify --rom <exported-cart.rom>, --host-dir and --output-dir. Packaging never builds missing inputs.');
	if ((values['media-base-url'] === undefined) !== (values['media-output-dir'] === undefined)) throw new Error('Specify --media-base-url and --media-output-dir together.');
	const mediaBaseUrl = values['media-base-url'] === undefined ? undefined : new URL(values['media-base-url']);
	const cart = cartDistribution(resolve(values.rom));
	const output = resolve(values['output-dir']);
	const media = mediaBaseUrl && { directory: resolve(values['media-output-dir']!), base: mediaBaseUrl };
	await packageBrowserGame(cart, { host: resolve(values['host-dir']), output,
		variant: values['input-trace'] ? 'trace' : 'player', media });
	ui.ok(`Published package → ${output}`); ui.bullet('Cartridge', cart.rom);
	if (media) ui.bullet('Media', `${media.directory} → ${media.base.href}`);
}
main().catch(error => { ui.writeOut(`${error instanceof Error ? error.message : String(error)}\n`, 'error'); process.exitCode = 1; });
