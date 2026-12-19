import { execFile, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { createCliUi } from '../lib/cli_ui';
import { DEFAULT_BUILD_STORE, RomArtifactStore } from '../rompacker/artifacts';
import { deployMiniPackage, installedMiniCarts } from './device';
import { updateHakchiCollection } from './hakchi';
import { prepareMiniPackage, type MiniProfile } from './package';

const ui = createCliUi({ bannerTitle: 'BMSX SNES MINI', labelWidth: 14 });

async function main(): Promise<void> {
	const { values } = parseArgs({ options: {
		'hakchi-dir': { type: 'string' }, ssh: { type: 'string' },
		profile: { type: 'string', default: 'scripts/snesmini/deploy_profile.json' },
		'store-dir': { type: 'string', default: DEFAULT_BUILD_STORE },
		'core-dir': { type: 'string', default: 'dist/snesmini/core/current' },
		'host-dir': { type: 'string', default: 'dist/snesmini/host/current' },
		game: { type: 'string' }, 'runtime-only': { type: 'boolean' },
		build: { type: 'boolean', default: false },
		'collection-only': { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h' },
	} });
	if (values.help) {
		ui.writeOut('Usage: npx tsx scripts/snesmini/deploy.ts --ssh root@<mini-address> [--game <cart-project> | --runtime-only] [--build] [--hakchi-dir <directory>]\n'
			+ '  --game <project>    Install any cart project\'s cartridge against the BIOS on the Mini.\n'
			+ '  --runtime-only      Install core, BIOS, host, input proxy and refresh existing launchers.\n'
			+ '  --build             Build the selected Release products first.\n'
			+ '  --hakchi-dir <dir>  Also update this PC Hakchi collection; close Hakchi only for this option.\n'
			+ '  --collection-only  With --hakchi-dir, update only the PC collection, not the mini.\n'
			+ '  --profile <file>    Select batch games, menu folder and optional artwork.\n'
			+ '  --store-dir/--core-dir/--host-dir select existing completed build products.\n');
		return;
	}
	if (values['collection-only'] ? values['hakchi-dir'] === undefined : values.ssh === undefined) {
		throw new Error('Specify --ssh, or use --hakchi-dir with --collection-only.');
	}
	if (values['hakchi-dir'] !== undefined && (process.platform === 'win32' || process.env.WSL_DISTRO_NAME !== undefined)) {
		await promisify(execFile)(process.platform === 'win32' ? 'powershell' : 'powershell.exe',
			['-NoProfile', '-NonInteractive', '-Command', "if (Get-Process hakchi -ErrorAction SilentlyContinue) { Write-Error 'Close Hakchi before deploying; its in-memory collection would overwrite the new selection.'; exit 1 }"]);
	}
	if (values['runtime-only'] && (values.game !== undefined || values['hakchi-dir'] !== undefined)) {
		throw new Error('--runtime-only cannot be combined with --game or --hakchi-dir.');
	}
	const scope = values['runtime-only'] ? 'runtime' : values.game !== undefined ? 'game' : 'all';
	const profile: MiniProfile = JSON.parse(await readFile(resolve(values.profile), 'utf8'));
	if (values.game !== undefined) {
		const project = resolve(values.game);
		profile.games = [profile.games.find(game => resolve(game.project) === project) ?? { project: values.game }];
	}
	if (values.build) {
		const builds: string[][] = [];
		if (scope !== 'game') builds.push(['make', 'libretro-snesmini'], ['make', 'libretro-host-snesmini']);
		if (scope !== 'runtime') {
			for (const game of profile.games) builds.push(['npm', 'run', 'build:cart', '--', game.project]);
		}
		for (const [command, ...args] of builds) {
			const result = spawnSync(command, args, { stdio: 'inherit' });
			if (result.error !== undefined) throw result.error;
			if (result.status !== 0) throw new Error(`Build failed: ${command} ${args.join(' ')}`);
		}
	}
	const installed = scope === 'runtime' ? await installedMiniCarts(values.ssh, profile.console) : [];
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-mini-'));
	const store = new RomArtifactStore(resolve(values['store-dir']));
	try {
		await store.withSharedAccess(async () => {
			const bundle = await prepareMiniPackage({ repository: process.cwd(),
				directory, profile, scope, installed, store, coreDirectory: resolve(values['core-dir']), hostDirectory: resolve(values['host-dir']) });
			if (values['hakchi-dir'] !== undefined) {
				await updateHakchiCollection({ hakchiDirectory: resolve(values['hakchi-dir']), profile, bundle });
				ui.ok(`Hakchi collection updated: ${bundle.games.map(game => game.title).join(', ')}`);
			}
			if (!values['collection-only']) ui.ok(await deployMiniPackage(values.ssh, bundle, resolve('scripts/snesmini/install_hakchi.sh')));
		});
	} finally { await rm(directory, { recursive: true, force: true }); }
}

main().catch(error => { ui.writeOut(`${error instanceof Error ? error.message : String(error)}\n`, 'error'); process.exitCode = 1; });
