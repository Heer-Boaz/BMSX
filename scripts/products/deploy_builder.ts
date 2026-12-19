import { resolve } from 'node:path';
import { packageBrowserGame } from './browser_package';
import { parseArgs } from 'node:util';
import { DEFAULT_BUILD_STORE, RomArtifactStore } from '../rompacker/artifacts';
import { createCliUi } from '../lib/cli_ui';
import { pushPagesMedia } from './pages_media';

const ui = createCliUi({ bannerTitle: 'BMSX PACKAGE', labelWidth: 14 });

/** Package one exact media result and an explicitly selected existing browser host product. No builds. */
async function main(): Promise<void> {
	const { values } = parseArgs({ options: {
		artifact: { type: 'string' }, 'host-dir': { type: 'string' }, 'icon-dir': { type: 'string' }, 'output-dir': { type: 'string' },
		'media-base-url': { type: 'string' }, 'media-output-dir': { type: 'string' },
		'input-trace': { type: 'boolean', default: false }, 'push-media': { type: 'boolean', default: false },
		'store-dir': { type: 'string', default: DEFAULT_BUILD_STORE }, help: { type: 'boolean', short: 'h' },
	} });
	if (values.help) {
		ui.writeOut('Usage: npx tsx scripts/products/deploy_builder.ts --artifact <id> --host-dir <built-player-dir> --output-dir <new-export-dir> [--icon-dir <dir>] [--store-dir <dir>]\n'
			+ '  --icon-dir <dir>  Take the home-screen icons from this folder, such as the cart project\'s browser/, not the host.\n'
			+ '  --media-base-url <https://host/path/> --media-output-dir <dir>  Export media separately and use its public URLs.\n');
		ui.writeOut('  --input-trace  Package the built native-input trace page and its early diagnostic script.\n');
		ui.writeOut('  --push-media   Commit and push only this package\'s ROMs in the media output\'s git checkout.\n');
		return;
	}
	if (values.artifact === undefined || !/^[0-9a-f]{64}$/.test(values.artifact) || values['host-dir'] === undefined || values['output-dir'] === undefined) throw new Error('Specify --artifact <id>, --host-dir and --output-dir. Packaging never builds missing inputs.');
	if ((values['media-base-url'] === undefined) !== (values['media-output-dir'] === undefined)) throw new Error('Specify --media-base-url and --media-output-dir together.');
	if (values['push-media'] && values['media-output-dir'] === undefined) throw new Error('--push-media publishes separately exported media; specify --media-output-dir.');
	const mediaBaseUrl = values['media-base-url'] === undefined ? undefined : new URL(values['media-base-url']);
	const store = new RomArtifactStore(resolve(values['store-dir']));
	await store.withSharedAccess(async () => {
		const artifact = await store.read(values.artifact!);
		const output = resolve(values['output-dir']);
		const media = mediaBaseUrl && { directory: resolve(values['media-output-dir']!), base: mediaBaseUrl };
		const result = await packageBrowserGame(store, artifact, { host: resolve(values['host-dir']),
			icons: resolve(values['icon-dir'] ?? values['host-dir']), output,
			variant: values['input-trace'] ? 'trace' : 'player', media });
		ui.ok(`Published package → ${output}`); ui.bullet('Artifact', artifact.id);
		if (media) {
			ui.bullet('Media', `${media.directory} → ${media.base.href}`);
			if (values['push-media']) ui.bullet('Pages', await pushPagesMedia(media.directory, result.files,
				`Publish ${result.title} media ${artifact.id}`));
		}
	});
}
main().catch(error => { ui.writeOut(`${error instanceof Error ? error.message : String(error)}\n`, 'error'); process.exitCode = 1; });
